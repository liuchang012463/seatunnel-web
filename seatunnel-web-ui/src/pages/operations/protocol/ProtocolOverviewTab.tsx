import { dataSourceTypeLabel, type DataSourceCategoryKey } from '@/constants/dataSourceTaxonomy';
import type { Protocol, ProtocolCatalog, ProtocolComponent } from '@/services/protocol';
import { Button, Empty, Spin } from 'antd';
import { useState, type CSSProperties, type ReactNode } from 'react';
import { GovernanceCellText } from '../governance/shared';
import { categories, categoryOf, compatibleVersion, modesOf, typeLabels, type OpenManual } from './catalog';

type Side = 'SOURCE' | 'SINK';
const categoryStyle = (key: DataSourceCategoryKey) => ({
  '--protocol-category': categories.find((category) => category.key === key)?.color,
}) as CSSProperties;
// These four visual groups summarize compatibility without reclassifying the catalog.
const baselines = [
  { name: '关系型数据库（含 CDC）', tone: 'source', keys: ['RELATIONAL'] },
  { name: 'OLAP 与消息队列', tone: 'sink', keys: ['OLAP', 'MESSAGE_QUEUE'] },
  { name: '文件对象与 API 服务', tone: 'transform', keys: ['FILE_TRANSFER', 'API'] },
  { name: '边缘接入', tone: 'edge', keys: [] },
] as const;
const sinkCategoryLabels: Record<string, string> = {
  RELATIONAL: '关系', OLAP: '分析', MESSAGE_QUEUE: '消息', FILE_TRANSFER: '文件',
};

function Corners() {
  return <><i className="protocol-corner-bl" aria-hidden="true" /><i className="protocol-corner-br" aria-hidden="true" /></>;
}

function Panel({ title, children, meta, className = '' }: { title: string; children: ReactNode; meta?: ReactNode; className?: string }) {
  return <section className={`protocol-panel ${className}`} aria-label={title}>
    <Corners />
    <header className="protocol-panel-heading"><h2>{title} <span aria-hidden="true">&gt;&gt;&gt;</span></h2>{meta}</header>{children}
  </section>;
}

function Flow({ left, right }: { left: boolean; right: boolean }) {
  return <svg className="protocol-flow" viewBox="0 0 1000 360" preserveAspectRatio="none" aria-hidden="true">
    {[35, 105, 180, 255, 325].map((y) =>
      <path key={y} data-lit={left} d={`M 388 ${y} C 428 ${y}, 420 180, 465 180`} />)}
    {[45, 133, 220, 308].map((y) =>
      <path key={y} data-lit={right} d={`M 535 180 C 579 180, 576 ${y}, 613 ${y}`} />)}
  </svg>;
}

function Coverage({ rows }: { rows: Protocol[] }) {
  const groups = [
    { label: '批量同步', count: rows.filter((p) => modesOf(p).includes('批量')).length, tone: 'source' },
    { label: '实时流式', count: rows.filter((p) => modesOf(p).includes('实时')).length, tone: 'transform' },
    { label: '文件对象', count: rows.filter((p) => categoryOf(p) === 'FILE_TRANSFER').length, tone: 'sink' },
    { label: '边缘接入', count: rows.filter((p) => categoryOf(p) === 'EDGE').length, tone: 'edge' },
  ];
  const total = groups.reduce((sum, item) => sum + item.count, 0);
  let offset = 0;
  return <div className="protocol-coverage protocol-panel-pad" aria-label="同一协议可覆盖多个场景">
    <svg viewBox="0 0 80 80" aria-hidden="true">
      <circle cx="40" cy="40" r="31" fill="none" stroke="var(--st-color-line)" strokeWidth="9" />
      {groups.map(({ label, count, tone }) => {
        const percent = count / (total || 1) * 100;
        const segment = <circle key={label} data-tone={tone} cx="40" cy="40" r="31" pathLength="100" fill="none" stroke="var(--protocol-tone)" strokeWidth="9"
          transform="rotate(-90 40 40)" strokeDasharray={`${Math.max(0, percent - 1)} 100`} strokeDashoffset={-offset} />;
        offset += percent;
        return segment;
      })}
      <text x="40" y="45" textAnchor="middle" fill="currentColor">{rows[0]?.defaultVersion?.replace(/\.0$/, '') || '3.0'}</text>
    </svg>
    <ul>{groups.map(({ label, count, tone }) => <li key={label} data-tone={tone}>{label}<strong>{count}</strong></li>)}</ul>
  </div>;
}

