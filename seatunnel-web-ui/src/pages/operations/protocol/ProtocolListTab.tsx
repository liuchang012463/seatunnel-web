import { LIST_PAGINATION } from '@/config/pagination';
import type { Protocol, ProtocolComponent } from '@/services/protocol';
import { Button, Input, Select, Space, Tag } from 'antd';
import { useState } from 'react';
import { GovernanceCellText, GovernanceTable } from '../governance/shared';
import { categories, categoryOf, compatibleVersion, modesOf, typeLabels, type Direction, type OpenManual } from './catalog';
import { dataSourceTypeLabel } from '@/constants/dataSourceTaxonomy';

type Row = { id: string; name: string; code: string; identifier: string; version: string; modes: string[]; category?: string; searchTypes?: string[] };

export default function ProtocolListTab({ protocols, components, loading, onDocs, direction, onDirection }: {
  protocols: Protocol[]; components: ProtocolComponent[]; loading: boolean; onDocs: OpenManual;
  direction: Direction; onDirection: (value: Direction) => void;
}) {
  const [category, setCategory] = useState<string>();
  const [keyword, setKeyword] = useState('');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState<number>(LIST_PAGINATION.single.pageSize);
  const query = keyword.trim().toLowerCase();
  const connector = direction === 'SOURCE' || direction === 'SINK';
  const rows: Row[] = connector ? protocols
    .filter((p) => direction === 'SOURCE' ? p.supportSource : p.supportSink)
    .map((p) => ({
      id: String(p.id), code: p.code, name: p.name, identifier: Array.from(new Set(p.dataSourceTypes.map(dataSourceTypeLabel))).join(' / '),
      searchTypes: p.dataSourceTypes,
      version: compatibleVersion(p), modes: modesOf(p), category: categoryOf(p),
    })) : components.filter((p) => p.direction === direction).map((p) => ({
      id: p.code, code: p.code, name: p.name, identifier: p.name.split(' ')[0], version: p.defaultVersion, modes: p.modes,
    }));
  const matches = rows.filter((row) => (!connector || !category || category === row.category)
    && [row.name, row.code, row.identifier, ...(row.searchTypes ?? [])].join(' ').toLowerCase().includes(query));
  const visiblePage = Math.min(page, Math.max(1, Math.ceil(matches.length / size)));
  return <GovernanceTable<Row> minTableWidth={760} loading={loading} rows={matches.slice((visiblePage - 1) * size, visiblePage * size)}
    total={matches.length} page={visiblePage} pageSize={size} onPage={(p, s) => { setPage(s === size ? p : 1); setSize(s); }}
    toolbar={<Space wrap>
      <Select<Direction> aria-label="配置类型" value={direction} style={{ width: 150 }}
        options={Object.entries(typeLabels).map(([value, label]) => ({ value: value as Direction, label }))}
        onChange={(value) => {
          if (value === 'TRANSFORM' || value === 'ENV') setCategory(undefined);
          onDirection(value); setPage(1);
        }} />
      {connector && <Select allowClear aria-label="数据源分类" placeholder="全部数据源分类" value={category} style={{ width: 180 }}
        options={categories.map(({ key, label }) => ({ value: key, label }))} onChange={(value) => { setCategory(value); setPage(1); }} />}
      <Input.Search aria-label="搜索协议" placeholder="协议名称或关键字" value={keyword} onChange={(e) => { setKeyword(e.target.value); setPage(1); }} />
    </Space>}
    columns={[
      { title: '协议名称', dataIndex: 'name', width: '22%', render: (value) => <GovernanceCellText>{value}</GovernanceCellText> },
      { title: '数据源/组件标识', dataIndex: 'identifier', width: '16%', render: (value) => <GovernanceCellText>{value || '—'}</GovernanceCellText> },
      { title: '类型', width: '10%', render: () => <Tag>{typeLabels[direction]}</Tag> },
      { title: '兼容版本', dataIndex: 'version', width: '24%', render: (value) => <GovernanceCellText>{value}</GovernanceCellText> },
      { title: '任务模式', width: '14%', render: (_, row) => <GovernanceCellText>{row.modes.join(' / ') || '—'}</GovernanceCellText> },
      { title: '操作', width: '14%', render: (_, row) => <Button type="link" onClick={() => onDocs(row.code, direction)}>查看配置手册</Button> },
    ]} />;
}
