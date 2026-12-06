import StatusChip from '@/components/StatusChip';
import StandardPagination from '@/components/StandardPagination';
import { LIST_PAGINATION } from '@/config/pagination';
import { history, useIntl, useLocation } from '@umijs/max';
import { AppstoreOutlined, BankOutlined, MoreOutlined, PlusOutlined, UnorderedListOutlined } from '@ant-design/icons';
import {
  Alert,
  Button,
  Drawer,
  Dropdown,
  message,
  Modal,
  Segmented,
  Spin,
  Tabs,
  Table,
} from 'antd';
import type { GetRef, TableColumnsType } from 'antd';
import dayjs from 'dayjs';
import { motion } from 'framer-motion';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import AddOrEditDataSourceModal from './components/AddOrEditDataSourceModal';
import CatalogText from './components/CatalogText';
import DataSourceCard from './components/DataSourceCard';
import EmptyState from './components/EmptyState';
import SearchBar from './components/SearchBar';
import MasterDataPage from '../master-data';
import { PAGE_ANIMATION } from './constants';
import {
  DATA_SOURCE_CATEGORIES,
  DATA_SOURCE_REGISTRY,
  availableTargetDataSourceTypes,
  filterDataSourceTypesByUsage,
  getDataSourceCategory,
} from './dataSourceRegistry';
import DatabaseIcons from './icon/DatabaseIcons';
import { getDataSourceConnectionErrorMessage } from './connectionError';
import { presentConnectionTestResult } from './connectionTestFeedback';
import './index.less';
import {
  checkDataSourceUsage,
  deleteDataSource,
  fetchBusinessSystemOptions,
  fetchBusinessSystemOption,
  fetchDataSourcePage,
  fetchDataSourceUnitOptions,
  normalizeDataSourcePageResult,
  testDataSourceConnection,
  unwrapMasterDataList,
  updateDataSourceStatus,
} from './service';
import type {
  BusinessSystemOption,
  DataSourceLifecycleStatus,
  DataSourceModalRef,
  DataSourceOperateType,
  DataSourcePageParams,
  DataSourceRecord,
  DataSourceUnitOption,
  PaginationInfo,
} from './types';
import { explorationActionLabel } from './components/profileStatus';
import DataSourceLifecycleStatusTag from './components/DataSourceLifecycleStatus';
import DataSourceStatus from './components/DataSourceStatus';
import { profileStatusConfig } from './components/profileStatus';
import { isAssetExplorationDbType } from '@/utils/assetExplorationStatus';
import { explorationMetadataStatus } from '@/utils/explorationStatus';
import { withTimeout } from '@/utils/withTimeout';
import { stripLayoutPrefix, withLayoutPrefix } from '@/utils/iframeLayout';

const { confirm } = Modal;

const formatDateTime = (value?: string) => (value ? dayjs(value).format('YYYY-MM-DD HH:mm') : '-');

type DataSourceViewMode = 'card' | 'list';

const typesForUsage = (usage: 'SOURCE' | 'SINK') => usage === 'SINK'
  ? availableTargetDataSourceTypes()
  : filterDataSourceTypesByUsage(DATA_SOURCE_REGISTRY, 'SOURCE');