export default function ProtocolOverviewTab({ catalog, loading, failed, onDocs }: {
  catalog?: ProtocolCatalog; loading: boolean; failed: boolean; onDocs: OpenManual;
}) {
  const [category, setCategory] = useState<string>();
  const [active, setActive] = useState<{ code: string; direction: Side }>();
  if (!catalog) return <section className="governance-panel">{loading ? <Spin /> : !failed && <Empty description="暂无内置协议" />}</section>;

  const { protocols, components = [] } = catalog;
  // Group the topology in the same category order as its filters and reference board.
  const ordered = [...protocols].sort((a, b) => categories.findIndex(({ key }) => key === categoryOf(a))
    - categories.findIndex(({ key }) => key === categoryOf(b)) || Number(b.code === 'DORIS') - Number(a.code === 'DORIS'));
  const source = ordered.filter((p) => p.supportSource);
  const sink = ordered.filter((p) => p.supportSink);
  const transforms = components.filter((c) => c.direction === 'TRANSFORM');
  const env = components.find((c) => c.direction === 'ENV');
  const focus = active && protocols.find((p) => p.code === active.code && (!category || categoryOf(p) === category));
  const selected = focus || source.find((p) => !category || categoryOf(p) === category) || sink.find((p) => categoryOf(p) === category);
  const selectedSide = focus && active ? active.direction : selected?.supportSource ? 'SOURCE' : 'SINK';
  const counts = (rows: Protocol[], key: string) => rows.filter((p) => categoryOf(p) === key).length;
  const baseline = (keys: readonly DataSourceCategoryKey[], tone: string) => ordered
    .filter((protocol) => tone === 'edge' ? protocol.category === 'EDGE' : keys.includes(categoryOf(protocol)))
    .map((protocol) => {
      const type = dataSourceTypeLabel(protocol.code);
      return (type === '未知类型' ? protocol.name : type) + ' ' + compatibleVersion(protocol).replace(/（.*）/, '');
    }).join(' · ');
  const open = (c: ProtocolComponent) => onDocs(c.code, c.direction);
  const side = (direction: Side, items: Protocol[]) => <section className="protocol-topology-side" data-side={direction} data-tone={direction === 'SOURCE' ? 'source' : 'sink'}>
    <div className="protocol-side-heading">
      <h3>{direction === 'SOURCE' ? 'Source 接入协议' : 'Sink 写出协议'}（{items.length}）</h3>
      <span>{category ? `匹配 ${counts(items, category)} 项` : `全部 ${items.length} 张卡片`}</span>
    </div>
    <div className="protocol-nodes">
      {items.map((p) => <button type="button" key={p.code} className="protocol-node" data-category={categoryOf(p)} style={categoryStyle(categoryOf(p))}
        data-dimmed={!!category && categoryOf(p) !== category} aria-pressed={selected?.code === p.code && selectedSide === direction}
        title={p.name} onClick={() => setActive({ code: p.code, direction })}>
        <i aria-hidden="true" /><span className="protocol-node-name">{p.code === 'S3' ? 'S3 / MinIO' : p.code === 'EDGESOCKET' ? 'EdgeSocket' : p.name}</span>
        <span className="protocol-mode">{direction === 'SINK'
          ? sinkCategoryLabels[categoryOf(p)] || modesOf(p)[0]
          : categoryOf(p) === 'EDGE' ? '边缘实时' : modesOf(p).includes('文件同步') ? '文件' : modesOf(p).length > 1 ? '批流' : modesOf(p)[0]}</span>
      </button>)}
    </div>
  </section>;

  return <div className="protocol-overview">
    <div className="protocol-dashboard">
      <aside className="protocol-rail protocol-rail-left">
        <Panel title="数据源分类" meta={<a href="/data-source">数据源管理</a>}>
          <div className="protocol-category-cards protocol-panel-pad">
            {categories.map(({ key, label }) => <button type="button" key={key} data-category={key} style={categoryStyle(key)} aria-pressed={category === key}
              onClick={() => setCategory(category === key ? undefined : key)}>
              <span><i aria-hidden="true" />{label}</span><span>源 {counts(source, key)} / 写 {counts(sink, key)}</span>
            </button>)}
          </div>
        </Panel>
        <Panel title="HOCON 四类配置">
          <ul className="protocol-distribution protocol-panel-pad">
            {([['Source（来源）', 'source', source.length], ['Sink（去向）', 'sink', sink.length],
              ['Transform（转换）', 'transform', transforms.length], ['Env（运行环境）', 'env', Number(!!env)]] as const).map(([name, tone, count]) =>
              <li key={name} data-tone={tone}><span>{name}</span><strong>{count}</strong>
                <progress aria-label={name} max={Math.max(source.length, sink.length, transforms.length, 1)} value={count} /></li>)}
          </ul>
        </Panel>
      </aside>
      <div className="protocol-stage">
        <div className="protocol-metrics" aria-label="协议指标">
          {([['Source 接入', 'source', source.length], ['Sink 写出', 'sink', sink.length], ['Transform 转换', 'transform', transforms.length],
            ['Engine 基线', 'env', protocols[0]?.defaultVersion || '3.0.0']] as const).map(([name, tone, value]) =>
            <section key={name} data-tone={tone} className="protocol-panel"><Corners /><span>{name}</span><strong>{value}</strong></section>)}
        </div>
        <Panel title="多协议接入与转换拓扑" className="protocol-topology">
          <div className="protocol-filters" role="group" aria-label="按数据源分类筛选">
            <button type="button" aria-pressed={!category} onClick={() => setCategory(undefined)}>全部 ({source.length})</button>
            {categories.map(({ key, label }) => <button key={key} type="button" aria-pressed={category === key}
              onClick={() => setCategory(category === key ? undefined : key)}>{label} ({counts(source, key)})</button>)}
          </div>
          <div className="protocol-grid-bg protocol-panel-pad">
            {env && <button type="button" className="protocol-env" onClick={() => open(env)}>
              <strong>{env.name}</strong><code>job.mode · parallelism · checkpoint.interval</code><span>查看手册 →</span>
            </button>}
            <div className="protocol-topology-grid">
              <Flow left={!category || counts(source, category) > 0} right={!category || counts(sink, category) > 0} />
              {side('SOURCE', source)}
              <div className="protocol-core">
                <div className="protocol-engine">
                  <span aria-hidden="true">ST</span><strong>SeaTunnel</strong><b>Engine {protocols[0]?.defaultVersion || '3.0.0'}</b>
                  <span>统一转换内核</span>
                </div>
                <div className="protocol-transforms" data-tone="transform">
                  <strong>Transform（{transforms.length}）</strong>
                  {transforms.map((c) => <button key={c.code} type="button" onClick={() => open(c)}>{c.name}</button>)}
                </div>
              </div>
              {side('SINK', sink)}
            </div>
            {selected && <div className="protocol-focus">
              <div><span className="protocol-focus-type">{typeLabels[selectedSide]}</span><strong>{selected.name}</strong>
                <GovernanceCellText>{`分类：${categories.find(({ key }) => key === categoryOf(selected))?.label} · 兼容版本：${compatibleVersion(selected)} · 支持模式：${modesOf(selected).join(' / ')}`}</GovernanceCellText>
              </div>
              <Button type="primary" onClick={() => onDocs(selected.code, selectedSide)}>打开配置手册</Button>
            </div>}
          </div>
        </Panel>
      </div>
      <aside className="protocol-rail protocol-rail-right">
        <Panel title="版本兼容基线" meta={<span className="protocol-v2" title="向下兼容 V2 Connector">兼容 V2</span>}>
          <dl className="protocol-baselines protocol-panel-pad">
            {baselines.map(({ name, keys, tone }) => {
              const versions = baseline(keys, tone) || '—';
              return <div key={name} data-tone={tone}><dt>{name}</dt><dd title={versions} tabIndex={0}>{versions}</dd></div>;
            })}
          </dl>
        </Panel>
        <Panel title="转换与环境速查">
          <div className="protocol-quick-links protocol-panel-pad">{components.map((c) =>
            <button type="button" key={c.code} data-tone={c.direction === 'ENV' ? 'env' : 'transform'} onClick={() => open(c)}>
              <span><strong>{c.name}</strong><small>{c.code === 'FIELDMAPPER' ? '字段映射、重命名、裁剪'
                : c.code === 'SQL' ? '过滤条件与字段计算' : '批流模式、并行度、检查点'}</small></span>
              <span aria-hidden="true"><span className="protocol-quick-full">手册 →</span><span className="protocol-quick-arrow">›</span></span>
            </button>)}</div>
        </Panel>
        <Panel title="场景覆盖"><Coverage rows={protocols} /></Panel>
      </aside>
    </div>
  </div>;
}
