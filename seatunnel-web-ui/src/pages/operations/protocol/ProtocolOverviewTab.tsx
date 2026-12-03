import { type Protocol } from '@/services/protocol';
import { Button, Input, Select, Space, Tag, Tooltip } from 'antd';
import { useState } from 'react';
import { GovernanceTable } from '../governance/shared';

const categories: Record<string, string> = { RELATIONAL: '关系型 JDBC', CDC: 'CDC', MESSAGE_QUEUE: '消息队列', EDGE: '边缘接入', API: 'HTTP/API', OLAP: '数仓/搜索', FILE_TRANSFER: '文件与对象存储' };
export default function ProtocolOverviewTab({ protocols, onDocs }: { protocols: Protocol[]; onDocs: (code: string) => void }) {
  const [active, setActive] = useState<{ code: string; role: string }>();
  const [category, setCategory] = useState<string>(); const [keyword, setKeyword] = useState('');
  const [direction, setDirection] = useState<string>(); const [page, setPage] = useState(1); const [size, setSize] = useState(10);
  const selected = protocols.find((p) => p.code === active?.code);
  const matches = protocols.filter((p) => (!category || category === p.category) && `${p.name} ${p.code}`.toLowerCase().includes(keyword.toLowerCase())
    && (!direction || (direction === 'BOTH' ? p.supportSource && p.supportSink : direction === 'SOURCE' ? p.supportSource && !p.supportSink : !p.supportSource && p.supportSink)));
  const side = (role: 'SOURCE' | 'SINK') => <div className="protocol-topology-side"><strong>{role === 'SOURCE' ? 'Source 接入协议' : 'Sink 写出协议'}</strong>
    <div className="protocol-cards">{protocols.filter((p) => role === 'SOURCE' ? p.supportSource : p.supportSink).map((p) => <Button key={p.code}
      className={active?.code === p.code || (selected && active?.role !== role) ? 'protocol-connected' : ''}
      onMouseEnter={() => setActive({ code: p.code, role })} onFocus={() => setActive({ code: p.code, role })} onClick={() => setActive({ code: p.code, role })}>
      {p.name}<span>{p.code === 'EDGESOCKET' ? '数据源 —' : `数据源 ${p.dataSourceCount}`} · 任务 {p.taskCount}</span>
    </Button>)}</div></div>;
  return <div className="protocol-overview">
    <section className="protocol-topology" aria-label="多协议接入与转换交互图">
      {side('SOURCE')}<div className="protocol-engine"><span className="protocol-arrow">→</span><strong>SeaTunnel Engine 3.0.0</strong>
        <span>统一转换内核 · 批流一体</span><span>向下兼容 V2 Connector 规范</span><span className="protocol-arrow">→</span>
        {selected && <Space direction="vertical"><strong>{selected.name}</strong>
          <span>{((selected.parameters?.supportedModes || []) as string[]).join(' / ')}</span>
          <Button onClick={() => onDocs(selected.code)}>查看 HOCON 配置手册</Button>
          <Button href={selected.code === 'EDGESOCKET' ? '/sync/cloud-edge' : '/sync/online-ingestion'}>去创建引接任务</Button></Space>}
      </div>{side('SINK')}
    </section>
    <GovernanceTable<Protocol> rows={matches.slice((page - 1) * size, page * size)} total={matches.length} page={page} pageSize={size}
      onPage={(p, s) => { setPage(p); setSize(s); }} toolbar={<Space wrap>
        <Input.Search aria-label="搜索协议" placeholder="协议名称或关键字" value={keyword} onChange={(e) => { setKeyword(e.target.value); setPage(1); }} />
        <Select allowClear aria-label="协议分类" placeholder="全部分类" value={category} style={{ width: 180 }} options={Object.entries(categories).map(([value, label]) => ({ value, label }))} onChange={(v) => { setCategory(v); setPage(1); }} />
        <Select allowClear aria-label="协议方向" placeholder="全部方向" value={direction} style={{ width: 160 }} onChange={(v) => { setDirection(v); setPage(1); }}
          options={[{ value: 'SOURCE', label: '仅 Source' }, { value: 'SINK', label: '仅 Sink' }, { value: 'BOTH', label: '双向' }]} /></Space>}
      columns={[
        { title: '协议名称', dataIndex: 'name' }, { title: '数据源类型', render: (_, p) => p.dataSourceTypes.join(' / ') },
        { title: '连接器', dataIndex: 'connectorName' }, { title: '传输方式', dataIndex: 'transportType' },
        { title: '方向', render: (_, p) => <>{p.supportSource && <Tag>Source</Tag>}{p.supportSink && <Tag>Sink</Tag>}</> },
        { title: '兼容版本', render: (_, p) => String(p.parameters?.compatibleVersions || '3.0.0') },
        { title: '任务模式', render: (_, p) => ((p.parameters?.supportedModes || []) as string[]).join(' / ') },
        { title: '现网数据源', render: (_, p) => p.code === 'EDGESOCKET' ? <Tooltip title="边缘端通过云边协同接入，无需建数据源"><span tabIndex={0}>—</span></Tooltip> : p.dataSourceCount },
        { title: '现网任务', dataIndex: 'taskCount' },
        { title: '操作', render: (_, p) => <Button type="link" onClick={() => onDocs(p.code)}>查看 Source/Sink 配置</Button> },
      ]} />
  </div>;
}
