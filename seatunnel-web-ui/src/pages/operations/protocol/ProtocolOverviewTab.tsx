import type { Protocol, ProtocolCatalog, ProtocolComponent } from '@/services/protocol';
import { Button, Empty, Spin } from 'antd';
import { useState, type ReactNode } from 'react';
import { GovernanceCellText } from '../governance/shared';
import { categories, categoryOf, compatibleVersion, modesOf, typeLabels, type OpenManual } from './catalog';

type Side = 'SOURCE' | 'SINK';
const baselineCodes: Record<string, string[]> = {
  RELATIONAL: ['DAMENG', 'KINGBASE', 'MYSQL', 'POSTGRE_SQL'],
  OLAP: ['DORIS', 'ELASTICSEARCH'],
  MESSAGE_QUEUE: ['KAFKA'],
  FILE_TRANSFER: ['FTP', 'SFTP', 'S3'],
  API: ['HTTP'],
  EDGE: ['EDGESOCKET'],
};
const baselineNames: Record<string, string> = { KINGBASE: '金仓', POSTGRE_SQL: 'PG', ELASTICSEARCH: 'ES', DORIS: 'Doris' };

function Panel({ title, children, className = '' }: { title: string; children: ReactNode; className?: string }) {
  return <section className={`protocol-panel ${className}`} aria-label={title}>
    <i className="protocol-corner-bl" aria-hidden="true" /><i className="protocol-corner-br" aria-hidden="true" />
    <h2><span aria-hidden="true">&gt;&gt;&gt;</span>{title}</h2>{children}
  </section>;
}

function Flow({ left, right }: { left: boolean; right: boolean }) {
  return <svg className="protocol-flow" viewBox="0 0 1000 360" preserveAspectRatio="none" aria-hidden="true">
    {[35, 105, 180, 255, 325].map((y) =>
      <path key={y} data-lit={left} d={`M 380 ${y} C 415 ${y}, 418 152, 464 152`} />)}
    {[45, 133, 220, 308].map((y) =>
      <path key={y} data-lit={right} d={`M 536 152 C 581 152, 583 ${y}, 620 ${y}`} />)}
  </svg>;
}

function Coverage({ rows }: { rows: Protocol[] }) {
  const groups = [
    { label: '批量', count: rows.filter((p) => modesOf(p).includes('批量')).length, color: '#00c4e5' },
    { label: '实时', count: rows.filter((p) => modesOf(p).includes('实时')).length, color: '#38bdf8' },
    { label: '文件', count: rows.filter((p) => categoryOf(p) === 'FILE_TRANSFER').length, color: '#fbbf24' },
    { label: '边缘', count: rows.filter((p) => categoryOf(p) === 'EDGE').length, color: '#c084fc' },
  ];
  const total = groups.reduce((sum, item) => sum + item.count, 0);
  let offset = 0;
  return <div className="protocol-coverage protocol-panel-pad">
    <svg viewBox="0 0 80 80" aria-hidden="true">
      <circle cx="40" cy="40" r="31" fill="none" stroke="var(--st-color-line)" strokeWidth="9" />
      {groups.map(({ label, count, color }) => {
        const percent = count / (total || 1) * 100;
        const segment = <circle key={label} cx="40" cy="40" r="31" pathLength="100" fill="none" stroke={color} strokeWidth="9"
          transform="rotate(-90 40 40)" strokeDasharray={`${Math.max(0, percent - 1)} 100`} strokeDashoffset={-offset} />;
        offset += percent;
        return segment;
      })}
      <text x="40" y="45" textAnchor="middle" fill="currentColor">{rows.length}</text>
    </svg>
    <ul>{groups.map(({ label, count, color }) => <li key={label}><i style={{ backgroundColor: color }} />{label}<strong>{count}</strong></li>)}</ul>
    <span>同一协议可覆盖多个场景</span>
  </div>;
}

