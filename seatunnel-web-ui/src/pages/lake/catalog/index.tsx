import {
  ApartmentOutlined,
  DatabaseOutlined,
  InfoCircleOutlined,
  LinkOutlined,
  LoadingOutlined,
  ReloadOutlined,
  TableOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import { Alert, Button, Empty, Input, Spin, Table, Tabs, Tree, Tag, Space } from 'antd';
import type { TreeDataNode } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { history, useLocation } from '@umijs/max';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import HttpUtils from '@/utils/HttpUtils';
import { normalizeDataSourceList } from '@/pages/data-exploration/shared';
import {
  fetchCatalogQueryColumns,
  fetchCatalogQueryDatabases,
  fetchCatalogQueryTables,
  fetchCatalogs,
  fetchLakeWarehouse,
  lakeCatalogApi,
  normalizeLakePage,
} from '@/services/lake';
import type {
  LakeCatalog, LakeManagedTable, LakeQueryTableIdentity, LakeReadOnlyQueryResult, LakeWarehouseConfig,
} from '@/services/lake';
import CatalogJoin, { type JoinDatabase } from './CatalogJoin';
import QueryRows from './QueryRows';
import './index.less';


interface CatalogOption {
  value?: string | number;
  label?: string;
  description?: string;
}

interface CatalogColumn {
  key?: string | number;
  fieldName?: string;
  fieldType?: string;
  isNullable?: string;
  fieldComment?: string;
  fieldKey?: string;
}

type CatalogSource = 'physical' | 'logical';

interface LogicalDatabaseState {
  status: 'loading' | 'loaded' | 'error';
  items: string[];
}

type TableLoadState = {
  status: 'loading' | 'loaded' | 'error';
  items: CatalogOption[];
};

type CatalogTreeSelection =
  | { type: 'source'; source: CatalogSource }
  | { type: 'logicalCatalog'; catalogId: string }
  | { type: 'database'; source: 'physical'; database: string }
  | { type: 'database'; source: 'logical'; catalogId: string; database: string }
  | { type: 'table'; source: 'physical'; database: string; table: string }
  | { type: 'table'; source: 'logical'; catalogId: string; database: string; table: string };

const optionValue = (option?: CatalogOption) => String(option?.value ?? '');
const optionLabel = (option?: CatalogOption) => String(option?.label || option?.value || '');

const FIELD_KEY_LABELS: Record<string, string> = {
  PRI: '主键',
  PRIMARY: '主键',
  UNI: '唯一键',
  UNIQUE: '唯一键',
  MUL: '普通索引',
  INDEX: '普通索引',
  FULLTEXT: '全文索引',
  SPATIAL: '空间索引',
  CLUSTERED: '聚簇键',
  DUP: '明细表',
  DUPLICATE: '重复键',
  AGG: '聚合键',
  AGGREGATE: '聚合键',
};

const TABLE_MODEL_LABELS: Record<string, string> = {
  DUPLICATE: '明细表',
  AGGREGATE: '聚合表',
  UNIQUE: '主键表',
};

const fieldKeyLabel = (value?: unknown) => {
  const normalized = String(value ?? '').trim().toUpperCase();
  return normalized ? FIELD_KEY_LABELS[normalized] || normalized : '-';
};

const sourceNodeKey = (source: CatalogSource) => `source:${source}`;
const logicalCatalogNodeKey = (catalogId: string | number) => `logical-catalog:${catalogId}`;
const physicalDatabaseNodeKey = (database: string) =>
  `physical-database:${encodeURIComponent(database)}`;
const logicalDatabaseNodeKey = (catalogId: string, database: string) =>
  `logical-database:${catalogId}:${encodeURIComponent(database)}`;
const physicalTableNodeKey = (database: string, table: string) =>
  `physical-table:${encodeURIComponent(database)}:${encodeURIComponent(table)}`;
const logicalTableNodeKey = (catalogId: string, database: string, table: string) =>
  `logical-table:${catalogId}:${encodeURIComponent(database)}:${encodeURIComponent(table)}`;
const tableStateKey = (source: CatalogSource, database: string, catalogId?: string) =>
  source === 'physical' ? `physical:${database}` : `logical:${catalogId}:${database}`;

const parseTreeSelection = (key: string): CatalogTreeSelection | undefined => {
  const [type, first, second, third] = key.split(':');
  if (type === 'source' && (first === 'physical' || first === 'logical')) {
    return { type, source: first };
  }
  if (type === 'logical-catalog' && first) {
    return { type: 'logicalCatalog', catalogId: first };
  }
  if (type === 'physical-database' && first) {
    return { type: 'database', source: 'physical', database: decodeURIComponent(first) };
  }
  if (type === 'logical-database' && first && second) {
    return {
      type: 'database',
      source: 'logical',
      catalogId: first,
      database: decodeURIComponent(second),
    };
  }
  if (type === 'physical-table' && first && second) {
    return {
      type: 'table',
      source: 'physical',
      database: decodeURIComponent(first),
      table: decodeURIComponent(second),
    };
  }
  if (type === 'logical-table' && first && second && third) {
    return {
      type: 'table',
      source: 'logical',
      catalogId: first,
      database: decodeURIComponent(second),
      table: decodeURIComponent(third),
    };
  }
  return undefined;
};

const DataLakeCatalogPage: React.FC = () => {
  const { search } = useLocation();
  const requestedCatalogId = new URLSearchParams(search).get('catalogId');
  const [warehouse, setWarehouse] = useState<LakeWarehouseConfig>();
  const [warehouseLoading, setWarehouseLoading] = useState(true);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState('');
  const [databases, setDatabases] = useState<CatalogOption[]>([]);
  const [logicalCatalogs, setLogicalCatalogs] = useState<LakeCatalog[]>([]);
  const [sourceNames, setSourceNames] = useState<Record<string, string>>({});
  const [logicalDatabaseStates, setLogicalDatabaseStates] = useState<Record<string, LogicalDatabaseState>>({});
  const [tableStates, setTableStates] = useState<Record<string, TableLoadState>>({});
  const [tableLoadingByDatabase, setTableLoadingByDatabase] = useState<Record<string, boolean>>({});
  const [columns, setColumns] = useState<CatalogColumn[]>([]);
  const [preview, setPreview] = useState<LakeReadOnlyQueryResult>();
  const [previewError, setPreviewError] = useState('');
  const [selectedSource, setSelectedSource] = useState<CatalogSource>('physical');
  // Binding IDs can be serialized as strings to preserve their full precision.
  const [selectedCatalogId, setSelectedCatalogId] = useState<string>();
  const [selectedDatabase, setSelectedDatabase] = useState('');
  const [selectedTable, setSelectedTable] = useState('');
  const [expandedKeys, setExpandedKeys] = useState<string[]>([]);
  const [databaseSearch, setDatabaseSearch] = useState('');
  const [tableSearch, setTableSearch] = useState('');
  const [detailLoading, setDetailLoading] = useState(false);
  const [activeTab, setActiveTab] = useState('columns');
  const initialDirectoryExpanded = useRef(false);
  const detailRequest = useRef(0);
  const [management, setManagement] = useState<LakeManagedTable | null>();
  const [managementError, setManagementError] = useState('');
  useEffect(() => {
    // A name lookup uses the existing source list and does not block directory access.
    if (logicalCatalogs.length === 0) return;
    let active = true;
    const reportMissingNames = () => {
      if (active) console.warn('[lake-catalog] 数据源名称暂不可读，保留目录访问');
    };
    void HttpUtils.get('/api/v1/data-source/all', { skipErrorHandler: true }).then((response) => {
      if (active && response?.code === 0) {
        setSourceNames(Object.fromEntries(normalizeDataSourceList(response.data).flatMap(
          ({ id, name }) => id != null && name?.trim() ? [[String(id), name.trim()]] : [],
        )));
      } else {
        reportMissingNames();
      }
    }).catch(reportMissingNames);
    return () => { active = false; };
  }, [logicalCatalogs]);

  const logicalCatalogLabel = useCallback((catalog: LakeCatalog) => {
    const id = catalog.sourceDataSourceId;
    return id == null ? '未命名数据源' : sourceNames[String(id)] || `数据源 #${id}`;
  }, [sourceNames]);

  useEffect(() => {
    let active = true;
    setManagement(undefined);
    setManagementError('');
    if (selectedSource === 'physical' && selectedDatabase && selectedTable) {
      void lakeCatalogApi.management(selectedDatabase, selectedTable).then((response) => {
        if (!active) return;
        if (response.code !== 0) throw new Error(response.message || '管理信息读取失败');
        setManagement(response.data || null);
      }).catch((error) => { if (active) setManagementError(error.message || '管理信息读取失败'); });
    }
    return () => { active = false; };
  }, [selectedSource, selectedDatabase, selectedTable]);

  const configured = Boolean(warehouse?.configured);
  const catalogReady = warehouse?.catalogReady !== false;
  const selectedTableStateKey = selectedDatabase
    ? tableStateKey(selectedSource, selectedDatabase, selectedCatalogId)
    : '';
  const selectedTableState = selectedTableStateKey ? tableStates[selectedTableStateKey] : undefined;
  const selectedTableOption = selectedTableState?.items.find(
    (item) => optionValue(item) === selectedTable,
  );
  const selectedLogicalCatalog = logicalCatalogs.find((catalog) => String(catalog.id) === selectedCatalogId);
  const selectedDatabaseLabel = optionLabel(databases.find((database) => optionValue(database) === selectedDatabase))
    || selectedDatabase;
  const selectedTablePath = selectedSource === 'logical'
    ? [selectedLogicalCatalog && logicalCatalogLabel(selectedLogicalCatalog), selectedDatabase, selectedTable].filter(Boolean).join('.')
    : [selectedDatabaseLabel, selectedTable].filter(Boolean).join('.');
  const selectedCatalogName = selectedSource === 'physical' ? 'internal' : selectedLogicalCatalog?.targetCatalogName;
  const selectedIdentity = useMemo<LakeQueryTableIdentity | undefined>(
    () => selectedCatalogName && selectedDatabase && selectedTable
      ? { catalog: selectedCatalogName, database: selectedDatabase, table: selectedTable } : undefined,
    [selectedCatalogName, selectedDatabase, selectedTable],
  );
  const selectedTableComment = selectedTableOption?.description?.trim();
  const logicalDatabaseCount = Object.values(logicalDatabaseStates).reduce(
    (total, state) => total + (state.status === 'loaded' ? state.items.length : 0),
    0,
  );

  const loadTablesForDatabase = useCallback(
    async (source: CatalogSource, database: string, catalogId?: string) => {
      if (!configured || !catalogReady || !database || (source === 'logical' && !catalogId)) {
        return;
      }

      const stateKey = tableStateKey(source, database, catalogId);
      const currentState = tableStates[stateKey];
      if (currentState?.status === 'loading' || currentState?.status === 'loaded') {
        return;
      }

      setTableLoadingByDatabase((current) => ({ ...current, [stateKey]: true }));
      setTableStates((current) => ({
        ...current,
        [stateKey]: { status: 'loading', items: current[stateKey]?.items || [] },
      }));

      try {
        let nextTables: CatalogOption[];
        if (source === 'physical') {
          const response = await lakeCatalogApi.listTablesByDatabase(database);
          if (response.code !== 0) {
            throw new Error(response.message || '表列表读取失败');
          }
          nextTables = Array.isArray(response.data) ? response.data : [];
        } else {
          const response = await fetchCatalogQueryTables(catalogId as string, database);
          if (response.code !== 0) {
            throw new Error(response.message || response.msg || '逻辑表列表读取失败');
          }
          nextTables = (response.data || []).map((table) => ({
            value: table,
            label: table,
          }));
        }
        setTableStates((current) => ({
          ...current,
          [stateKey]: { status: 'loaded', items: nextTables },
        }));
        setCatalogError('');
      } catch (error) {
        setTableStates((current) => ({
          ...current,
          [stateKey]: { status: 'error', items: [] },
        }));
        setCatalogError(error instanceof Error ? error.message : '表列表读取失败');
      } finally {
        setTableLoadingByDatabase((current) => ({ ...current, [stateKey]: false }));
      }
    },
    [catalogReady, configured, tableStates],
  );

  const loadDirectories = useCallback(async () => {
    if (!configured || !catalogReady) {
      initialDirectoryExpanded.current = false;
      setDatabases([]);
      setLogicalCatalogs([]);
      setLogicalDatabaseStates({});
      setTableStates({});
      setTableLoadingByDatabase({});
      setExpandedKeys([]);
      setSelectedSource('physical');
      setSelectedCatalogId(undefined);
      setSelectedDatabase('');
      setSelectedTable('');
      return;
    }

    setCatalogLoading(true);
    try {
      const [databaseResponse, catalogResponse] = await Promise.all([
        lakeCatalogApi.listDatabases(),
        fetchCatalogs({ pageNo: 1, pageSize: 100, resourceStatus: 'READY' }),
      ]);
      if (databaseResponse.code !== 0) {
        throw new Error(databaseResponse.message || '物理数据库列表读取失败');
      }
      if (catalogResponse.code !== 0) {
        throw new Error(catalogResponse.message || catalogResponse.msg || '逻辑目录列表读取失败');
      }

      const nextDatabases = Array.isArray(databaseResponse.data) ? databaseResponse.data : [];
      const nextLogicalCatalogs = normalizeLakePage(catalogResponse.data).data.filter(
        (catalog) => Boolean(catalog.id && catalog.targetCatalogName && !catalog.deleted),
      );
      const logicalDatabaseResults = await Promise.all(
        nextLogicalCatalogs.map(async (catalog) => {
          const catalogId = catalog.id;
          if (!catalogId) {
            return { catalogId: '', state: { status: 'error' as const, items: [] }, error: '逻辑目录缺少 ID' };
          }
          try {
            const response = await fetchCatalogQueryDatabases(catalogId);
            if (response.code !== 0) {
              throw new Error(response.message || response.msg || '逻辑数据库列表读取失败');
            }
            return {
              catalogId: String(catalogId),
              state: { status: 'loaded' as const, items: response.data || [] },
              error: '',
            };
          } catch (error) {
            return {
              catalogId: String(catalogId),
              state: { status: 'error' as const, items: [] },
              error: error instanceof Error ? error.message : '逻辑数据库列表读取失败',
            };
          }
        }),
      );
      const nextLogicalDatabaseStates: Record<string, LogicalDatabaseState> = {};
      logicalDatabaseResults.forEach(({ catalogId, state }) => {
        if (catalogId) nextLogicalDatabaseStates[catalogId] = state;
      });
      const logicalDirectoryError = logicalDatabaseResults.find((result) => result.error)?.error || '';

      initialDirectoryExpanded.current = false;
      setCatalogError(logicalDirectoryError);
      setDatabases(nextDatabases);
      setLogicalCatalogs(nextLogicalCatalogs);
      setLogicalDatabaseStates(nextLogicalDatabaseStates);
      setTableStates({});
      setTableLoadingByDatabase({});
      setExpandedKeys([]);
      setSelectedSource('physical');
      setSelectedCatalogId(undefined);
      setSelectedDatabase(optionValue(nextDatabases[0]));
      setSelectedTable('');
    } catch (error) {
      initialDirectoryExpanded.current = false;
      setDatabases([]);
      setLogicalCatalogs([]);
      setLogicalDatabaseStates({});
      setTableStates({});
      setTableLoadingByDatabase({});
      setExpandedKeys([]);
      setSelectedSource('physical');
      setSelectedCatalogId(undefined);
      setSelectedDatabase('');
      setSelectedTable('');
      setCatalogError(error instanceof Error ? error.message : '目录列表读取失败');
    } finally {
      setCatalogLoading(false);
    }
  }, [catalogReady, configured]);

  const loadDetail = useCallback(async () => {
    const requestId = ++detailRequest.current;
    setColumns([]);
    setPreview(undefined);
    setPreviewError('');
    if (!configured || !catalogReady || !selectedIdentity || activeTab === 'join') {
      setDetailLoading(false);
      return;
    }
    setDetailLoading(true);
    setCatalogError('');
    try {
      if (activeTab === 'preview') {
        const response = await lakeCatalogApi.sample(selectedIdentity);
        if (requestId !== detailRequest.current) return;
        if (response.code !== 0 || !response.data) throw new Error(response.message || response.msg || '数据预览失败');
        setPreview(response.data);
      } else if (selectedSource === 'physical') {
        const request = { read_mode: 'table', table_path: selectedTable, database: selectedDatabase };
        const columnResponse = await lakeCatalogApi.listColumn(request);
        if (requestId !== detailRequest.current) return;
        if (columnResponse.code !== 0) throw new Error(columnResponse.message || '字段读取失败');
        setColumns(Array.isArray(columnResponse.data) ? columnResponse.data : []);
      } else {
        const catalogId = selectedCatalogId as string;
        const result = await fetchCatalogQueryColumns(catalogId, selectedDatabase, selectedTable);
        if (requestId !== detailRequest.current) return;
        if (result.code !== 0) throw new Error(result.message || result.msg || '逻辑字段读取失败');
        setColumns((result.data || []).map((column, index) => ({
          key: index + 1,
          fieldName: column.name,
          fieldType: column.type,
          isNullable: column.nullable == null ? undefined : column.nullable ? 'YES' : 'NO',
        })));
      }
    } catch (error) {
      if (requestId !== detailRequest.current) return;
      const message = error instanceof Error ? error.message : '表详情读取失败';
      if (activeTab === 'preview') setPreviewError(message);
      else setCatalogError(message);
    } finally {
      if (requestId === detailRequest.current) setDetailLoading(false);
    }
  }, [activeTab, catalogReady, configured, selectedCatalogId, selectedDatabase, selectedIdentity, selectedSource, selectedTable]);

  useEffect(() => {
    let active = true;
    const loadWarehouse = async () => {
      setWarehouseLoading(true);
      try {
        const response = await fetchLakeWarehouse();
        if (!active) return;
        if (response.code !== 0) throw new Error(response.message || '读取数据湖配置失败');
        setCatalogError('');
        setWarehouse(response.data || undefined);
      } catch (error) {
        if (active) setCatalogError(error instanceof Error ? error.message : '读取数据湖配置失败');
      } finally {
        if (active) setWarehouseLoading(false);
      }
    };
    void loadWarehouse();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    void loadDirectories();
  }, [loadDirectories]);

  useEffect(() => {
    initialDirectoryExpanded.current = false;
  }, [requestedCatalogId]);

  useEffect(() => {
    if (initialDirectoryExpanded.current) {
      return;
    }

    const firstPhysicalDatabase = optionValue(databases[0]);
    const firstLogicalCatalog = logicalCatalogs.find((catalog) => {
      const state = catalog.id ? logicalDatabaseStates[String(catalog.id)] : undefined;
      return Boolean(catalog.id && state?.status === 'loaded' && state.items.length);
    });
    const requested = logicalCatalogs.find((catalog) => String(catalog.id) === requestedCatalogId);
    const initialLogicalCatalog = requested || (!firstPhysicalDatabase ? firstLogicalCatalog : undefined);
    if (!firstPhysicalDatabase && !initialLogicalCatalog) return;

    initialDirectoryExpanded.current = true;
    const nextExpandedKeys = [sourceNodeKey('physical'), sourceNodeKey('logical')];
    logicalCatalogs.forEach((catalog) => {
      if (catalog.id && logicalDatabaseStates[String(catalog.id)]?.status === 'loaded') {
        nextExpandedKeys.push(logicalCatalogNodeKey(catalog.id));
      }
    });
    if (initialLogicalCatalog?.id) {
      const catalogId = String(initialLogicalCatalog.id);
      const database = logicalDatabaseStates[catalogId]?.items[0] || '';
      setSelectedSource('logical');
      setSelectedCatalogId(catalogId);
      setSelectedDatabase(database);
      setSelectedTable('');
      if (database) {
        nextExpandedKeys.push(logicalDatabaseNodeKey(catalogId, database));
        void loadTablesForDatabase('logical', database, catalogId);
      }
    } else if (firstPhysicalDatabase) {
      setSelectedSource('physical');
      setSelectedCatalogId(undefined);
      setSelectedDatabase(firstPhysicalDatabase);
      setSelectedTable('');
      nextExpandedKeys.push(physicalDatabaseNodeKey(firstPhysicalDatabase));
      void loadTablesForDatabase('physical', firstPhysicalDatabase);
    }
    setExpandedKeys(nextExpandedKeys);
  }, [databases, loadTablesForDatabase, logicalCatalogs, logicalDatabaseStates, requestedCatalogId]);

  useEffect(() => {
    if (!selectedDatabase || selectedTableState?.status !== 'loaded') {
      return;
    }
    setSelectedTable((current) =>
      current && selectedTableState.items.some((item) => optionValue(item) === current)
        ? current
        : optionValue(selectedTableState.items[0]),
    );
  }, [selectedDatabase, selectedTableState]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const visibleDatabases = useMemo(() => {
    const keyword = databaseSearch.trim().toLowerCase();
    if (!keyword) return databases;
    return databases.filter((item) => optionLabel(item).toLowerCase().includes(keyword));
  }, [databaseSearch, databases]);

  const treeData = useMemo<TreeDataNode[]>(() => {
    const keyword = tableSearch.trim().toLowerCase();
    const physicalDatabaseNodes = visibleDatabases.map((database) => {
      const databaseName = optionValue(database);
      const state = tableStates[tableStateKey('physical', databaseName)];
      const visibleTables = (state?.items || []).filter((table) => {
        if (!keyword) return true;
        return `${optionValue(table)} ${optionLabel(table)}`.toLowerCase().includes(keyword);
      });

      return {
        key: physicalDatabaseNodeKey(databaseName),
        icon: <ApartmentOutlined />,
        title: (
          <span className="lake-catalog-tree-node">
            <span className="lake-catalog-tree-node__copy">
              <strong>{optionLabel(database)}</strong>
            </span>
            {state?.status === 'loading' ? <LoadingOutlined spin /> : null}
            {state?.status === 'loaded' ? <em>{state.items.length}</em> : null}
          </span>
        ),
        isLeaf: state?.status === 'loaded' && state.items.length === 0,
        children:
          state?.status === 'loaded'
            ? visibleTables.map((table) => {
                const tableName = optionValue(table);
                return {
                  key: physicalTableNodeKey(databaseName, tableName),
                  isLeaf: true,
                  icon: <TableOutlined />,
                  title: (
                    <span className="lake-catalog-tree-node lake-catalog-tree-node--table">
                      <span className="lake-catalog-tree-node__copy">
                        <strong>{tableName}</strong>
                        <small>{table.description || '数据表'}</small>
                      </span>
                    </span>
                  ),
                };
              })
            : undefined,
      };
    });

    const logicalCatalogNodes = logicalCatalogs
      .filter((catalog) => Boolean(catalog.id && catalog.targetCatalogName))
      .filter((catalog) => {
        const search = databaseSearch.trim().toLowerCase();
        if (!search) return true;
        const catalogNames = `${logicalCatalogLabel(catalog)} ${catalog.targetCatalogName || ''}`.toLowerCase();
        const state = catalog.id ? logicalDatabaseStates[String(catalog.id)] : undefined;
        return catalogNames.includes(search)
          || (state?.items || []).some((database) => database.toLowerCase().includes(search));
      })
      .map((catalog) => {
        const catalogId = String(catalog.id);
        const state = logicalDatabaseStates[String(catalogId)];
        const name = logicalCatalogLabel(catalog);
        const visibleLogicalDatabases = (state?.items || []).filter((database) => {
          const databaseKeyword = databaseSearch.trim().toLowerCase();
          return !databaseKeyword || `${name} ${catalog.targetCatalogName || ''} ${database}`.toLowerCase().includes(databaseKeyword);
        });

        return {
          key: logicalCatalogNodeKey(catalogId),
          icon: <LinkOutlined />,
          title: (
            <span className="lake-catalog-tree-node lake-catalog-tree-node--catalog">
              <span className="lake-catalog-tree-node__copy">
                <strong title={catalog.targetCatalogName ? `${name}（${catalog.targetCatalogName}）` : name}>{name}</strong>
                <small>逻辑目录</small>
              </span>
              {state?.status === 'loading' ? <LoadingOutlined spin /> : null}
              {state?.status === 'error' ? <WarningOutlined /> : null}
              {state?.status === 'loaded' ? <em>{state.items.length}</em> : null}
            </span>
          ),
          isLeaf: state?.status === 'loaded' && state.items.length === 0,
          children:
            state?.status === 'loaded'
              ? visibleLogicalDatabases.map((database) => {
                  const databaseState = tableStates[tableStateKey('logical', database, catalogId)];
                  const visibleTables = (databaseState?.items || []).filter((table) => {
                    if (!keyword) return true;
                    return `${optionValue(table)} ${optionLabel(table)}`.toLowerCase().includes(keyword);
                  });
                  return {
                    key: logicalDatabaseNodeKey(catalogId, database),
                    icon: <DatabaseOutlined />,
                    title: (
                      <span className="lake-catalog-tree-node">
                        <span className="lake-catalog-tree-node__copy">
                          <strong>{database}</strong>
                        </span>
                        {databaseState?.status === 'loading' ? <LoadingOutlined spin /> : null}
                        {databaseState?.status === 'loaded' ? <em>{databaseState.items.length}</em> : null}
                      </span>
                    ),
                    isLeaf: databaseState?.status === 'loaded' && databaseState.items.length === 0,
                    children:
                      databaseState?.status === 'loaded'
                        ? visibleTables.map((table) => {
                            const tableName = optionValue(table);
                            return {
                              key: logicalTableNodeKey(catalogId, database, tableName),
                              isLeaf: true,
                              icon: <TableOutlined />,
                              title: (
                                <span className="lake-catalog-tree-node lake-catalog-tree-node--table">
                                  <span className="lake-catalog-tree-node__copy">
                                    <strong>{tableName}</strong>
                                    <small>逻辑表</small>
                                  </span>
                                </span>
                              ),
                            };
                          })
                        : undefined,
                  };
                })
              : undefined,
        };
      });

    return [
      {
        key: sourceNodeKey('physical'),
        icon: <DatabaseOutlined />,
        title: (
          <span className="lake-catalog-tree-node lake-catalog-tree-node--group">
            <span className="lake-catalog-tree-node__copy">
              <strong>物理入湖</strong>
            </span>
            <em>{databases.length}</em>
          </span>
        ),
        isLeaf: physicalDatabaseNodes.length === 0,
        children: physicalDatabaseNodes,
      },
      {
        key: sourceNodeKey('logical'),
        icon: <ApartmentOutlined />,
        title: (
          <span className="lake-catalog-tree-node lake-catalog-tree-node--group lake-catalog-tree-node--logical">
            <span className="lake-catalog-tree-node__copy">
              <strong>逻辑入湖</strong>
            </span>
            <em>{logicalDatabaseCount}</em>
          </span>
        ),
        isLeaf: logicalCatalogNodes.length === 0,
        children: logicalCatalogNodes,
      },
    ];
  }, [
    databaseSearch,
    databases.length,
    logicalCatalogLabel,
    logicalCatalogs,
    logicalDatabaseCount,
    logicalDatabaseStates,
    tableSearch,
    tableStates,
    visibleDatabases,
  ]);

  const selectedTreeKeys = selectedTable
    ? [selectedSource === 'physical'
      ? physicalTableNodeKey(selectedDatabase, selectedTable)
      : logicalTableNodeKey(selectedCatalogId as string, selectedDatabase, selectedTable)]
    : selectedDatabase
      ? [selectedSource === 'physical'
        ? physicalDatabaseNodeKey(selectedDatabase)
        : logicalDatabaseNodeKey(selectedCatalogId as string, selectedDatabase)]
      : [];

  const handleExpand = (keys: React.Key[]) => {
    const nextKeys = keys.map(String);
    const previousKeys = new Set(expandedKeys);
    setExpandedKeys(nextKeys);
    nextKeys
      .filter((key) => !previousKeys.has(key))
      .map(parseTreeSelection)
      .filter((selection): selection is Extract<CatalogTreeSelection, { type: 'database' }> =>
        selection?.type === 'database',
      )
      .forEach((selection) => void loadTablesForDatabase(
        selection.source,
        selection.database,
        selection.source === 'logical' ? selection.catalogId : undefined,
      ));
  };

  const handleSelect = (keys: React.Key[]) => {
    const key = String(keys[0] || '');
    const selection = parseTreeSelection(key);
    if (!selection) return;

    if (selection.type === 'source' || selection.type === 'logicalCatalog') {
      if (!expandedKeys.includes(key)) {
        setExpandedKeys((current) => [...current, key]);
      }
      return;
    }

    if (selection.type === 'database') {
      setSelectedSource(selection.source);
      setSelectedCatalogId(selection.source === 'logical' ? selection.catalogId : undefined);
      setSelectedDatabase(selection.database);
      setSelectedTable('');
      setTableSearch('');
      if (!expandedKeys.includes(key)) {
        setExpandedKeys((current) => [...current, key]);
      }
      void loadTablesForDatabase(
        selection.source,
        selection.database,
        selection.source === 'logical' ? selection.catalogId : undefined,
      );
      return;
    }

    setSelectedSource(selection.source);
    setSelectedCatalogId(selection.source === 'logical' ? selection.catalogId : undefined);
    setSelectedDatabase(selection.database);
    setSelectedTable(selection.table);
  };

  const joinDatabases = useMemo<JoinDatabase[]>(() => {
    const tableOptions = (state?: TableLoadState) => ({
      status: state?.status,
      tables: (state?.items || []).map((item) => ({ label: optionLabel(item), value: optionValue(item) })),
    });
    return [
      ...databases.map((item) => {
        const database = optionValue(item);
        return {
          key: physicalDatabaseNodeKey(database),
          label: optionLabel(item),
          catalog: 'internal',
          database,
          ...tableOptions(tableStates[tableStateKey('physical', database)]),
        };
      }),
      ...logicalCatalogs.flatMap((item) => {
        if (!item.id || !item.targetCatalogName) return [];
        const catalogId = String(item.id);
        const catalog = item.targetCatalogName;
        return (logicalDatabaseStates[catalogId]?.items || []).map((database) => ({
          key: logicalDatabaseNodeKey(catalogId, database),
          label: `${logicalCatalogLabel(item)} · ${database}`,
          catalog,
          database,
          ...tableOptions(tableStates[tableStateKey('logical', database, catalogId)]),
        }));
      }),
    ];
  }, [databases, logicalCatalogLabel, logicalCatalogs, logicalDatabaseStates, tableStates]);

  const loadJoinTables = (key: string) => {
    const selection = parseTreeSelection(key);
    if (selection?.type === 'database') {
      void loadTablesForDatabase(selection.source, selection.database,
        selection.source === 'logical' ? selection.catalogId : undefined);
    }
  };

  const columnTableColumns: ColumnsType<CatalogColumn> = [
    { title: '字段名', dataIndex: 'fieldName', key: 'fieldName', width: 180, ellipsis: true },
    { title: '类型', dataIndex: 'fieldType', key: 'fieldType', width: 140, ellipsis: true },
    {
      title: '是否可空',
      dataIndex: 'isNullable',
      key: 'isNullable',
      width: 100,
      render: (value) => value || '-',
    },
    {
      title: '键',
      dataIndex: 'fieldKey',
      key: 'fieldKey',
      width: 100,
      render: (value) => fieldKeyLabel(value),
    },
    {
      title: '注释',
      dataIndex: 'fieldComment',
      key: 'fieldComment',
      ellipsis: true,
      render: (value) => value || '-',
    },
  ];

  const refresh = async () => {
    await loadDirectories();
  };

  const tableLoading = Object.values(tableLoadingByDatabase).some(Boolean);
  const directoryCount = databases.length + logicalDatabaseCount;
  const hasDirectoryEntries = databases.length > 0 || logicalCatalogs.length > 0;

  return (
    <div className="lake-catalog-page">
      <header className="lake-catalog-header">
        <div className="lake-catalog-actions">
          <Button
            icon={<ReloadOutlined />}
            loading={warehouseLoading || catalogLoading || tableLoading}
            onClick={() => void refresh()}
          >
            刷新目录
          </Button>
        </div>
      </header>

      {warehouseLoading ? (
        <div className="lake-catalog-state">
          <Spin size="small" />
          <span>正在读取数据湖配置</span>
        </div>
      ) : !configured ? (
        <div className="lake-catalog-state lake-catalog-state--empty">
          <Empty description="尚未配置数据湖连接">
            <Button type="primary" onClick={() => history.push('/lake/warehouse/config')}>
              前往连接配置
            </Button>
          </Empty>
        </div>
      ) : !catalogReady ? (
        <div className="lake-catalog-state lake-catalog-state--empty">
          <Empty description={warehouse?.lastError || '数据湖连接已建立，但目录尚未就绪'}>
            <Button type="primary" onClick={() => history.push('/lake/warehouse/config')}>
              重新保存连接配置
            </Button>
          </Empty>
        </div>
      ) : (
        <section className="lake-catalog-workspace" aria-label="数据湖目录">
          <aside className="lake-catalog-tree-pane" aria-label="数据库与数据表目录">
            <div className="lake-catalog-pane-heading">
              <div>
                <h2>数据库</h2>
              </div>
              <span>{directoryCount} 个</span>
            </div>
            <Input.Search
              allowClear
              value={databaseSearch}
              placeholder="搜索数据库"
              onChange={(event) => setDatabaseSearch(event.target.value)}
              className="lake-catalog-search"
            />
            <Input.Search
              allowClear
              value={tableSearch}
              placeholder="搜索当前目录中的表"
              onChange={(event) => setTableSearch(event.target.value)}
              className="lake-catalog-search lake-catalog-search--table"
            />
            {catalogError ? (
              <div className="lake-catalog-tree-error" role="alert">
                <InfoCircleOutlined />
                <span>{catalogError}</span>
              </div>
            ) : null}
            <div className="lake-catalog-tree-wrap">
              {catalogLoading && !hasDirectoryEntries ? (
                <div className="lake-catalog-tree-state">
                  <Spin size="small" />
                  <span>正在读取目录</span>
                </div>
              ) : null}
              {!catalogLoading && !hasDirectoryEntries ? (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无可浏览数据库" />
              ) : null}
              {hasDirectoryEntries ? (
                <Tree
                  blockNode
                  showIcon
                  showLine={{ showLeafIcon: false }}
                  className="lake-catalog-tree"
                  expandedKeys={expandedKeys}
                  selectedKeys={selectedTreeKeys}
                  treeData={treeData}
                  onExpand={handleExpand}
                  onSelect={handleSelect}
                />
              ) : null}
            </div>
            <div className="lake-catalog-note">
              <InfoCircleOutlined /> 展示数据湖中的全部库表。
            </div>
          </aside>

          <section className="lake-catalog-inspector" aria-label="数据表详情">
            <div className="lake-catalog-inspector__heading">
              <div>
                <h2>{selectedTable || '选择一张表'}</h2>
                {selectedTable ? <p title={selectedTablePath}>{selectedTablePath}</p> : null}
              </div>
              {selectedTable && <Space wrap>
                <Tag>{selectedSource === 'logical' ? '逻辑挂载' : managementError ? '管理信息暂不可读' : management === undefined ? '读取管理信息…' : management?.managementLevel === 'MANAGED' ? '物理入湖表' : management?.managementLevel === 'AUTO_CREATED' ? '任务自动建表' : '其他数据湖表'}</Tag>
                {selectedSource === 'physical' && management?.tableModel && TABLE_MODEL_LABELS[management.tableModel]
                  && <Tag>{TABLE_MODEL_LABELS[management.tableModel]}</Tag>}
                {selectedSource === 'logical' ? <Button onClick={() => history.push(`/lake/logical-access/${selectedCatalogId}`)}>查看挂载</Button>
                  : management?.id ? <Button onClick={() => history.push(`/lake/resources/table/${management.id}`)}>入湖配置与关联任务</Button> : null}
              </Space>}
            </div>
            {selectedTable ? (
              <>
                {selectedSource === 'physical' && management?.sourceDataSourceId && <div className="lake-catalog-inspector__comment"><span>来源</span><Button type="link" onClick={() => history.push(`/lake/resources/${management.sourceDataSourceId}`)}>{management.sourceDataSourceName || '查看来源数据源'}</Button></div>}
                <div className="lake-catalog-inspector__comment">
                  <span>表注释</span>
                  <span title={selectedTableComment || '暂无注释'}>
                    {selectedTableComment || '暂无注释'}
                  </span>
                </div>
                <Tabs
                  activeKey={activeTab}
                  onChange={setActiveTab}
                  items={[
                    {
                      key: 'columns',
                      label: `字段结构${columns.length ? ` · ${columns.length}` : ''}`,
                      children: (
                        <Spin spinning={detailLoading}>
                          <Table<CatalogColumn>
                            rowKey={(record) => String(record.key || record.fieldName)}
                            columns={columnTableColumns}
                            dataSource={columns}
                            pagination={false}
                            size="small"
                            scroll={{ y: 'calc(100vh - 395px)' }}
                            locale={{ emptyText: '暂无字段信息' }}
                          />
                        </Spin>
                      ),
                    },
                    {
                      key: 'preview',
                      label: '数据预览',
                      className: 'lake-catalog-preview-pane',
                      children: (
                        <Spin spinning={detailLoading}>
                          {previewError ? <Alert showIcon type="error" message={previewError} /> : null}
                          {preview ? <QueryRows result={preview} /> : null}
                        </Spin>
                      ),
                    },
                    {
                      key: 'join',
                      label: '联合查询',
                      destroyOnHidden: true,
                      children: selectedIdentity ? (
                        <CatalogJoin
                          key={JSON.stringify(selectedIdentity)}
                          selectedTable={selectedIdentity}
                          selectedLabel={selectedTablePath}
                          databases={joinDatabases}
                          loadTables={loadJoinTables}
                        />
                      ) : null,
                    },
                  ]}
                />
              </>
            ) : (
              <div className="lake-catalog-inspector__empty">
                <TableOutlined />
                <span>从左侧目录选择表。</span>
              </div>
            )}
          </section>
        </section>
      )}
    </div>
  );
};

export default DataLakeCatalogPage;
