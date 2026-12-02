import StatusChip from '@/components/StatusChip';
import { deleteData, getData, postData, putData, type Reference } from '@/services/protocol';
import { keysBase, type SecurityKey, type KeyTestResult } from '@/services/security';
import { Alert, Button, DatePicker, Drawer, Form, Input, Modal, Popconfirm, Select, Space } from 'antd';
import dayjs from 'dayjs';
import { useState } from 'react';
import { ConfirmDelete, GovernanceStatus, GovernanceTable, ReferenceDrawer, usePaged, usePanelAction } from '../governance/shared';

const algorithms = ['SM4', 'SM2', 'SM3', 'HMAC-SM3', 'TLCP', 'AES-256-GCM'];
const modes = ['GCM', 'CBC', 'ECB', 'CTR'];
const usages = [
  { value: 'TRANSPORT', label: '传输链路加密' }, { value: 'FIELD', label: '字段级加密' },
  { value: 'INTEGRITY', label: '完整性校验' }, { value: 'GENERAL', label: '通用' },
];

export default function SecurityKeyTab({ onChanged }: { onChanged: () => void }) {
  const list = usePaged<SecurityKey>(keysBase);
  const [keyword, setKeyword] = useState('');
  const [algorithm, setAlgorithm] = useState<string>();
  const [status, setStatus] = useState<string>();
  const [edit, setEdit] = useState<SecurityKey | null>();
  const [test, setTest] = useState<SecurityKey>();
  const [linked, setLinked] = useState<SecurityKey>();
  const [deleting, setDeleting] = useState<{ row: SecurityKey; refs: Reference[] }>();
  const changed = () => { list.reload(); onChanged(); };
  const action = usePanelAction(changed);
  return <>
    <GovernanceTable<SecurityKey> rows={list.data?.records} total={list.data?.total} page={list.page} pageSize={list.size}
      onPage={list.change} loading={list.loading} error={action.error || list.error} onRetry={list.reload}
      toolbar={<Space wrap>
        <Input.Search aria-label="搜索密钥" placeholder="密钥名称或标识" value={keyword}
          onChange={(event) => setKeyword(event.target.value)} onSearch={(value) => list.search({ keyword: value, algorithm, status })} />
        <Select allowClear placeholder="全部算法" aria-label="算法筛选" value={algorithm}
          options={algorithms.map((value) => ({ value, label: value }))}
          onChange={(value) => { setAlgorithm(value); list.search({ keyword, algorithm: value, status }); }} />
        <Select allowClear placeholder="全部状态" aria-label="密钥状态筛选" value={status}
          options={[{ value: 'ENABLED', label: '启用' }, { value: 'DISABLED', label: '已停用' }, { value: 'EXPIRED', label: '已过期' }]}
          onChange={(value) => { setStatus(value); list.search({ keyword, algorithm, status: value }); }} />
        <Button type="primary" onClick={() => setEdit(null)}>新增密钥</Button>
      </Space>}
      columns={[
        { title: '密钥名称', dataIndex: 'name' }, { title: '密钥标识', dataIndex: 'keyCode' },
        { title: '算法 / 模式', render: (_, row) => row.algorithm + (row.cipherMode && row.algorithm === 'SM4' ? ' / ' + row.cipherMode : '') },
        { title: '用途', dataIndex: 'usageScene', render: (value) => usages.find((item) => item.value === value)?.label || value },
        { title: 'SM3 指纹', dataIndex: 'fingerprintSm3', render: (value) => value || '—' },
        { title: '版本', dataIndex: 'version', render: (value) => 'v' + value },
        { title: '有效期', dataIndex: 'expireTime', render: (value) => value || '长期' },
        { title: '关联任务', render: (_, row) => <Button type="link" onClick={() => setLinked(row)}>{row.referencedJobCount}</Button> },
        { title: '状态', dataIndex: 'status', render: (value) => <GovernanceStatus status={value} /> },
        { title: '操作', render: (_, row) => <Space size={0}>
          <Button type="link" onClick={() => setEdit(row)}>编辑</Button>
          {row.status === 'ENABLED' && row.algorithm !== 'TLCP' && <Button type="link" onClick={() => setTest(row)}>算法自检</Button>}
          {row.status !== 'DISABLED' && row.fingerprintSm3 && <Popconfirm title="生成新版本并停用旧密钥？"
            description="已有任务不自动改绑。" onConfirm={() => action.run(() => postData(keysBase + '/' + row.id + '/rotate'))}
            okText="轮换" cancelText="取消"><Button type="link" disabled={action.busy}>轮换</Button></Popconfirm>}
          <Button type="link" disabled={action.busy} onClick={() => action.run(() =>
            putData(keysBase + '/' + row.id + '/enabled?enabled=' + (row.status === 'DISABLED')))}>
            {row.status === 'DISABLED' ? '启用' : '停用'}</Button>
          <Button type="link" danger onClick={() => action.run(async () =>
            setDeleting({ row, refs: await getData<Reference[]>(keysBase + '/' + row.id + '/references') || [] }))}>删除</Button>
        </Space> },
      ]} />
    {edit !== undefined && <EditKey row={edit} onClose={() => setEdit(undefined)} onSaved={() => { setEdit(undefined); changed(); }} />}
    {test && <KeyTestDrawer row={test} onClose={() => setTest(undefined)} />}
    {linked && <ReferenceDrawer path={keysBase + '/' + linked.id + '/references'} onClose={() => setLinked(undefined)} />}
    {deleting && <ConfirmDelete title={'删除密钥：' + deleting.row.name} references={deleting.refs}
      onClose={() => setDeleting(undefined)} onConfirm={async () => { await deleteData(keysBase + '/' + deleting.row.id); changed(); }} />}
  </>;
}

