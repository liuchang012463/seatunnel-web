import type { Protocol } from '@/services/protocol';
import { Button, Input, Select, Space, Tag } from 'antd';
import { useState } from 'react';
import { GovernanceCellText, GovernanceTable } from '../governance/shared';
import { categories, type OpenManual } from './catalog';

export default function ProtocolListTab({ protocols, loading, onDocs }: {
  protocols: Protocol[]; loading: boolean; onDocs: OpenManual;
}) {
  const [category, setCategory] = useState<string>();
  const [keyword, setKeyword] = useState('');
  const [direction, setDirection] = useState<string>();
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);
  const query = keyword.trim().toLowerCase();
  const matches = protocols.filter((p) => (!category || category === p.category)
    && `${p.name} ${p.code} ${p.connectorName || ''} ${p.dataSourceTypes.join(' ')}`.toLowerCase().includes(query)
    && (!direction || (direction === 'BOTH' ? p.supportSource && p.supportSink : direction === 'SOURCE' ? p.supportSource && !p.supportSink : !p.supportSource && p.supportSink)));
  return <GovernanceTable<Protocol> minTableWidth={1100} loading={loading} rows={matches.slice((page - 1) * size, page * size)} total={matches.length} page={page} pageSize={size}
    onPage={(p, s) => { setPage(s === size ? p : 1); setSize(s); }} toolbar={<Space wrap>
      <Input.Search aria-label="搜索协议" placeholder="协议名称或关键字" value={keyword} onChange={(e) => { setKeyword(e.target.value); setPage(1); }} />
      <Select allowClear aria-label="协议分类" placeholder="全部分类" value={category} style={{ width: 180 }} options={Object.entries(categories).map(([value, label]) => ({ value, label }))} onChange={(v) => { setCategory(v); setPage(1); }} />
      <Select allowClear aria-label="协议方向" placeholder="全部方向" value={direction} style={{ width: 160 }} onChange={(v) => { setDirection(v); setPage(1); }}
        options={[{ value: 'SOURCE', label: '仅 Source' }, { value: 'SINK', label: '仅 Sink' }, { value: 'BOTH', label: '双向' }]} /></Space>}
    columns={[
      { title: '协议名称', dataIndex: 'name', width: '24%', render: (name) => <GovernanceCellText>{name}</GovernanceCellText> },
      { title: '数据源类型', width: '20%', render: (_, p) => <GovernanceCellText>{p.dataSourceTypes.join(' / ') || '—'}</GovernanceCellText> },
      { title: '连接器', dataIndex: 'connectorName', width: '14%', render: (value) => <GovernanceCellText>{value || '—'}</GovernanceCellText> },
      { title: '传输方式', dataIndex: 'transportType', width: '11%', render: (value) => <GovernanceCellText>{value}</GovernanceCellText> },
      { title: '方向', width: 116, render: (_, p) => <>{p.supportSource && <Tag>Source</Tag>}{p.supportSink && <Tag>Sink</Tag>}</> },
      { title: '兼容版本', width: '18%', render: (_, p) => <GovernanceCellText>{String(p.parameters?.compatibleVersions || p.defaultVersion || '—')}</GovernanceCellText> },
      { title: '任务模式', width: '13%', render: (_, p) => <GovernanceCellText>{((p.parameters?.supportedModes || []) as string[]).join(' / ') || '—'}</GovernanceCellText> },
      { title: '现网数据源', dataIndex: 'dataSourceCount', width: 92, align: 'center' },
      { title: '现网任务', dataIndex: 'taskCount', width: 84, align: 'center' },
      { title: '操作', width: 116, fixed: 'right', render: (_, p) => <Button type="link" onClick={() => onDocs(p.code, p.supportSource ? 'SOURCE' : 'SINK')}>查看配置手册</Button> },
    ]} />;
}