const DataSourcePage: React.FC = () => {
  const intl = useIntl();
  const location = useLocation();
  // URL 是业务系统筛选的唯一来源，包括从态势跳转、刷新以及前进/后退。
  const routeFilters = new URLSearchParams(location.search);
  const selectedBusinessSystem = routeFilters.get('businessSystemId') || undefined;
  const modalRef = useRef<DataSourceModalRef>(null);
  const catalogTableRef = useRef<GetRef<typeof Table>>(null);
  const listRequest = useRef(0);
  const businessSystemRequest = useRef(0);
  // 源端 / 目标端页签：支持路径 /target-connection 与 ?usage=SINK
  const usageView =
    location.pathname.endsWith('/target-connection') ||
    new URLSearchParams(location.search).get('usage') === 'SINK'
      ? 'SINK'
      : 'SOURCE';

  const [loading, setLoading] = useState(false);
  const [listError, setListError] = useState<string>();
  const [dataSourceList, setDataSourceList] = useState<DataSourceRecord[]>([]);
  const [viewMode, setViewMode] = useState<DataSourceViewMode>(() => routeFilters.get('view') === 'list' ? 'list' : 'card');
  const [pagination, setPagination] = useState<PaginationInfo>(() => ({
    pageNo: 1, pageSize: LIST_PAGINATION[viewMode === 'list' ? 'single' : 'card'].pageSize, total: 0,
  }));
  const [searchKeyword, setSearchKeyword] = useState(() => routeFilters.get('keyword') || '');
  const [selectedCategory, setSelectedCategory] = useState<string>(() => routeFilters.get('category') || 'ALL');
  const [unitOptions, setUnitOptions] = useState<DataSourceUnitOption[]>([]);
  const [unitFilter, setUnitFilter] = useState<string | undefined>(() => routeFilters.get('unitId') || undefined);
  const [systemDirectory, setSystemDirectory] = useState<{ unitId: string; items: BusinessSystemOption[] }>();
  const [systemLookup, setSystemLookup] = useState<{ id: string; option?: BusinessSystemOption }>();
  const [selectedStatus, setSelectedStatus] = useState<DataSourceLifecycleStatus>();
  const [masterDataOpen, setMasterDataOpen] = useState(false);
  const [masterDataRefreshKey, setMasterDataRefreshKey] = useState(0);
  const [usageCounts, setUsageCounts] = useState<Partial<Record<'SOURCE' | 'SINK', number>>>({});

  const linkedSystem = (systemLookup?.id === selectedBusinessSystem ? systemLookup?.option : undefined)
    ?? systemDirectory?.items.find(({ id }) => String(id) === selectedBusinessSystem);
  const selectedUnit = selectedBusinessSystem
    ? linkedSystem?.unitId == null ? undefined : String(linkedSystem.unitId)
    : unitFilter;
  const businessSystemOptions = systemDirectory?.unitId === selectedUnit ? systemDirectory?.items ?? [] : [];
  const selectedSystemLabel = linkedSystem?.systemName
    || (systemLookup?.id === selectedBusinessSystem ? '所选业务系统' : '正在读取业务系统');

  useEffect(() => {
    catalogTableRef.current?.scrollTo({ top: 0 });
  }, [dataSourceList]);

  const refreshUnitOptions = async () => {
    try {
      const response = await fetchDataSourceUnitOptions();
      if (response.code === 0) {
        setUnitOptions(unwrapMasterDataList(response));
      }
    } catch (_) {
      setUnitOptions([]);
    }
  };

  const refreshBusinessSystemOptions = async (unitId?: string) => {
    const sequence = ++businessSystemRequest.current;
    if (!unitId) {
      setSystemDirectory(undefined);
      return;
    }

    try {
      const response = await fetchBusinessSystemOptions(unitId);
      if (sequence !== businessSystemRequest.current) return;
      if (response.code === 0) {
        setSystemDirectory({ unitId, items: unwrapMasterDataList(response) });
      }
    } catch (_) {
      if (sequence === businessSystemRequest.current) setSystemDirectory(undefined);
    }
  };

  const fetchList = async (params?: Partial<DataSourcePageParams>) => {
    const sequence = ++listRequest.current;
    try {
      setLoading(true);
      setListError(undefined);

      const requestParams: DataSourcePageParams = {
        pageNo: pagination.pageNo,
        pageSize: pagination.pageSize,
        name: searchKeyword.trim() || undefined,
        dbTypes: selectedCategory === 'ALL' ? undefined : selectedCategoryConfig?.dbTypes || [],
        ...(usageView === 'SOURCE' ? { sourceEnabled: true } : {}),
        ...(usageView === 'SINK' ? { sinkEnabled: true } : {}),
        unitId: selectedUnit || undefined,
        businessSystemId: selectedBusinessSystem || undefined,
        status: selectedStatus,
        excludeSystemManaged: true,
        ...params,
      };

      const supportedTypes = new Set(
        typesForUsage(usageView).map((item) => item.dbType),
      );
      const requestedTypes = requestParams.dbTypes || DATA_SOURCE_REGISTRY.map((item) => item.dbType);
      requestParams.dbTypes = requestedTypes.filter((dbType) => supportedTypes.has(dbType));
      if (requestParams.dbTypes.length === 0) {
        setDataSourceList([]);
        setPagination((current) => ({ ...current, total: 0 }));
        return;
      }

      const response = await withTimeout(
        fetchDataSourcePage(requestParams),
        10000,
        '数据源列表请求超时，请稍后重试',
      );

      if (response.code !== 0) {
        throw new Error(response.message || '数据源列表加载失败');
      }

      if (sequence !== listRequest.current) return;
      const page = normalizeDataSourcePageResult(response.data);
      setDataSourceList(page.bizData);
      setPagination(page.pagination);
    } catch (error: any) {
      if (sequence !== listRequest.current) return;
      setDataSourceList([]);
      setPagination((current) => ({ ...current, total: 0 }));
      setListError(error?.message || '数据源列表加载失败，请稍后重试');
    } finally {
      if (sequence === listRequest.current) setLoading(false);
    }
  };

  const selectedCategoryConfig = DATA_SOURCE_CATEGORIES.find((category) => category.key === selectedCategory);

  const refreshUsageCounts = async () => {
    await Promise.all(
      (['SOURCE', 'SINK'] as const).map(async (usage) => {
        const dbTypes = typesForUsage(usage).map((item) => item.dbType);
        if (dbTypes.length === 0) {
          setUsageCounts((current) => ({ ...current, [usage]: 0 }));
          return;
        }

        try {
          const response = await fetchDataSourcePage({
            pageNo: 1,
            pageSize: 1,
            dbTypes,
            ...(usage === 'SOURCE' ? { sourceEnabled: true } : { sinkEnabled: true }),
            excludeSystemManaged: true,
          });
          if (response.code !== 0) return;

          const page = normalizeDataSourcePageResult(response.data);
          setUsageCounts((current) => ({ ...current, [usage]: page.pagination.total }));
        } catch (_) {}
      }),
    );
  };

  useEffect(() => {
    refreshUnitOptions();
  }, []);

  useEffect(() => {
    refreshUsageCounts();
  }, []);

  useEffect(() => {
    refreshBusinessSystemOptions(selectedUnit);
  }, [selectedUnit]);

  useEffect(() => {
    setPagination((current) => ({ ...current, pageNo: 1 }));
    if (!selectedBusinessSystem) {
      setSystemLookup(undefined);
      return;
    }
    let active = true;
    void fetchBusinessSystemOption(selectedBusinessSystem).then((response) => {
      if (active) {
        const option = response.code === 0 && String(response.data?.id) === selectedBusinessSystem
          ? response.data : undefined;
        setSystemLookup({ id: selectedBusinessSystem, option });
      }
    }).catch(() => {
      // 权限或主数据变更不应清空 URL 指定的筛选条件。
      if (active) setSystemLookup({ id: selectedBusinessSystem });
    });
    return () => { active = false; };
  }, [selectedBusinessSystem]);

  useEffect(() => {
    const timer = window.setTimeout(
      () => {
        fetchList({
          pageNo: pagination.pageNo,
          pageSize: pagination.pageSize,
          name: searchKeyword.trim() || undefined,
          dbTypes: selectedCategory === 'ALL' ? undefined : selectedCategoryConfig?.dbTypes || [],
        });
      },
      searchKeyword ? 300 : 0,
    );
    return () => {
      window.clearTimeout(timer);
      listRequest.current += 1;
    };
    // Scalar pagination fields avoid a request loop when the server returns pagination metadata.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    pagination.pageNo,
    pagination.pageSize,
    searchKeyword,
    selectedCategory,
    selectedUnit,
    selectedBusinessSystem,
    selectedStatus,
    usageView,
  ]);

  const hasActiveFilters = Boolean(
    searchKeyword.trim() ||
      selectedCategory !== 'ALL' ||
      selectedUnit ||
      selectedBusinessSystem ||
      selectedStatus,
  );

  const updateBusinessSystem = (id?: string) => {
    if (id === selectedBusinessSystem) return;
    const query = new URLSearchParams(location.search);
    if (id) query.set('businessSystemId', id);
    else query.delete('businessSystemId');
    history.replace({ pathname: location.pathname, search: query.size ? `?${query}` : '', hash: location.hash });
  };

  const resetFilters = () => {
    setSearchKeyword('');
    setSelectedCategory('ALL');
    setUnitFilter(undefined);
    updateBusinessSystem();
    setSelectedStatus(undefined);
    setPagination((current) => ({ ...current, pageNo: 1 }));
  };

  const handleRefresh = () => {
    fetchList();
    refreshUnitOptions();
    refreshUsageCounts();
  };

  const closeMasterData = () => {
    setMasterDataOpen(false);
    // 主页和已经打开的编辑表单各自缓存选项，关闭维护抽屉时同时刷新。
    void refreshUnitOptions();
    void refreshBusinessSystemOptions(selectedUnit);
    setMasterDataRefreshKey((current) => current + 1);
  };

  const handleUsageViewChange = (nextUsage: 'SOURCE' | 'SINK') => {
    if (nextUsage !== usageView) {
      listRequest.current += 1;
      setDataSourceList([]);
      setSelectedCategory('ALL');
      setPagination((current) => ({ ...current, pageNo: 1 }));
    }

    const nextPath = withLayoutPrefix(nextUsage === 'SOURCE'
      ? '/data-source/source-connection'
      : '/data-source/target-connection', location.pathname);
    if (nextUsage !== usageView || location.pathname !== nextPath) {
      const query = new URLSearchParams(location.search);
      // 目标端旧链接支持 ?usage=SINK，但切到源端后不能延用这一覆盖参数。
      query.delete('usage');
      history.push({ pathname: nextPath, search: query.size ? `?${query}` : '', hash: location.hash });
    }
  };

  const handleCreate = () => {
    modalRef.current?.open({
      operateType: 'CREATE' as DataSourceOperateType,
      defaultUsage: usageView,
      onSuccess: handleRefresh,
    });
  };

  const handleEdit = (record: DataSourceRecord) => {
    modalRef.current?.open({
      operateType: 'EDIT' as DataSourceOperateType,
      currentRecord: record,
      onSuccess: handleRefresh,
    });
  };

  const handleDelete = async (record: DataSourceRecord) => {
    if (!record.id) {
      message.error(
        intl.formatMessage({
          id: 'pages.datasource.message.idNotExist',
          defaultMessage: 'id does not exist',
        }),
      );
      return;
    }
    const dataSourceId = record.id;

    try {
      const usageResponse = await checkDataSourceUsage(dataSourceId);
      if (usageResponse.code !== 0) {
        message.error(usageResponse.message || usageResponse.msg || '检查数据源任务关联失败，请稍后重试');
        return;
      }

      if (usageResponse.data) {
        Modal.warning({
          title: '数据源暂不可删除',
          centered: true,
          content: (
            <span>
              数据源 <strong>{record.name || '-'}</strong> 当前已被任务引用，请先解除任务关联后再删除。
            </span>
          ),
          okText: '知道了',
        });
        return;
      }
    } catch (error: any) {
      message.error(
        error?.response?.data?.message || error?.response?.data?.msg || '检查数据源任务关联失败，请稍后重试',
      );
      return;
    }

    confirm({
      title: intl.formatMessage({
        id: 'pages.datasource.delete.confirmTitle',
        defaultMessage: 'Are you sure you want to delete it ?',
      }),
      centered: true,
      content: (
        <span>
          {intl.formatMessage(
            {
              id: 'pages.datasource.delete.confirmContentLine1',
              defaultMessage: 'Are you sure you delete datasource [{name}] ?',
            },
            {
              name: <span style={{ color: 'orange' }}>{record.name}</span>,
            },
          )}
          <br />
          {intl.formatMessage({
            id: 'pages.datasource.delete.confirmContentLine2',
            defaultMessage: 'Once a data source is deleted, it cannot be recovered. Please proceed with caution.',
          })}
        </span>
      ),
      okText: intl.formatMessage({
        id: 'pages.datasource.delete.okText',
        defaultMessage: 'Delete',
      }),
      okType: 'primary',
      okButtonProps: {
        size: 'small',
        danger: true,
      },
      cancelButtonProps: {
        size: 'small',
      },
      maskClosable: true,
      async onOk() {
        try {
          const response = await deleteDataSource(dataSourceId);

          if (response.code !== 0) {
            message.error(response.message || response.msg || '删除数据源失败，请稍后重试');
            return;
          }

          message.success(response.message || 'Delete success');
          handleRefresh();
        } catch (error: any) {
          message.error(error?.response?.data?.message || error?.response?.data?.msg || '删除数据源失败，请稍后重试');
        }
      },
    });
  };

  const handleTestConnection = async (record: DataSourceRecord) => {
    if (!record.id) {
      message.error(
        intl.formatMessage({
          id: 'pages.datasource.message.unknownError',
          defaultMessage: 'Unknown error',
        }),
      );
      return;
    }

    const hideLoading = message.loading(`正在测试「${record.name || '数据源'}」连接…`, 0);
    try {
      const response = await testDataSourceConnection(record.id);
      if (response?.code !== 0 || response?.data !== true) {
        const detail =
          response?.code === 0
            ? '连接验证未通过，连接器未返回具体原因，请检查主机、端口、数据库和账号配置。'
            : getDataSourceConnectionErrorMessage(response);
        presentConnectionTestResult({
          success: false,
          detail,
          dataSourceName: record.name,
          onEdit: () => handleEdit(record),
        });
        handleRefresh();
        return;
      }

      presentConnectionTestResult({
        success: true,
        detail: '卡片上的连通状态将刷新为「连通正常」。',
        dataSourceName: record.name,
      });
      handleRefresh();
    } catch (error) {
      presentConnectionTestResult({
        success: false,
        detail: getDataSourceConnectionErrorMessage(error),
        dataSourceName: record.name,
        onEdit: () => handleEdit(record),
      });
      handleRefresh();
    } finally {
      hideLoading();
    }
  };

  const handleViewExploration = (record: DataSourceRecord) => {
    if (!record.id) {
      return;
    }
    if (explorationActionLabel(record) !== '查看探查结果') {
      const params = new URLSearchParams({
        keyword: record.name || '',
        category: getDataSourceCategory(record.dbType).key,
      });
      history.push(withLayoutPrefix(`/data-exploration/overview?${params}`, location.pathname));
      return;
    }
    const back = new URLSearchParams(location.search);
    for (const [key, value] of Object.entries({
      keyword: searchKeyword, unitId: selectedUnit, view: viewMode, category: selectedCategory,
    })) {
      if (value) back.set(key, value);
      else back.delete(key);
    }
    const query = new URLSearchParams({
      dataSourceId: String(record.id),
      returnTo: `${stripLayoutPrefix(location.pathname)}?${back}${location.hash}`,
    });
    if (record.dbType) query.set('dbType', record.dbType);
    history.push(withLayoutPrefix(`/data-exploration/results?${query.toString()}`, location.pathname));
  };

  const handleStatusChange = (record: DataSourceRecord, nextStatus: DataSourceLifecycleStatus) => {
    const statusLabel = {
      ENABLED: '启用',
      DISABLED: '停用',
      REVOKED: '注销',
    }[nextStatus];

    confirm({
      title: `确认${statusLabel}数据源？`,
      centered: true,
      content:
        nextStatus === 'REVOKED'
          ? `数据源“${record.name || '-'}”注销后不可恢复启用，但记录仍会保留。`
          : `数据源“${record.name || '-'}”将变更为“${statusLabel}”状态。`,
      okText: '确认',
      cancelText: '取消',
      okButtonProps: { danger: nextStatus === 'REVOKED' },
      async onOk() {
        if (!record.id) {
          message.error('数据源 ID 不存在');
          return;
        }

        try {
          const response = await updateDataSourceStatus(record.id, nextStatus);
          if (response.code !== 0) {
            message.error(response.message || '状态更新失败');
            return;
          }

          message.success(`数据源已${statusLabel}`);
          handleRefresh();
        } catch (error: any) {
          message.error(error?.message || '状态更新失败');
        }
      },
    });
  };

  const dataSourceColumns: TableColumnsType<DataSourceRecord> = useMemo(() => [
    {
      title: '数据源',
      key: 'name',
      align: 'left',
      className: 'datasource-catalog-col--left',
      width: 140,
      render: (_value, record) => (
        <CatalogText
          text={record.name || '-'}
          className="datasource-catalog-name-link"
          disabled={record.status === 'REVOKED' || record.metadataSyncStatus === 'DELETING'}
          onClick={() => handleEdit(record)}
        />
      ),
    },
    {
      title: '连接地址',
      key: 'jdbcUrl',
      width: 168,
      render: (_value, record) => <CatalogText text={record.jdbcUrl || '-'} className="datasource-catalog-name-url" />,
    },
    {
      title: '类型',
      key: 'dbType',
      align: 'left',
      className: 'datasource-catalog-col--left',
      width: 130,
      render: (_value, record) => {
        const category = getDataSourceCategory(record.dbType);
        return (
          <span className="datasource-catalog-datatype">
            <DatabaseIcons dbType={record.dbType} width="16" height="16" />
            <CatalogText text={category.label} />
          </span>
        );
      },
    },
    {
      title: '归属',
      key: 'owner',
      align: 'left',
      className: 'datasource-catalog-col--left',
      width: 150,
      render: (_value, record) => {
        const owner = [record.unitName, record.businessSystemName || record.systemName]
          .filter(Boolean)
          .join(' / ');
        return <CatalogText text={owner || '-'} className="datasource-catalog-owner" />;
      },
    },
    {
      title: '连通检测',
      key: 'connStatus',
      align: 'center',
      width: 96,
      render: (_value, record) => <DataSourceStatus status={record.connStatus} />,
    },
    {
      title: '状态',
      key: 'status',
      align: 'center',
      width: 96,
      render: (_value, record) => <DataSourceLifecycleStatusTag status={record.status} />,
    },
    {
      title: '探查状态',
      key: 'profileStatus',
      align: 'center',
      width: 140,
      render: (_value, record) => {
        if (isAssetExplorationDbType(record.dbType)
          || ['DELETING', 'DELETE_PAUSED'].includes(record.metadataSyncStatus || '')) {
          const status = explorationMetadataStatus(record);
          const tone = status.color === 'default' ? 'neutral' : status.color;
          return <StatusChip tone={tone} label={status.label} detail={status.detail || "元数据同步状态"} />;
        }
        const status = profileStatusConfig(record.profileStatus);
        return <StatusChip tone={status.tone} label={status.text} detail={status.detail} />;
      },
    },
    {
      title: '更新时间',
      key: 'updateTime',
      width: 136,
      render: (_value, record) => <CatalogText text={formatDateTime(record.updateTime)} />,
    },
    {
      title: '操作',
      key: 'actions',
      align: 'center',
      width: 254,
      fixed: 'right',
      render: (_value, record) => {
        const currentStatus = record.status || 'ENABLED';
        const isRevoked = currentStatus === 'REVOKED';
        const isDeleting = record.metadataSyncStatus === 'DELETING';
        const isActionDisabled = isRevoked || isDeleting;
        const nextStatus = currentStatus === 'DISABLED' ? 'ENABLED' : 'DISABLED';
        const statusActionLabel = currentStatus === 'DISABLED' ? '启用' : '停用';

        const moreItems = [
          {
            key: 'lifecycle',
            label: statusActionLabel,
            disabled: isActionDisabled,
            onClick: () => handleStatusChange(record, nextStatus),
          },
          {
            key: 'revoke',
            label: '注销',
            disabled: isActionDisabled,
            onClick: () => handleStatusChange(record, 'REVOKED'),
          },
          { type: 'divider' as const },
          {
            key: 'delete',
            label: '删除',
            danger: true,
            disabled: isDeleting,
            onClick: () => handleDelete(record),
          },
        ];

        return (
          <div className="datasource-catalog-actions">
            <button
              type="button"
              className="datasource-catalog-action datasource-catalog-action--test"
              aria-label={`测试连接 ${record.name || ''}`}
              disabled={isActionDisabled}
              onClick={() => void handleTestConnection(record)}
            >
              测试连接
            </button>
            <button
              type="button"
              className="datasource-catalog-action datasource-catalog-action--primary"
              aria-label={`编辑 ${record.name || ''}`}
              disabled={isActionDisabled}
              onClick={() => handleEdit(record)}
            >
              编辑
            </button>
            <button
              type="button"
              className="datasource-catalog-action datasource-catalog-action--primary"
              aria-label={`${explorationActionLabel(record)} ${record.name || ''}`}
              disabled={isActionDisabled}
              onClick={() => handleViewExploration(record)}
            >
              {explorationActionLabel(record)}
            </button>
            <Dropdown trigger={['click']} menu={{ items: moreItems }}>
              <button
                type="button"
                className="datasource-catalog-action datasource-catalog-action--neutral"
                aria-haspopup="menu"
                aria-label={`更多数据源操作 ${record.name || ''}`}
                disabled={isDeleting}
              >
                <MoreOutlined aria-hidden />
                更多
              </button>
            </Dropdown>
          </div>
        );
      },
    },
  ], [
    handleDelete,
    handleEdit,
    handleStatusChange,
    handleTestConnection,
    handleViewExploration,
    pagination.pageNo,
    pagination.pageSize,
  ]);

  const handleViewModeChange = (mode: DataSourceViewMode) => {
    if (mode === viewMode) return;
    setViewMode(mode);
    setPagination((current) => ({
      ...current, pageNo: 1, pageSize: LIST_PAGINATION[mode === 'list' ? 'single' : 'card'].pageSize,
    }));
  };

  const emptyState = !loading && !listError ? (
    <EmptyState onCreate={handleCreate} filtered={hasActiveFilters} onClearFilters={resetFilters} />
  ) : null;
  const paginationControls = (
    <StandardPagination
      profile={viewMode === 'list' ? 'single' : 'card'}
      current={pagination.pageNo}
      pageSize={pagination.pageSize}
      total={pagination.total}
      onChange={(pageNo, pageSize) => setPagination((current) => ({ ...current, pageNo, pageSize }))}
    />
  );

  return (
    <>
        <div className="datasource-page-container">
          <div className="datasource-page-content">
            <motion.div
              className="datasource-page-stack"
              initial="hidden"
              animate="visible"
              variants={PAGE_ANIMATION.sectionStagger}
            >
              <motion.div variants={PAGE_ANIMATION.fadeUp}>
                <Tabs
                  className="datasource-usage-tabs"
                  activeKey={usageView}
                  onChange={(key) => handleUsageViewChange(key as 'SOURCE' | 'SINK')}
                  items={[
                    {
                      key: 'SOURCE',
                      label: (
                        <span className="datasource-usage-tab-label">
                          <span>源端连接</span>
                          {usageCounts.SOURCE !== undefined ? (
                            <span className="datasource-usage-tab-count">({usageCounts.SOURCE})</span>
                          ) : null}
                        </span>
                      ),
                    },
                    {
                      key: 'SINK',
                      label: (
                        <span className="datasource-usage-tab-label">
                          <span>目标端连接</span>
                          {usageCounts.SINK !== undefined ? (
                            <span className="datasource-usage-tab-count">({usageCounts.SINK})</span>
                          ) : null}
                        </span>
                      ),
                    },
                  ]}
                />
              </motion.div>

              <motion.div variants={PAGE_ANIMATION.fadeUp} className="datasource-page-toolbar">
                <SearchBar
                  value={searchKeyword}
                  onChange={(value) => {
                    setSearchKeyword(value);
                    setPagination((current) => ({ ...current, pageNo: 1 }));
                  }}
                  unitOptions={unitOptions}
                  selectedUnit={selectedUnit}
                  onUnitChange={(value) => {
                    setUnitFilter(value);
                    updateBusinessSystem();
                    setPagination((current) => ({ ...current, pageNo: 1 }));
                  }}
                  businessSystemOptions={businessSystemOptions}
                  selectedBusinessSystem={selectedBusinessSystem}
                  selectedBusinessSystemLabel={selectedSystemLabel}
                  onBusinessSystemChange={(value) => {
                    if (!value) setUnitFilter(selectedUnit);
                    updateBusinessSystem(value);
                    setPagination((current) => ({ ...current, pageNo: 1 }));
                  }}
                  selectedStatus={selectedStatus}
                  onStatusChange={(value) => {
                    setSelectedStatus(value as DataSourceLifecycleStatus | undefined);
                    setPagination((current) => ({ ...current, pageNo: 1 }));
                  }}
                />
                <div className="datasource-toolbar-actions">
                  <Button icon={<BankOutlined aria-hidden />} onClick={() => setMasterDataOpen(true)}>
                    单位与业务系统
                  </Button>
                  <Button
                    type="primary"
                    icon={<PlusOutlined />}
                    size="middle"
                    onClick={handleCreate}
                    className="datasource-create-button"
                  >
                    新建数据源
                  </Button>
                </div>
              </motion.div>

              <motion.div variants={PAGE_ANIMATION.fadeUp} className="datasource-page-header">
                <div className="flex min-w-0 flex-1 flex-wrap gap-2">
                  <Button
                    type={selectedCategory === 'ALL' ? 'primary' : 'default'}
                    onClick={() => {
                      setSelectedCategory('ALL');
                      setPagination((current) => ({ ...current, pageNo: 1 }));
                    }}
                  >
                    全部
                  </Button>
                  {DATA_SOURCE_CATEGORIES.filter((category) =>
                    typesForUsage(usageView).some((item) => item.category === category.key)
                  ).map((category) => (
                    <Button
                      key={category.key}
                      type={selectedCategory === category.key ? 'primary' : 'default'}
                      onClick={() => {
                        setSelectedCategory(category.key);
                        setPagination((current) => ({ ...current, pageNo: 1 }));
                      }}
                    >
                      {category.label}
                    </Button>
                  ))}
                </div>
                <div className="datasource-catalog-panel__controls">
                  <Segmented
                    aria-label="数据源视图"
                    className="datasource-view-switcher"
                    value={viewMode}
                    onChange={(value) => handleViewModeChange(value as DataSourceViewMode)}
                    options={[
                      {
                        label: (
                          <span className="datasource-view-option">
                            <AppstoreOutlined />
                            卡片
                          </span>
                        ),
                        value: 'card',
                      },
                      {
                        label: (
                          <span className="datasource-view-option">
                            <UnorderedListOutlined />
                            列表
                          </span>
                        ),
                        value: 'list',
                      },
                    ]}
                  />
                </div>
              </motion.div>

              {listError ? (
                <Alert
                  className="datasource-list-error"
                  type="error"
                  showIcon
                  message="数据源列表加载失败"
                  description={listError}
                  action={<Button type="link" onClick={handleRefresh}>重试</Button>}
                />
              ) : null}

              <Spin spinning={loading} className="datasource-page-main" wrapperClassName="datasource-page-main">
                <motion.div
                  className="datasource-page-stack"
                  variants={PAGE_ANIMATION.cardStagger}
                  initial="hidden"
                  animate="visible"
                >
                  {viewMode === 'list' ? (
                    <section className="datasource-catalog-panel datasource-catalog-panel--list">
                      <Table<DataSourceRecord>
                        ref={catalogTableRef}
                        rowKey={(record) => String(record.id || record.name)}
                        className="datasource-catalog-table st-list-table"
                        columns={dataSourceColumns}
                        dataSource={dataSourceList}
                        pagination={false}
                        scroll={{ x: 1310, y: '100%' }}
                        tableLayout="fixed"
                        locale={{ emptyText: emptyState }}
                      />
                      {paginationControls}
                    </section>
                  ) : (
                    <section className="datasource-catalog-panel datasource-catalog-panel--cards">
                      <div className="datasource-catalog-panel__body">
                        {dataSourceList.length > 0 ? (
                          <div className="datasource-card-grid">
                            {dataSourceList.map((record, index) => (
                              <DataSourceCard
                                key={String(record.id || record.name || `data-source-${index}`)}
                                record={record}
                                onEdit={handleEdit}
                                onDelete={(currentRecord) => {
                                  void handleDelete(currentRecord);
                                }}
                                onTestConnection={(currentRecord) => {
                                  void handleTestConnection(currentRecord);
                                }}
                                onViewExploration={handleViewExploration}
                                onStatusChange={handleStatusChange}
                              />
                            ))}
                          </div>
                        ) : emptyState}
                      </div>
                      {paginationControls}
                    </section>
                  )}
                </motion.div>
              </Spin>
            </motion.div>
          </div>
        </div>

      <AddOrEditDataSourceModal
        ref={modalRef}
        onManageMasterData={() => setMasterDataOpen(true)}
        masterDataRefreshKey={masterDataRefreshKey}
      />
      <Drawer
        title="单位与业务系统维护"
        placement="right"
        width={1120}
        open={masterDataOpen}
        destroyOnHidden
        onClose={closeMasterData}
        styles={{ body: { padding: '8px 20px 24px' } }}
      >
        <MasterDataPage embedded />
      </Drawer>
    </>
  );
};

export default DataSourcePage;
