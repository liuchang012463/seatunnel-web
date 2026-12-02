import StatusChip from '@/components/StatusChip';
import { deleteData, getData, postData, putData, type Reference } from '@/services/protocol';
import { clientsBase, type AuthTestResult, type ClientCredential, type IssuedCredential, type TestSignature } from '@/services/security';
import { Alert, Button, DatePicker, Descriptions, Drawer, Form, Input, Modal, Popconfirm, Select, Space, Typography } from 'antd';
import dayjs from 'dayjs';
import { useState } from 'react';
import { ConfirmDelete, GovernanceStatus, GovernanceTable, ReferenceDrawer, usePaged, usePanelAction } from '../governance/shared';

const nodeTypes = [{ value: 'EDGE', label: '边缘采集节点' }, { value: 'SYSTEM', label: '业务源系统' },
  { value: 'TERMINAL', label: '采报终端' }];

export default function ClientAuthTab({ onChanged }: { onChanged: () => void }) {
  const list = usePaged<ClientCredential>(clientsBase);
  const [keyword, setKeyword] = useState('');
  const [status, setStatus] = useState<string>();
  const [nodeType, setNodeType] = useState<string>();
  const [edit, setEdit] = useState<ClientCredential | null>();
  const [test, setTest] = useState<ClientCredential>();
  const [issued, setIssued] = useState<IssuedCredential>();
  const [linked, setLinked] = useState<ClientCredential>();
  const [deleting, setDeleting] = useState<{ row: ClientCredential; refs: Reference[] }>();
  const changed = () => { list.reload(); onChanged(); };
  const action = usePanelAction(changed);
  return <>
    <GovernanceTable<ClientCredential> rows={list.data?.records} total={list.data?.total} page={list.page} pageSize={list.size}
      onPage={list.change} loading={list.loading} error={action.error || list.error} onRetry={list.reload}
      toolbar={<Space wrap>
        <Input.Search aria-label="搜索采集端" value={keyword} placeholder="采集端名称或 AppId"
          onChange={(event) => setKeyword(event.target.value)} onSearch={(value) => list.search({ keyword: value, status, nodeType })} />
        <Select allowClear aria-label="采集端类型筛选" placeholder="全部类型" value={nodeType} options={nodeTypes}
          onChange={(value) => { setNodeType(value); list.search({ keyword, status, nodeType: value }); }} />
        <Select allowClear aria-label="采集端状态筛选" placeholder="全部状态" value={status}
          options={[{ value: 'AUTHORIZED', label: '已授权' }, { value: 'REVOKED', label: '已吊销' }, { value: 'EXPIRED', label: '已过期' }]}
          onChange={(value) => { setStatus(value); list.search({ keyword, status: value, nodeType }); }} />
        <Button type="primary" onClick={() => setEdit(null)}>新增采集端</Button>
      </Space>}
      columns={[
        { title: '采集端名称', dataIndex: 'name' }, { title: 'AppId', dataIndex: 'appId' },
        { title: '节点类型', dataIndex: 'nodeType', render: (value) => nodeTypes.find((type) => type.value === value)?.label || value },
        { title: '鉴权方式', dataIndex: 'authType' },
        { title: 'IP 白名单', dataIndex: 'ipWhitelist', ellipsis: true, width: 176, render: (value) => value || '未限制' },
        { title: '有效期', dataIndex: 'expireTime', render: (value) => value || '长期' },
        { title: '关联任务', render: (_, row) => <Button type="link" onClick={() => setLinked(row)}>{row.referencedJobCount}</Button> },
        { title: '最近验签', dataIndex: 'lastVerifyTime', render: (value) => value || '—' },
        { title: '状态', dataIndex: 'status', render: (value) => <GovernanceStatus status={value} /> },
        { title: '操作', render: (_, row) => <Space size={0}>
          <Button type="link" onClick={() => setEdit(row)}>编辑</Button>
          <Button type="link" onClick={() => setTest(row)}>模拟鉴权</Button>
          <Popconfirm title="重置 AppSecret？" description="旧签名将无法通过模拟鉴权。" okText="确认重置" cancelText="取消"
            onConfirm={() => action.run(async () => setIssued(await postData<IssuedCredential>(clientsBase + '/' + row.id + '/reset')))}>
            <Button type="link" disabled={action.busy}>重置密钥</Button>
          </Popconfirm>
          <Popconfirm title={row.status === 'REVOKED' ? '恢复该采集端授权？' : '吊销该采集端凭证？'}
            okText={row.status === 'REVOKED' ? '恢复授权' : '确认吊销'} cancelText="取消" onConfirm={() => action.run(() =>
              putData(clientsBase + '/' + row.id + '/authorized?authorized=' + (row.status === 'REVOKED')))}>
            <Button type="link" disabled={action.busy}>{row.status === 'REVOKED' ? '恢复授权' : '吊销'}</Button>
          </Popconfirm>
          <Button type="link" danger onClick={() => action.run(async () => setDeleting({
            row, refs: await getData<Reference[]>(clientsBase + '/' + row.id + '/references') || [],
          }))}>删除</Button>
        </Space> },
      ]} />
    {edit !== undefined && <EditClient row={edit} onClose={() => setEdit(undefined)} onSaved={(newSecret) => {
      setEdit(undefined); if (newSecret) setIssued(newSecret); changed();
    }} />}
    {test && <AuthTestDrawer row={test} onTested={list.reload} onClose={() => setTest(undefined)} />}
    {issued && <Modal open title="采集端凭证已签发" onCancel={() => setIssued(undefined)} footer={
      <Button type="primary" onClick={() => setIssued(undefined)}>已保存并关闭</Button>
    }>
      <Alert showIcon type="warning" message="AppSecret 只展示这一次，请妥善保管。" />
      <Descriptions column={1} items={[
        { key: 'appId', label: 'AppId', children: <Typography.Text copyable>{issued.appId}</Typography.Text> },
        { key: 'secret', label: 'AppSecret', children: <Typography.Text copyable>{issued.appSecret}</Typography.Text> },
      ]} />
    </Modal>}
    {linked && <ReferenceDrawer path={clientsBase + '/' + linked.id + '/references'} onClose={() => setLinked(undefined)} />}
    {deleting && <ConfirmDelete title={'删除采集端：' + deleting.row.name} references={deleting.refs}
      onClose={() => setDeleting(undefined)} onConfirm={async () => { await deleteData(clientsBase + '/' + deleting.row.id); changed(); }} />}
  </>;
}