function EditKey({ row, onClose, onSaved }: { row: SecurityKey | null; onClose: () => void; onSaved: () => void }) {
  const [form] = Form.useForm();
  const algorithm = Form.useWatch('algorithm', form);
  const creationMode = Form.useWatch('creationMode', form);
  const action = usePanelAction(onSaved);
  const materialRequired = !['SM3', 'TLCP'].includes(algorithm);
  return <Modal open title={row ? '编辑密钥' : '新增密钥'} okText="保存" cancelText="取消"
    onCancel={onClose} confirmLoading={action.busy} onOk={() => form.submit()}>
    <Form form={form} layout="vertical" initialValues={row
      ? { ...row, expireTime: row.expireTime ? dayjs(row.expireTime) : undefined }
      : { algorithm: 'SM4', cipherMode: 'GCM', usageScene: 'GENERAL', creationMode: 'AUTO_GENERATE', encoding: 'HEX' }}
      onFinish={(values) => action.run(() => {
        const body = { ...values, expireTime: values.expireTime?.format('YYYY-MM-DD HH:mm:ss') ?? null,
          creationMode: materialRequired ? values.creationMode : 'AUTO_GENERATE' };
        return row ? putData(keysBase + '/' + row.id, body) : postData(keysBase, body);
      })}>
      {action.error && <Alert showIcon type="error" message={action.error} />}
      <Form.Item name="name" label="密钥名称" rules={[{ required: true, message: '请输入密钥名称' }]}><Input maxLength={128} showCount /></Form.Item>
      {!row && <>
        <Form.Item name="keyCode" label="密钥标识"><Input maxLength={64} showCount placeholder="留空由系统生成" /></Form.Item>
        <Form.Item name="algorithm" label="算法" rules={[{ required: true }]}><Select options={algorithms.map((value) => ({
          value, label: value === 'TLCP' ? 'TLCP（仅登记）' : value === 'SM3' ? 'SM3（无密钥摘要）' : value,
        }))} /></Form.Item>
        {algorithm === 'SM4' && <Form.Item name="cipherMode" label="工作模式" extra="GCM 推荐；ECB、CBC 和 CTR 仅用于样例验证或兼容登记。">
          <Select options={modes.map((value) => ({ value, label: value }))} /></Form.Item>}
        <Form.Item name="usageScene" label="用途"><Select options={usages} /></Form.Item>
        {materialRequired && <Form.Item name="creationMode" label="生成方式"><Select options={[
          { value: 'AUTO_GENERATE', label: '系统随机生成' }, { value: 'MANUAL_IMPORT', label: '手动导入' },
        ]} /></Form.Item>}
        {materialRequired && creationMode === 'MANUAL_IMPORT' && <>
          <Form.Item name="encoding" label="编码"><Select options={[{ value: 'HEX', label: 'Hex' }, { value: 'BASE64', label: 'Base64' }]} /></Form.Item>
          <Form.Item name="keyMaterial" label="密钥材料" preserve={false} rules={[{ required: true }]}
            extra={algorithm === 'SM2' ? '导入 sm2p256v1 的 PKCS#8 私钥。' : '后端校验密钥长度并加密存储。'}>
            <Input.Password autoComplete="off" maxLength={16384} /></Form.Item>
        </>}
      </>}
      <Form.Item name="expireTime" label="有效期"><DatePicker showTime format="YYYY-MM-DD HH:mm:ss" /></Form.Item>
      <Form.Item name="remark" label="备注"><Input.TextArea maxLength={512} showCount /></Form.Item>
    </Form>
  </Modal>;
}