export default function ProtocolOverviewTab({ catalog, loading, failed, onDocs }: {
  catalog?: ProtocolCatalog; loading: boolean; failed: boolean; onDocs: OpenManual;
}) {
  const [category, setCategory] = useState<string>();
  const [active, setActive] = useState<{ code: string; direction: Side }>();
  if (!catalog) return <section className="governance-panel">{loading ? <Spin /> : !failed && <Empty description="暂无内置协议" />}</section>;

  const { protocols, components = [] } = catalog;
  const source = protocols.filter((p) => p.supportSource);
  const sink = protocols.filter((p) => p.supportSink);
  const transforms = components.filter((c) => c.direction === 'TRANSFORM');
  const env = components.find((c) => c.direction === 'ENV');
  const focus = active && protocols.find((p) => p.code === active.code && (!category || categoryOf(p) === category));
  const selected = focus || source.find((p) => !category || categoryOf(p) === category) || sink.find((p) => categoryOf(p) === category);
  const selectedSide = focus && active ? active.direction : selected?.supportSource ? 'SOURCE' : 'SINK';
  const counts = (rows: Protocol[], key: string) => rows.filter((p) => categoryOf(p) === key).length;
  const baseline = (key: string) => baselineCodes[key].flatMap((code) => {
    const p = protocols.find((item) => item.code === code);
    if (!p) return [];
    const name = baselineNames[code] || (code === 'MYSQL' ? 'MySQL' : '');
    return [(name ? name + ' ' : '') + compatibleVersion(p).replace(/（.*）/, '')];
  }).join(' · ');
  const open = (c: ProtocolComponent) => onDocs(c.code, c.direction);
  const side = (direction: Side, items: Protocol[]) => <section className="protocol-topology-side" data-side={direction}>
    <h3>{direction === 'SOURCE' ? 'Source 接入协议' : 'Sink 写出协议'}（{items.length}）</h3>
    <div className="protocol-nodes">
      {items.map((p) => <button type="button" key={p.code} className="protocol-node" data-category={categoryOf(p)}
        data-dimmed={!!category && categoryOf(p) !== category} aria-pressed={selected?.code === p.code && selectedSide === direction}
        title={p.name} onClick={() => setActive({ code: p.code, direction })}>
        <i aria-hidden="true" /><span className="protocol-node-name">{p.name}</span>
        <span className="protocol-mode">{modesOf(p).includes('文件同步') ? '文件' : modesOf(p).length > 1 ? '批 / 流' : modesOf(p)[0]}</span>
      </button>)}
    </div>
  </section>;

  return <div className="protocol-overview">
    <div className="protocol-dashboard">
      <aside className="protocol-rail">
        <Panel title="数据源分类">
          <div className="protocol-category-cards protocol-panel-pad">
            {categories.map(({ key, label }) => <button type="button" key={key} data-category={key} aria-pressed={category === key}
              onClick={() => setCategory(category === key ? undefined : key)}>
              <span><i aria-hidden="true" />{label}</span><span>源 {counts(source, key)} / 写 {counts(sink, key)}</span>
            </button>)}
          </div>
        </Panel>
        <Panel title="HOCON 配置构成">
          <ul className="protocol-distribution protocol-panel-pad">
            {([['Source', source.length], ['Sink', sink.length], ['Transform', transforms.length], ['Env', Number(!!env)]] as const).map(([name, count]) =>
              <li key={name}><span>{name}</span><progress aria-label={name} max={source.length + sink.length + components.length || 1} value={count} /><strong>{count}</strong></li>)}
          </ul>
        </Panel>
      </aside>
      <div className="protocol-stage">
        <div className="protocol-metrics" aria-label="协议指标">
          {([['Source 接入', source.length], ['Sink 写出', sink.length], ['Transform 转换', transforms.length],
            ['Engine 基线', protocols[0]?.defaultVersion || '3.0.0']] as const).map(([name, value]) =>
            <section key={name}><span>{name}</span><strong>{value}</strong></section>)}
        </div>
        <Panel title="多协议接入与转换拓扑" className="protocol-topology">
          <div className="protocol-filters" role="group" aria-label="按数据源分类筛选">
            <button type="button" aria-pressed={!category} onClick={() => setCategory(undefined)}>全部 ({source.length})</button>
            {categories.map(({ key, label }) => <button key={key} type="button" aria-pressed={category === key}
              onClick={() => setCategory(category === key ? undefined : key)}>{label} ({counts(source, key)})</button>)}
          </div>
          <div className="protocol-grid-bg protocol-panel-pad">
            {env && <button type="button" className="protocol-env" onClick={() => open(env)}>
              <strong>{env.name}</strong><code>job.mode · parallelism · checkpoint.interval</code><span>查看手册</span>
            </button>}
            <div className="protocol-topology-grid">
              <Flow left={!category || counts(source, category) > 0} right={!category || counts(sink, category) > 0} />
              {side('SOURCE', source)}
              <div className="protocol-core">
                <div className="protocol-engine">
                  <span aria-hidden="true">ST</span><strong>SeaTunnel</strong><b>Engine {protocols[0]?.defaultVersion || '3.0.0'}</b>
                  <span>统一转换内核</span>
                </div>
                <div className="protocol-transforms">
                  <strong>Transform（{transforms.length}）</strong>
                  {transforms.map((c) => <button key={c.code} type="button" onClick={() => open(c)}>{c.name}</button>)}
                </div>
              </div>
              {side('SINK', sink)}
            </div>
            {selected && <div className="protocol-focus">
              <div><strong>{typeLabels[selectedSide]} · {selected.name}</strong>
                <span>{categories.find(({ key }) => key === categoryOf(selected))?.label} · {modesOf(selected).join(' / ')}</span>
                <GovernanceCellText>{`兼容：${compatibleVersion(selected)}`}</GovernanceCellText>
              </div>
              <Button type="primary" onClick={() => onDocs(selected.code, selectedSide)}>打开配置手册</Button>
            </div>}
          </div>
        </Panel>
      </div>
      <aside className="protocol-rail">
        <Panel title="版本兼容基线">
          <dl className="protocol-baselines protocol-panel-pad">
            {categories.map(({ key, label }) => <div key={key}><dt>{label}</dt><dd>{baseline(key) || '—'}</dd></div>)}
            <div><dt>SeaTunnel Engine {protocols[0]?.defaultVersion || '3.0.0'}</dt><dd>向下兼容 V2 Connector</dd></div>
          </dl>
        </Panel>
        <Panel title="转换与环境速查">
          <div className="protocol-quick-links protocol-panel-pad">{components.map((c) =>
            <button type="button" key={c.code} onClick={() => open(c)}>{c.name}<span aria-hidden="true">›</span></button>)}</div>
        </Panel>
        <Panel title="场景覆盖"><Coverage rows={protocols} /></Panel>
      </aside>
    </div>
  </div>;
}
