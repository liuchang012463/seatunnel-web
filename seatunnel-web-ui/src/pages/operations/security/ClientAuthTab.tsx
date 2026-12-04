import AdvancedConfig from '@/components/AdvancedConfig';
import { copyText } from '@/utils/copyText';
import { CopyOutlined, EyeInvisibleOutlined, EyeOutlined } from '@ant-design/icons';
import { useAccess } from '@umijs/max';
import { deleteData, getData, postData, putData, type Reference } from '@/services/protocol';
import { clientsBase, listKeyOptions, readClientToken, type AuthTestResult, type ClientCredential, type IssuedCredential, type SecurityKey } from '@/services/security';
import { Alert, App, Button, DatePicker, Drawer, Form, Input, InputNumber, Modal, Select, Space, Tooltip, Typography } from 'antd';
import dayjs from 'dayjs';
import { useEffect, useState } from 'react';
import { ConfirmDelete, GovernanceCellText, GovernanceMoreActions, GovernanceStatus, GovernanceTable, ReferenceDrawer, usePaged, usePanelAction } from '../governance/shared';
import { useSecurityImpact } from './impact';

function TokenCell({ row, admin }: { row: ClientCredential; admin: boolean }) {
  const [token, setToken] = useState<string>();
  const [busy, setBusy] = useState(false);
  const { message } = App.useApp();
  const masked = row.maskedToken || '••••••';
  if (!admin) return <span>{masked}</span>;
  const toggle = async () => {
    if (token) { setToken(undefined); return; }
    setBusy(true);
    try { setToken(await readClientToken(row.id)); }
    catch { message.error('无法查看 Token，请重试'); }
    finally { setBusy(false); }
  };
  const copy = async () => {
    setBusy(true);
    try {
      // Copying is a separate audited read, even if the row currently shows plaintext.
      await copyText(await readClientToken(row.id));
      message.success('已复制 Token');
    } catch { message.error('无法复制 Token，请重试'); }
    finally { setBusy(false); }
  };
  const label = token ? '隐藏 Token' : '显示 Token';
  return <div className="security-token-cell">
    <GovernanceCellText>{token || masked}</GovernanceCellText>
    <Tooltip title={label}><Button size="small" type="text" aria-label={label} disabled={busy}
      icon={token ? <EyeInvisibleOutlined /> : <EyeOutlined />} onClick={toggle} /></Tooltip>
    <Tooltip title="复制 Token"><Button size="small" type="text" aria-label="复制 Token" disabled={busy}
      icon={<CopyOutlined />} onClick={copy} /></Tooltip>
  </div>;
}