function KeyTestDrawer({ row, onClose }: { row: SecurityKey; onClose: () => void }) {
  const operations = row.algorithm === 'SM3' ? ['DIGEST', 'DIGEST_VERIFY']
    : row.algorithm === 'HMAC-SM3' ? ['MAC', 'MAC_VERIFY']
    : row.algorithm === 'SM2' ? ['ROUND_TRIP', 'ENCRYPT', 'DECRYPT', 'SIGN', 'VERIFY'] : ['ROUND_TRIP', 'ENCRYPT', 'DECRYPT'];
  const names: Record<string, string> = { ROUND_TRIP: '加解密往返', ENCRYPT: '加密', DECRYPT: '解密', SIGN: '签名',
    VERIFY: '验签', DIGEST: '摘要', DIGEST_VERIFY: '摘要校验', MAC: '计算 HMAC', MAC_VERIFY: 'HMAC 校验' };
  const [operation, setOperation] = useState(operations[0]);
  const [input, setInput] = useState('');
  const [extra, setExtra] = useState('');
  const [result, setResult] = useState<KeyTestResult>();
  const action = usePanelAction(() => {});
  const needsIv = operation === 'DECRYPT' && row.algorithm !== 'SM2' && row.cipherMode !== 'ECB';
  const needsSignature = operation.endsWith('VERIFY');
  return <Drawer open title={'算法自检：' + row.name} width={620} onClose={onClose}>
    <div className="governance-stack">
      <Alert showIcon type="info" message="只测试脱敏样本，不代表任务链路或字段已加密。" />
      <Select aria-label="自检操作" value={operation} options={operations.map((value) => ({ value, label: names[value] }))}
        onChange={(value) => { setOperation(value); setExtra(''); setResult(undefined); }} />
      <Input.TextArea aria-label="测试数据" placeholder={operation === 'DECRYPT' ? '输入 Base64 密文' : '输入脱敏测试文本'}
        rows={4} showCount maxLength={16384} value={input} onChange={(event) => setInput(event.target.value)} />
      {(needsIv || needsSignature) && <Input aria-label={needsIv ? 'IV' : '签名或摘要'} value={extra}
        placeholder={needsIv ? '输入 Base64 IV' : '粘贴签名、摘要或 HMAC'}
        onChange={(event) => setExtra(event.target.value)} />}
      <Button type="primary" loading={action.busy} disabled={!input || ((needsIv || needsSignature) && !extra)} onClick={() =>
        action.run(async () => setResult(await postData<KeyTestResult>(keysBase + '/' + row.id + '/test', {
          operation, input, iv: needsIv ? extra : undefined, signature: needsSignature ? extra : undefined,
        })))}>执行自检</Button>
      {action.error && <Alert showIcon type="error" message={action.error} />}
      {result && <>
        <Space><StatusChip tone={result.passed ? 'success' : 'error'} label={result.message} />{result.elapsedMillis} ms</Space>
        {result.output != null && <pre aria-label="算法输出" className="governance-code">{result.output}</pre>}
        {result.iv && <pre className="governance-code">IV: {result.iv}</pre>}
        {result.operation === 'SIGN' && result.output && <Button onClick={() => {
          setOperation('VERIFY'); setExtra(result.output || ''); setResult(undefined);
        }}>使用签名验签</Button>}
        {(result.operation === 'DIGEST' || result.operation === 'MAC') && result.output && <Button onClick={() => {
          setOperation(result.operation + '_VERIFY'); setExtra(result.output || ''); setResult(undefined);
        }}>使用结果校验</Button>}
        {['ROUND_TRIP', 'ENCRYPT'].includes(result.operation) && result.output && <Button onClick={() => {
          setOperation('DECRYPT'); setInput(result.output || ''); setExtra(result.iv || ''); setResult(undefined);
        }}>使用密文解密</Button>}
      </>}
    </div>
  </Drawer>;
}