function EditClient({ row, onClose, onSaved }: {
  row: ClientCredential | null; onClose: () => void; onSaved: (issued?: IssuedCredential) => void;
}) {
  const [form] = Form.useForm();
  const action = usePanelAction(() => {});
  return <Modal open title={row ? '编辑采集端' : '新增采集端'} okText="保存" cancelText="取消"
    onCancel={onClose} confirmLoading={action.busy} onOk={() => form.submit()}>
    <Form form={form} layout="vertical" initialValues={row
      ? { ...row, expireTime: row.expireTime ? dayjs(row.expireTime) : undefined } : { nodeType: 'EDGE' }}
      onFinish={(values) => action.run(async () => {
        const body = { ...values, expireTime: values.expireTime?.format('YYYY-MM-DD HH:mm:ss') ?? null };
        if (row) { await putData(clientsBase + '/' + row.id, body); onSaved(); }
        else onSaved(await postData<IssuedCredential>(clientsBase, body));
      })}>
      {action.error && <Alert showIcon type="error" message={action.error} />}
      <Form.Item name="name" label="采集端名称" rules={[{ required: true, message: '请输入采集端名称' }]}>
        <Input maxLength={128} showCount /></Form.Item>
      <Form.Item name="nodeType" label="采集端类型"><Select options={nodeTypes} /></Form.Item>
      <Form.Item name="ipWhitelist" label="IP 白名单" extra="精确 IP 或 CIDR 网段，多个条目以逗号分隔；留空不限制。">
        <Input placeholder="例如 192.0.2.10,198.51.100.0/24" maxLength={2048} showCount /></Form.Item>
      <Form.Item name="expireTime" label="有效期"><DatePicker showTime format="YYYY-MM-DD HH:mm:ss" /></Form.Item>
      <Form.Item name="remark" label="备注"><Input.TextArea maxLength={512} showCount /></Form.Item>
    </Form>
  </Modal>;
}

function AuthTestDrawer({ row, onClose, onTested }: { row: ClientCredential; onClose: () => void; onTested: () => void }) {
  const [sourceIp, setSourceIp] = useState((row.ipWhitelist || '').split(',')[0]?.split('/')[0] || '192.0.2.10');
  const [payload, setPayload] = useState('{"unit_code":"U-01"}');
  const [signature, setSignature] = useState('');
  const [timestamp, setTimestamp] = useState<string>('');
  const [result, setResult] = useState<AuthTestResult>();
  const action = usePanelAction(() => {});
  const labels: Record<string, string> = { STATUS: '凭证状态', EXPIRY: '有效期', IP: 'IP 白名单', SIGNATURE: 'HMAC-SM3 签名' };
  const body = { sourceIp, payload, timestamp: timestamp ? Number(timestamp) : undefined, signature };
  return <Drawer open title={'模拟鉴权：' + row.name} width={650} onClose={onClose}>
    <div className="governance-stack">
      <Alert showIcon type="info" message="此处仅验证模拟请求，不会拦截引接任务或采集流量。" />
      <Input aria-label="模拟来源 IP" placeholder="模拟来源 IP" value={sourceIp} onChange={(event) => setSourceIp(event.target.value)} />
      <Input.TextArea aria-label="模拟鉴权报文" rows={4} value={payload} showCount maxLength={16384}
        onChange={(event) => setPayload(event.target.value)} />
      <Input aria-label="签名时间戳" placeholder="时间戳（毫秒）" value={timestamp} onChange={(event) => setTimestamp(event.target.value)} />
      <Input.TextArea aria-label="签名" placeholder="输入或生成 HMAC-SM3 签名" value={signature} onChange={(event) => setSignature(event.target.value)} />
      <Space wrap>
        <Button loading={action.busy} disabled={!sourceIp.trim() || !payload} onClick={() => action.run(async () => {
          const proof = await postData<TestSignature>(clientsBase + '/' + row.id + '/sign-test', { sourceIp, payload });
          if (proof) { setTimestamp(String(proof.timestamp)); setSignature(proof.signature); }
        })}>生成合法签名</Button>
        <Button type="primary" loading={action.busy} disabled={!sourceIp.trim() || !payload} onClick={() => action.run(async () => {
          setResult(await postData<AuthTestResult>(clientsBase + '/' + row.id + '/verify-test', body));
          onTested();
        })}>执行模拟鉴权</Button>
      </Space>
      {action.error && <Alert showIcon type="error" message={action.error} />}
      {result && <>
        <StatusChip tone={result.passed ? 'success' : 'error'} label={result.passed ? '模拟鉴权通过' : '模拟鉴权未通过'} />
        <Descriptions column={1} items={result.checks.map((check) => ({ key: check.code, label: labels[check.code] || check.code,
          children: <StatusChip tone={check.passed ? 'success' : check.message === '未执行' ? 'neutral' : 'error'} label={check.message} /> }))} />
      </>}
    </div>
  </Drawer>;
}