export default function ClientAuthTab({ onChanged }: { onChanged: () => void }) {
  const access = useAccess(); const impact = useSecurityImpact();
  const list = usePaged<ClientCredential>(clientsBase); const [keyword, setKeyword] = useState('');
  const [edit, setEdit] = useState<ClientCredential | null>(); const [test, setTest] = useState<ClientCredential>();
  const [issued, setIssued] = useState<IssuedCredential>(); const [linked, setLinked] = useState<ClientCredential>();
  const [snippet, setSnippet] = useState<{ hocon: string; agentYaml: string }>();
  const [deleting, setDeleting] = useState<{ row: ClientCredential; refs: Reference[] }>();
  const changed = () => { list.reload(); onChanged(); }; const action = usePanelAction(changed);
  return <>
    <GovernanceTable<ClientCredential> minTableWidth={950} rows={list.data?.records} total={list.data?.total} page={list.page} pageSize={list.size}
      onPage={list.change} loading={list.loading} error={action.error || list.error} onRetry={list.reload} toolbar={<Space wrap>
        <Input.Search aria-label="搜索采集端" value={keyword} placeholder="采集端名称或标识" onChange={(e) => setKeyword(e.target.value)} onSearch={(value) => list.search({ keyword: value })} />
        <Select allowClear aria-label="采集端状态筛选" placeholder="全部状态" style={{ width: 160 }} options={['AUTHORIZED', 'REVOKED', 'EXPIRED'].map((value) => ({ value, label: { AUTHORIZED: '已授权', REVOKED: '已吊销', EXPIRED: '已过期' }[value] }))} onChange={(status) => list.search({ keyword, status })} />
        {access.canAdmin && <Button type="primary" onClick={() => setEdit(null)}>新增采集端</Button>}
      </Space>} columns={[
        { title: '采集端名称', dataIndex: 'name', width: '46%', render: (value) => <GovernanceCellText>{value}</GovernanceCellText> },
        { title: 'Auth Token', width: 195, render: (_, row) => <TokenCell key={row.tokenFingerprint} row={row} admin={!!access.canAdmin} /> },
        { title: 'IP 白名单', dataIndex: 'ipWhitelist', width: '54%', render: (value) => <GovernanceCellText>{value || '未限制'}</GovernanceCellText> },
        { title: '有效期', dataIndex: 'expireTime', width: 157, render: (value) => <GovernanceCellText>{value || '长期'}</GovernanceCellText> },
        { title: '关联任务', width: 80, align: 'center', render: (_, row) => <Button type="link" onClick={() => setLinked(row)}>{row.referencedJobCount}</Button> },
        { title: '状态', dataIndex: 'status', width: 92, render: (status) => <GovernanceStatus status={status} /> },
        { title: '操作', width: access.canAdmin ? 200 : 142, fixed: 'right', render: (_, row) => <Space size={8}>
          <Button type="link" onClick={() => setEdit(row)}>{access.canAdmin ? '编辑' : '详情'}</Button>
          <Button type="link" onClick={() => action.run(async () => setSnippet(await getData(clientsBase + '/' + row.id + '/config')))}>查看配置</Button>
          {access.canAdmin && <GovernanceMoreActions items={[
            { key: 'test', label: '令牌校验', onClick: () => setTest(row) },
            { key: 'reset', label: '重置 Token', onClick: () => action.run(() => impact(clientsBase + '/' + row.id, '重置 Token？', async () => {
              setIssued(await postData<IssuedCredential>(clientsBase + '/' + row.id + '/reset'));
            })) },
            { key: 'authorize', label: row.status === 'REVOKED' ? '恢复授权' : '吊销', onClick: () =>
              action.run(() => impact(clientsBase + '/' + row.id, row.status === 'REVOKED' ? '恢复授权？' : '吊销 Token？', () => putData(clientsBase + '/' + row.id + '/authorized?authorized=' + (row.status === 'REVOKED')))) },
            { key: 'delete', label: '删除', danger: true, onClick: () =>
              action.run(async () => setDeleting({ row, refs: await getData<Reference[]>(clientsBase + '/' + row.id + '/references') || [] })) },
          ]} />}
        </Space> },
      ]} />
    {edit !== undefined && <EditClient row={edit} onClose={() => setEdit(undefined)} onSaved={(secret) => { setEdit(undefined); if (secret) setIssued(secret); changed(); }} />}
    {test && <AuthTestDrawer row={test} onClose={() => setTest(undefined)} />}
    {issued && <Modal open title="EdgeSocket Token 已签发" onCancel={() => setIssued(undefined)} footer={<Button onClick={() => setIssued(undefined)}>已保存并关闭</Button>}>
      <p>请保存 Token 用于边缘部署。管理员也可在凭证列表按需查看。</p><Typography.Text copyable>{issued.appSecret}</Typography.Text>
    </Modal>}
    {snippet && <Drawer open title="EdgeSocket 双端配置" width={760} onClose={() => setSnippet(undefined)}>
      <Typography.Title level={5}>云端 HOCON</Typography.Title><Typography.Paragraph copyable={{ text: snippet.hocon }}><pre className="governance-code">{snippet.hocon}</pre></Typography.Paragraph>
      <Typography.Title level={5}>边缘 agent.yaml</Typography.Title><Typography.Paragraph copyable={{ text: snippet.agentYaml }}><pre className="governance-code">{snippet.agentYaml}</pre></Typography.Paragraph>
    </Drawer>}
    {linked && <ReferenceDrawer path={clientsBase + '/' + linked.id + '/references'} onClose={() => setLinked(undefined)} />}
    {deleting && <ConfirmDelete title={'删除采集端：' + deleting.row.name} references={deleting.refs} onClose={() => setDeleting(undefined)} onConfirm={async () => { await deleteData(clientsBase + '/' + deleting.row.id); changed(); }} />}
  </>;
}
function EditClient({ row, onClose, onSaved }: { row: ClientCredential | null; onClose: () => void; onSaved: (secret?: IssuedCredential) => void }) {
  const access = useAccess(); const [form] = Form.useForm(); const action = usePanelAction(() => {}); const [keys, setKeys] = useState<SecurityKey[]>([]);
  useEffect(() => { listKeyOptions().then((rows) => setKeys((rows || []).filter((key) => key.algorithm === 'AES-256-GCM'))).catch((error) => action.setError(String(error))); }, []);
  return <Modal open title={row ? (access.canAdmin ? '编辑采集端' : '采集端详情') : '新增采集端'} onCancel={onClose} okText="保存" cancelText="取消" onOk={() => form.submit()} confirmLoading={action.busy} okButtonProps={{ style: access.canAdmin ? undefined : { display: 'none' } }}>
    <Form form={form} layout="vertical" disabled={!access.canAdmin} initialValues={row ? { ...row, expireTime: row.expireTime ? dayjs(row.expireTime) : undefined } : { defaultPort: 9999 }} onFinish={(values) => action.run(async () => {
      const body = { ...values, encryptionKeyId: values.encryptionKeyId ?? null, expireTime: values.expireTime?.format('YYYY-MM-DD HH:mm:ss') ?? null };
      if (row) { await putData(clientsBase + '/' + row.id, body); onSaved(); } else onSaved(await postData(clientsBase, body));
    })}>
      <Form.Item name="name" label="采集端名称" rules={[{ required: true, message: '请输入采集端名称' }]}><Input maxLength={128} showCount /></Form.Item>
      <Form.Item name="encryptionKeyId" label="传输加密密钥" tooltip="选用已启用的 AES-256-GCM 密钥，自动带入云边任务的 PACKET 加密链路。"><Select allowClear options={keys.map((key) => ({ value: key.id, label: key.name }))} /></Form.Item>
      <AdvancedConfig>
        <Form.Item name="defaultPort" label="默认监听端口"><InputNumber min={1} max={65535} /></Form.Item>
        <Form.Item name="ipWhitelist" label="允许接入 IP 白名单" tooltip="校验时检查来源 IP；多条精确 IP 或 CIDR 网段用逗号分隔。"><Input maxLength={2048} showCount /></Form.Item>
        <Form.Item name="expireTime" label="有效期"><DatePicker showTime /></Form.Item>
        <Form.Item name="remark" label="备注"><Input.TextArea maxLength={512} showCount /></Form.Item>
      </AdvancedConfig>
      {action.error && <Alert type="error" showIcon message={action.error} />}
    </Form>
  </Modal>;
}
function AuthTestDrawer({ row, onClose }: { row: ClientCredential; onClose: () => void }) {
  const [token, setToken] = useState(''); const [ip, setIp] = useState('127.0.0.1'); const [result, setResult] = useState<AuthTestResult>(); const action = usePanelAction(() => {});
  return <Drawer open title={'令牌校验：' + row.name} width={600} onClose={onClose}><Space direction="vertical" style={{ width: '100%' }}>
    <label>待校验 Token<Input.Password aria-label="待校验 Token" value={token} onChange={(e) => setToken(e.target.value)} /></label>
    <label>模拟来源 IP（可选）<Input aria-label="模拟来源 IP" value={ip} onChange={(e) => setIp(e.target.value)} /></label>
    <Button type="primary" loading={action.busy} disabled={!token} onClick={() => action.run(async () => setResult(await postData<AuthTestResult>(clientsBase + '/' + row.id + '/verify-test', { token, sourceIp: ip })))}>执行校验</Button>
    {action.error && <Alert type="error" message={action.error} />}
    {result && <><Alert type={result.passed ? 'success' : 'error'} message={result.passed ? 'Token 校验通过' : 'Token 校验未通过'} />{result.checks.map((check) => <div key={check.code}>{check.passed ? '✓' : '—'} {check.message}</div>)}</>}
  </Space></Drawer>;
}
