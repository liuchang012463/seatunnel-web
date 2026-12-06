import DataSourceCategoryIcon from '@/components/DataSourceCategoryIcon';
import {
  ALL_DATA_SOURCE_CATEGORY_LABEL,
  dataSourceTypeLabel,
  getDataSourceCategory,
  groupDataSourcesByCategory,
  normalizeDataSourceType,
  type DataSourceCategoryKey,
} from '@/constants/dataSourceTaxonomy';
import DatabaseIcons from '@/pages/data-source/icon/DatabaseIcons';
import { ApartmentOutlined, RightOutlined, SearchOutlined } from '@ant-design/icons';
import { Button, Empty, Input, Spin, Tag } from 'antd';
import { useMemo, useState } from 'react';
import type { CatalogSource, Topology } from './service';

const sourceTypeKey = (dbType?: string | null) =>
  dataSourceTypeLabel(dbType) === '未知类型' ? 'UNKNOWN' : normalizeDataSourceType(dbType);

export default function TopologyOverview({ sources, filteredIds, topology, busy, unit, system, onOpen, onShowAll }: {
  sources: CatalogSource[];
  filteredIds?: Set<string>;
  topology?: Topology;
  busy: boolean;
  unit: string;
  system: string;
  onOpen: (id: string) => void;
  onShowAll: () => void;
}) {
  const [search, setSearch] = useState('');
  const [selection, setSelection] = useState<{ category: DataSourceCategoryKey; type?: string }>();
  const term = search.trim().toLowerCase();
  const relatedSources = useMemo(() => filteredIds ? sources.filter(({ id }) => filteredIds.has(id)) : sources,
    [filteredIds, sources]);
  const groups = useMemo(() => groupDataSourcesByCategory(relatedSources).map(({ category, records }) => {
    const counts = new Map<string, number>();
    records.forEach(({ dbType }) => {
      const type = sourceTypeKey(dbType);
      counts.set(type, (counts.get(type) ?? 0) + 1);
    });
    const types = Array.from(counts, ([type, count]) => ({ type, count, label: dataSourceTypeLabel(type) }))
      .sort((left, right) => left.label.localeCompare(right.label, 'zh-CN'));
    return { category, types, count: records.length };
  }), [relatedSources]);
  const activeGroup = groups.find(({ category }) => category.key === selection?.category);
  const activeType = activeGroup?.types.find(({ type }) => type === selection?.type);
  const matches = useMemo(() => sources.filter((source) =>
    (!activeGroup || getDataSourceCategory(source.dbType).key === activeGroup.category.key)
    && (!activeType || sourceTypeKey(source.dbType) === activeType.type)
    && (!term || [source.name, source.dbType, dataSourceTypeLabel(source.dbType), source.unitName, source.systemName]
      .some((value) => value?.toLowerCase().includes(term)))), [activeGroup, activeType, sources, term]);
  const visible = useMemo(() => filteredIds ? matches.filter(({ id }) => filteredIds.has(id)) : matches,
    [filteredIds, matches]);
  const hiddenByFilter = matches.length > 0 && visible.length === 0;
  const stats = useMemo(() => {
    const ids = new Set(visible.map(({ id }) => id));
    const ownerByAsset = new Map(topology?.assets.map(({ id, dataSourceId }) => [id, dataSourceId]));
    const counts = new Map<string, number>();
    const tasks = new Set<string>();
    let links = 0;
    for (const link of topology?.edges ?? []) {
      const owners = new Set([ownerByAsset.get(link.sourceId), ownerByAsset.get(link.targetId)]);
      let matched = false;
      for (const owner of owners) {
        if (!owner || !ids.has(owner)) continue;
        matched = true;
        counts.set(owner, (counts.get(owner) ?? 0) + 1);
      }
      if (!matched) continue;
      links++;
      if (link.task && !link.task.deleted) tasks.add(`${link.task.kind}:${link.task.id}`);
    }
    const assets = topology?.assets.filter(({ dataSourceId }) => ids.has(dataSourceId)).length ?? 0;
    return { assets, links, tasks: tasks.size, counts };
  }, [topology, visible]);
  const metrics = [
    ['数据源', visible.length],
    ['关联资产', stats.assets],
    ['拓扑关系', stats.links],
    ['关联任务', stats.tasks],
  ] as const;

  return (
    <div className="data-topology-workspace data-topology-results">
      <nav className="data-topology-browser data-topology-type-nav" aria-label="拓扑类型导航">
        <div className="data-topology-overview-heading">
          <h2>拓扑导航</h2><span>{relatedSources.length} 个数据源</span>
        </div>
        <button type="button" className="data-topology-type-item"
          aria-pressed={!activeGroup} onClick={() => setSelection(undefined)}>
          <span className="data-topology-overview-icon"><ApartmentOutlined /></span>
          <strong>{ALL_DATA_SOURCE_CATEGORY_LABEL}</strong><small>{relatedSources.length}</small>
        </button>
        {groups.length > 0 && <div className="data-topology-type-list">
          {groups.map(({ category, types, count }) => (
            <section key={category.key} aria-label={category.label} className="data-topology-type-group">
              <button type="button" className="data-topology-type-item"
                aria-pressed={activeGroup?.category.key === category.key && !activeType}
                onClick={() => setSelection({ category: category.key })}>
                <span className="data-topology-overview-icon"><DataSourceCategoryIcon category={category} /></span>
                <strong>{category.label}</strong><small>{count}</small>
              </button>
              {types.map(({ type, label, count: typeCount }) => (
                <button type="button" key={type} className="data-topology-type-item data-topology-type-item--child"
                  title={label} aria-pressed={activeType?.type === type}
                  onClick={() => setSelection({ category: category.key, type })}>
                  <span className="data-topology-overview-icon"><DatabaseIcons dbType={type} /></span>
                  <strong>{label}</strong><small>{typeCount}</small>
                </button>
              ))}
            </section>
          ))}
        </div>}
      </nav>
      <section className="data-topology-results-main" aria-label="数据源拓扑总览">
        <header className="data-topology-overview-heading">
          <h2>数据源拓扑总览</h2>
          <Input allowClear aria-label="搜索数据源" placeholder="搜索数据源、类型或归属"
            prefix={<SearchOutlined />} value={search} onChange={(event) => setSearch(event.target.value)} />
        </header>
        <div className="data-topology-source-list">
          {busy && visible.length === 0 ? <Spin aria-label="正在加载数据源" />
            : !visible.length ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={hiddenByFilter
              ? '当前范围暂无关联，取消筛选可查看全部数据源' : term ? '没有匹配的数据源' : '当前范围暂无数据源'}>
              {hiddenByFilter && <Button type="link" onClick={onShowAll}>显示全部</Button>}
            </Empty>
              : visible.map((source) => (
                <button type="button" key={source.id} className="data-topology-source-item" onClick={() => onOpen(source.id)}>
                  <span className="data-topology-overview-icon"><DatabaseIcons dbType={source.dbType ?? undefined} /></span>
                  <span className="data-topology-source-copy">
                    <strong>{source.name}</strong>
                    <small>{[source.unitName, source.systemName].filter(Boolean).join(' / ')}</small>
                  </span>
                  {source.dbType && <Tag>{dataSourceTypeLabel(source.dbType)}</Tag>}
                  <span className="data-topology-source-count">{topology ? `${stats.counts.get(source.id) ?? 0} 条关联` : '—'}</span>
                  <RightOutlined />
                </button>
              ))}
        </div>
        <footer>共 {visible.length} 个数据源</footer>
      </section>
      <aside className="data-topology-inspector" aria-label="当前结果摘要">
        <header className="data-topology-panel-heading"><h3>当前结果摘要</h3></header>
        <section className="data-topology-panel-section">
          <h4>当前范围</h4>
          <dl className="data-topology-panel-values">
            <div><dt>单位</dt><dd>{unit}</dd></div>
            <div><dt>业务系统</dt><dd>{system}</dd></div>
            <div><dt>数据源类型</dt><dd>{activeType?.label ?? activeGroup?.category.label ?? ALL_DATA_SOURCE_CATEGORY_LABEL}</dd></div>
          </dl>
        </section>
        <section className="data-topology-panel-section">
          <h4>拓扑统计</h4>
          <dl className="data-topology-metrics">
            {metrics.map(([label, count]) => (
              <div key={label}><dt>{label}</dt><dd>{topology || label === '数据源' ? count.toLocaleString('zh-CN') : '—'}</dd></div>
            ))}
          </dl>
        </section>
      </aside>
    </div>
  );
}
