import { deleteData, getData, postData, rulesBase, type Protocol, type Reference, type Rule } from '@/services/protocol';
import { Button, Input, Select, Space } from 'antd';
import { useState } from 'react';
import { ConfirmDelete, GovernanceStatus, GovernanceTable, ReferenceDrawer, usePaged, usePanelAction } from '../governance/shared';

export default function ProtocolRuleTab({ protocols, isAdmin, onEdit, onCreate }: {
  protocols: Protocol[]; isAdmin: boolean; onEdit: (rule: Rule) => void; onCreate: () => void;
}) {
  const list = usePaged<Rule>(rulesBase);
  const [keyword, setKeyword] = useState('');
  const [status, setStatus] = useState<string>();
  const [linked, setLinked] = useState<Rule>();
  const [deleting, setDeleting] = useState<{ rule: Rule; references: Reference[] }>();
  const action = usePanelAction(list.reload);
  const name = (id: Rule['sourceProtocolId']) => protocols.find((row) => row.id === id)?.name || id || '—';
  return <>
    <GovernanceTable<Rule> rows={list.data?.records} total={list.data?.total} page={list.page} pageSize={list.size}
      onPage={list.change} loading={list.loading} error={list.error || action.error} onRetry={list.reload}
      toolbar={<Space wrap>
        <Input.Search aria-label="搜索规则" value={keyword} placeholder="规则名称或编码" onChange={(event) => setKeyword(event.target.value)}
          onSearch={(value) => list.search({ keyword: value, status })} />
        <Select allowClear aria-label="规则状态" placeholder="全部状态" style={{ width: 136 }} value={status}
          options={[{ value: 'DRAFT', label: '草稿' }, { value: 'PUBLISHED', label: '已发布' }, { value: 'DISABLED', label: '已停用' }]}
          onChange={(value) => { setStatus(value); list.search({ keyword, status: value }); }} />
        <Button type="primary" onClick={onCreate}>新建规则</Button>
      </Space>}
      columns={[
        { title: '规则名称', dataIndex: 'name' },
        { title: '协议链', render: (_, row) => name(row.sourceProtocolId) + ' ' + row.sourceVersion
          + ' → ' + name(row.targetProtocolId) + ' ' + row.targetVersion },
        { title: '字段映射数', render: (_, row) => row.fieldMappings.length },
        { title: '关联任务', render: (_, row) => isAdmin ? <Button type="link" onClick={() => setLinked(row)}>{row.referencedJobCount}</Button> : row.referencedJobCount },
        { title: '状态', dataIndex: 'status', render: (value) => <GovernanceStatus status={value} /> },
        { title: '更新时间', dataIndex: 'updateTime', render: (value) => value || '—' },
        { title: '操作', render: (_, row) => <Space size={0}>
          {row.status === 'DRAFT' && <Button type="link" onClick={() => onEdit(row)}>编辑</Button>}
          <Button type="link" disabled={action.busy} onClick={() => action.run(async () => {
            const copy = await postData<Rule>(rulesBase + '/' + row.id + '/copy');
            if (copy) onEdit(copy);
          })}>复制为新版本</Button>
          {isAdmin && row.status !== 'PUBLISHED' && <Button type="link" disabled={action.busy} onClick={() => action.run(() =>
            postData(rulesBase + '/' + row.id + '/publish'))}>发布</Button>}
          {isAdmin && row.status === 'PUBLISHED' && <Button type="link" disabled={action.busy} onClick={() => action.run(() =>
            postData(rulesBase + '/' + row.id + '/disable'))}>停用</Button>}
          {isAdmin && <Button type="link" danger onClick={() => action.run(async () =>
            setDeleting({ rule: row, references: await getData<Reference[]>(rulesBase + '/' + row.id + '/references') || [] }))}>删除</Button>}
        </Space> },
      ]} />
    {linked && <ReferenceDrawer path={rulesBase + '/' + linked.id + '/references'} onClose={() => setLinked(undefined)} />}
    {deleting && <ConfirmDelete title={'删除规则：' + deleting.rule.name} references={deleting.references}
      onClose={() => setDeleting(undefined)} onConfirm={async () => { await deleteData(rulesBase + '/' + deleting.rule.id); list.reload(); }} />}
  </>;
}
