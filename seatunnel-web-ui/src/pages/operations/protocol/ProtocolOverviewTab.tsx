import type { Protocol, ProtocolCatalog } from '@/services/protocol';
import { Button, Empty, Spin } from 'antd';
import { useState } from 'react';
import { categories, type Direction, type OpenManual } from './catalog';

function family(protocol: Protocol) {
  switch (protocol.category) {
    case 'CDC': return 'CDC';
    case 'MESSAGE_QUEUE': return 'MQ';
    case 'API': return 'API';
    case 'FILE_TRANSFER': return 'File';
    case 'EDGE': return 'EdgeSocket';
    default: return protocol.transportType.includes('JDBC') ? 'JDBC' : protocol.transportType === 'HTTP' ? 'API' : protocol.transportType;
  }
}

function Distribution({ title, groups }: { title: string; groups: [string, number][] }) {
  const total = groups.reduce((sum, [, count]) => sum + count, 0);
  return <section className="protocol-distribution" aria-label={title}>
    <strong>{title}</strong>
    <ul>{groups.map(([label, count]) => <li key={label}>
      <span>{label}</span><progress max={total || 1} value={count} aria-label={label} /><span>{count}</span>
    </li>)}</ul>
  </section>;
}

export default function ProtocolOverviewTab({ catalog, loading, failed, onDocs }: {
  catalog?: ProtocolCatalog; loading: boolean; failed: boolean; onDocs: OpenManual;
}) {
  const [active, setActive] = useState<{ code: string; direction: Direction }>();
  if (!catalog) return <section className="governance-panel">
    {loading ? <Spin /> : !failed && <Empty description="暂无内置协议" />}
  </section>;

  const { protocols, dataSourceCount, batch, streaming, edge } = catalog;
  const source = protocols.filter((p) => p.supportSource);
  const sink = protocols.filter((p) => p.supportSink);
  const selected = protocols.find((p) => p.code === active?.code);
  const transports = protocols.map(family);
  const families = [...new Set(transports)];
  const side = (direction: Direction, items: Protocol[]) => {
    const label = direction === 'SOURCE' ? 'Source 接入协议' : 'Sink 写出协议';
    return <div className="protocol-topology-side">
      <strong>{label}（{items.length}）</strong>
      <div className="protocol-groups" role="group" aria-label={label}>{Object.entries(categories).map(([category, name]) => {
        const group = items.filter((p) => p.category === category);
        return group.length > 0 && <section key={category} className="protocol-group" aria-label={name}>
          <span>{name}</span>
          <div className="protocol-nodes">{group.map((p) => {
            const selectedNode = active?.code === p.code && active?.direction === direction;
            const activate = () => setActive({ code: p.code, direction });
            return <Button key={p.code} aria-pressed={selectedNode} onMouseEnter={activate} onFocus={activate} onClick={activate}>
              <span>{p.name}</span>
            </Button>;
          })}</div>
        </section>;
      })}</div>
    </div>;
  };

  return <div className="protocol-overview">
    <div className="protocol-metrics" aria-label="协议指标">
      <section><span>内置协议</span><strong>{protocols.length}</strong><span>Source {source.length} / Sink {sink.length}</span></section>
      <section><span>覆盖传输类型</span><strong>{families.length}</strong>
        <span>{families.map((type) => type + ' ' + transports.filter((value) => value === type).length).join(' · ')}</span></section>
      <section><span>现网已登记数据源</span><strong>{dataSourceCount}</strong></section>
      <section><span>现网关联任务</span><strong>{batch + streaming + edge}</strong><span>按任务去重</span></section>
      <section><span>核心引擎基线</span><strong>SeaTunnel Engine 3.0.0</strong><span>批流一体 · 向下兼容 V2 Connector 规范</span></section>
    </div>
    <section className="protocol-topology" aria-label="多协议接入与转换交互图">
      {side('SOURCE', source)}<span className="protocol-flow" aria-hidden="true" data-active={active?.direction === 'SOURCE'} />
      <div className="protocol-engine">
        <strong>SeaTunnel Engine 3.0.0</strong>
        {selected && active ? <section className="protocol-node-detail" aria-label="当前协议详情">
          <strong>{selected.name} · {active.direction === 'SOURCE' ? 'Source' : 'Sink'}</strong>
          <span>兼容版本 {String(selected.parameters?.compatibleVersions || selected.defaultVersion || '—')}</span>
          <span>现网数据源 {selected.dataSourceCount} · 任务 {selected.taskCount}</span>
          <Button onClick={() => onDocs(selected.code, active.direction)}>查看配置手册</Button>
        </section> : <span>选择协议节点查看接入详情</span>}
      </div><span className="protocol-flow" aria-hidden="true" data-active={active?.direction === 'SINK'} />{side('SINK', sink)}
    </section>
    <div className="protocol-distributions">
      <Distribution title="协议分类覆盖" groups={Object.entries(categories).map(([key, name]) => [name, protocols.filter((p) => p.category === key).length])} />
      <Distribution title="现网任务模式" groups={[[ '批量', batch], ['实时', streaming], ['边缘', edge]]} />
    </div>
  </div>;
}
