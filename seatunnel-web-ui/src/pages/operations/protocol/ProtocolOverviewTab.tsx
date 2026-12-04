import type { Protocol } from '@/services/protocol';
import { Button, Input, Select, Space, Tag, Tooltip } from 'antd';
import { useState } from 'react';
import { GovernanceCellText, GovernanceTable } from '../governance/shared';

const categories: Record<string, string> = { RELATIONAL: '关系型 JDBC', CDC: 'CDC', MESSAGE_QUEUE: '消息队列', EDGE: '边缘接入', API: 'HTTP/API', OLAP: '数仓/搜索', FILE_TRANSFER: '文件与对象存储' };
export default function ProtocolOverviewTab({ protocols, onDocs }: { protocols: Protocol[]; onDocs: (code: string) => void }) {
  const [active, setActive] = useState<{ code: string; role: string }>();
  const [category, setCategory] = useState<string>(); const [keyword, setKeyword] = useState('');
  const [direction, setDirection] = useState<string>(); const [page, setPage] = useState(1); const [size, setSize] = useState(10);
  const selected = protocols.find((p) => p.code === active?.code);
  const matches = protocols.filter((p) => (!category || category === p.category) && `${p.name} ${p.code}`.toLowerCase().includes(keyword.toLowerCase())
    && (!direction || (direction === 'BOTH' ? p.supportSource && p.supportSink : direction === 'SOURCE' ? p.supportSource && !p.supportSink : !p.supportSource && p.supportSink)));
  const side = (role: 'SOURCE' | 'SINK') => {
    const items = protocols.filter((p) => role === 'SOURCE' ? p.supportSource : p.supportSink);
    const label = role === 'SOURCE' ? 'Source 接入协议' : 'Sink 写出协议';
    return <div className="protocol-topology-side">
      <div className="protocol-side-heading"><strong>{label}（{items.length}）</strong>
        {items.length > 10 && <span>向下滚动查看更多 ↓</span>}</div>
      <div className="protocol-cards" role="group" aria-label={label}>{items.map((p) => <Button key={p.code}
        className={active?.code === p.code || (selected && active?.role !== role) ? 'protocol-connected' : ''}
        aria-pressed={active?.code === p.code && active.role === role}
        onMouseEnter={() => setActive({ code: p.code, role })} onFocus={() => setActive({ code: p.code, role })} onClick={() => setActive({ code: p.code, role })}>
        {p.name}<span>{p.code === 'EDGESOCKET' ? '数据源 —' : `数据源 ${p.dataSourceCount}`} · 任务 {p.taskCount}</span>
      </Button>)}</div>
    </div>;
  };
  return <div className="protocol-overview">
    <section className="protocol-topology" aria-label="多协议接入与转换交互图">
      {side('SOURCE')}<span className="protocol-arrow" aria-hidden="true">→</span>
      <div className="protocol-engine"><strong>SeaTunnel Engine 3.0.0</strong>
        <span>统一转换内核 · 批流一体</span><span>向下兼容 V2 Connector 规范</span>
        {selected ? <Space direction="vertical"><strong>{selected.name}</strong>
          <span>{((selected.parameters?.supportedModes || []) as string[]).join(' / ')}</span>
          <Button onClick={() => onDocs(selected.code)}>查看 HOCON 配置手册</Button>
          <Button href={selected.code === 'EDGESOCKET' ? '/sync/cloud-edge' : '/sync/online-ingestion'}>
            {selected.code === 'EDGESOCKET' ? '去创建云边协同任务' : '去创建引接任务'}</Button></Space>
          : <span className="protocol-engine-hint">点击两侧协议卡片，查看详情与 HOCON 手册</span>}
      </div><span className="protocol-arrow" aria-hidden="true">→</span>{side('SINK')}
    </section>
    <GovernanceTable<Protocol> minTableWidth={1060} rows={matches.slice((page - 1) * size, page * size)} total={matches.length} page={page} pageSize={size}
      onPage={(p, s) => { setPage(p); setSize(s); }} toolbar={<Space wrap>
        <Input.Search aria-label="搜索协议" placeholder="协议名称或关键字" value={keyword} onChange={(e) => { setKeyword(e.target.value); setPage(1); }} />
        <Select allowClear aria-label="协议分类" placeholder="全部分类" value={category} style={{ width: 180 }} options={Object.entries(categories).map(([value, label]) => ({ value, label }))} onChange={(v) => { setCategory(v); setPage(1); }} />
        <Select allowClear aria-label="协议方向" placeholder="全部方向" value={direction} style={{ width: 160 }} onChange={(v) => { setDirection(v); setPage(1); }}
          options={[{ value: 'SOURCE', label: '仅 Source' }, { value: 'SINK', label: '仅 Sink' }, { value: 'BOTH', label: '双向' }]} /></Space>}
      columns={[
        { title: '协议名称', dataIndex: 'name', render: (name) => <GovernanceCellText>{name}</GovernanceCellText> },
        { title: '数据源类型', width: 106, render: (_, p) => <GovernanceCellText>{p.dataSourceTypes.join(' / ') || '—'}</GovernanceCellText> },
        { title: '连接器', dataIndex: 'connectorName', width: 92, render: (value) => <GovernanceCellText>{value || '—'}</GovernanceCellText> },
        { title: '传输方式', dataIndex: 'transportType', width: 72 },
        { title: '方向', width: 112, render: (_, p) => <>{p.supportSource && <Tag>Source</Tag>}{p.supportSink && <Tag>Sink</Tag>}</> },
        { title: '兼容版本', width: 106, render: (_, p) => <GovernanceCellText>{String(p.parameters?.compatibleVersions || '3.0.0')}</GovernanceCellText> },
        { title: '任务模式', width: 90, render: (_, p) => <GovernanceCellText>{((p.parameters?.supportedModes || []) as string[]).join(' / ')}</GovernanceCellText> },
        { title: '现网数据源', width: 88, align: 'center', render: (_, p) => p.code === 'EDGESOCKET' ? <Tooltip title="边缘端通过云边协同接入，无需建数据源"><span tabIndex={0}>—</span></Tooltip> : p.dataSourceCount },
        { title: '现网任务', dataIndex: 'taskCount', width: 76, align: 'center' },
        { title: '操作', width: 170, fixed: 'right', render: (_, p) => <Button type="link" onClick={() => onDocs(p.code)}>查看 Source/Sink 配置</Button> },
      ]} />
  </div>;
}
