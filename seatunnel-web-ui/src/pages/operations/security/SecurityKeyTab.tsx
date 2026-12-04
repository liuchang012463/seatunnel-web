import { fieldHelp } from '@/components/HelpHint';
import { useSecurityImpact } from './impact';
import AdvancedConfig from '@/components/AdvancedConfig';
import { useAccess } from '@umijs/max';
import StatusChip from '@/components/StatusChip';
import { deleteData, getData, postData, putData, type Reference } from '@/services/protocol';
import { keysBase, type IssuedKey, type SecurityKey, type KeyTestResult } from '@/services/security';
import { Alert, App, Button, DatePicker, Drawer, Form, Input, Modal, Select, Space } from 'antd';
import dayjs from 'dayjs';
import { useState } from 'react';
import { ConfirmDelete, GovernanceCellText, GovernanceMoreActions, GovernanceStatus, GovernanceTable, ReferenceDrawer, usePaged, usePanelAction } from '../governance/shared';
import ComplianceOverviewBar from './ComplianceOverviewBar';

const algorithms = ['SM4', 'SM2', 'SM3', 'HMAC-SM3', 'AES-256-GCM'];
const modes = ['GCM', 'CBC', 'ECB', 'CTR'];
const usages = [
  { value: 'TRANSPORT', label: '传输链路加密' }, { value: 'FIELD', label: '字段级加密' },
  { value: 'INTEGRITY', label: '完整性校验' }, { value: 'GENERAL', label: '通用' },
];

export default function SecurityKeyTab({ onChanged, revision }: { onChanged: () => void; revision: number }) {
  const access = useAccess(); const impact = useSecurityImpact();
  const { modal } = App.useApp();
  const [issued, setIssued] = useState<IssuedKey>();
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
    {issued?.secretKeyBase64 && <Modal open title="AES-256-GCM 密钥已签发" onCancel={() => setIssued(undefined)} footer={<Button onClick={() => setIssued(undefined)}>已保存并关闭</Button>}><p>Base64 密钥仅在本次签发时展示。</p><Input.TextArea readOnly value={issued.secretKeyBase64} /><Button onClick={() => navigator.clipboard.writeText(issued.secretKeyBase64!)}>复制 Base64 密钥</Button></Modal>}
    <GovernanceTable<SecurityKey> minTableWidth={940} rows={list.data?.records} total={list.data?.total} page={list.page} pageSize={list.size}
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
        {access.canAdmin && <Button type="primary" onClick={() => setEdit(null)}>新增密钥</Button>}
      </Space>}
      afterToolbar={<ComplianceOverviewBar revision={revision} />}
      columns={[
        { title: '密钥名称', dataIndex: 'name', width: '29%', render: (value) => <GovernanceCellText>{value}</GovernanceCellText> },
        { title: '密钥标识', dataIndex: 'keyCode', width: '28%', render: (value) => <GovernanceCellText>{value}</GovernanceCellText> },
        { title: '算法 / 模式', width: 112, render: (_, row) => <GovernanceCellText>{row.algorithm + (row.cipherMode && row.algorithm === 'SM4' ? ' / ' + row.cipherMode : '')}</GovernanceCellText> },
        { title: '用途', dataIndex: 'usageScene', width: 76, render: (value) => usages.find((item) => item.value === value)?.label || value },
        { title: 'SM3 指纹', dataIndex: 'fingerprintSm3', width: '43%', render: (value) => <GovernanceCellText>{value || '—'}</GovernanceCellText> },
        { title: '版本', dataIndex: 'version', width: 52, render: (value) => 'v' + value },
        { title: '有效期', dataIndex: 'expireTime', width: 156, render: (value) => <GovernanceCellText>{value || '长期'}</GovernanceCellText> },
        { title: '关联任务', width: 76, align: 'center', render: (_, row) => <Button type="link" onClick={() => setLinked(row)}>{row.referencedJobCount}</Button> },
        { title: '状态', dataIndex: 'status', width: 80, render: (value) => <GovernanceStatus status={value} /> },
        { title: '操作', width: 168, fixed: 'right', render: (_, row) => <Space size={0}>
          <Button type="link" onClick={() => setEdit(row)}>{access.canAdmin ? '编辑' : '详情'}</Button>
          {access.canAdmin && <>
          {row.status === 'ENABLED' && row.algorithm !== 'TLCP' && <Button type="link" onClick={() => setTest(row)}>算法自检</Button>}
          <GovernanceMoreActions items={[
            ...(row.status !== 'DISABLED' && row.fingerprintSm3 ? [{ key: 'rotate', label: '轮换', disabled: action.busy, onClick: () => {
              modal.confirm({ title: '生成新版本并停用旧密钥？', content: '已有任务不自动改绑。', okText: '轮换', cancelText: '取消',
                onOk: () => action.run(async () => setIssued(await postData<IssuedKey>(keysBase + '/' + row.id + '/rotate'))) });
            } }] : []),
            { key: 'enabled', label: row.status === 'DISABLED' ? '启用' : '停用', disabled: action.busy, onClick: () =>
              action.run(() => impact(keysBase + '/' + row.id, row.status === 'DISABLED' ? '启用密钥？' : '停用密钥？', () => putData(keysBase + '/' + row.id + '/enabled?enabled=' + (row.status === 'DISABLED')))) },
            { key: 'delete', label: '删除', danger: true, onClick: () => action.run(async () =>
              setDeleting({ row, refs: await getData<Reference[]>(keysBase + '/' + row.id + '/references') || [] })) },
          ]} />
          </>}
        </Space> },
      ]} />
    {edit !== undefined && <EditKey row={edit} onClose={() => setEdit(undefined)} onSaved={(result) => { setEdit(undefined); if (result?.secretKeyBase64) setIssued(result); changed(); }} />}
    {test && <KeyTestDrawer row={test} onClose={() => setTest(undefined)} />}
    {linked && <ReferenceDrawer path={keysBase + '/' + linked.id + '/references'} onClose={() => setLinked(undefined)} />}
    {deleting && <ConfirmDelete title={'删除密钥：' + deleting.row.name} references={deleting.refs}
      onClose={() => setDeleting(undefined)} onConfirm={async () => { await deleteData(keysBase + '/' + deleting.row.id); changed(); }} />}
  </>;
}

function EditKey({ row, onClose, onSaved }: { row: SecurityKey | null; onClose: () => void; onSaved: (result?: IssuedKey) => void }) {
  const [form] = Form.useForm();
  const algorithm = Form.useWatch('algorithm', form);
  const creationMode = Form.useWatch('creationMode', form);
  const access = useAccess();
  const action = usePanelAction(() => {});
  const materialRequired = !['SM3'].includes(algorithm);
  return <Modal open title={row ? (access.canAdmin ? '编辑密钥' : '密钥详情') : '新增密钥'} okText="保存" cancelText="取消"
    onCancel={onClose} confirmLoading={action.busy} onOk={() => form.submit()} okButtonProps={{ style: access.canAdmin ? undefined : { display: 'none' } }}>
    <Form form={form} disabled={!access.canAdmin} layout="vertical" initialValues={row
      ? { ...row, expireTime: row.expireTime ? dayjs(row.expireTime) : undefined }
      : { algorithm: 'SM4', cipherMode: 'GCM', usageScene: 'GENERAL', creationMode: 'AUTO_GENERATE', encoding: 'HEX' }}
      onFinish={(values) => action.run(async () => {
        const body = { ...values, expireTime: values.expireTime?.format('YYYY-MM-DD HH:mm:ss') ?? null,
          creationMode: materialRequired ? values.creationMode : 'AUTO_GENERATE' };
        const result = row ? await putData(keysBase + '/' + row.id, body) : await postData<IssuedKey>(keysBase, body);
        onSaved(row ? undefined : result as IssuedKey);
      })}>
      {action.error && <Alert showIcon type="error" message={action.error} />}
      <Form.Item name="name" label="密钥名称" rules={[{ required: true, message: '请输入密钥名称' }]}><Input maxLength={128} showCount /></Form.Item>
      {!row && <Form.Item name="algorithm" label="算法" tooltip="SM4：国密对称加密；SM2：国密非对称加密与签名；SM3：摘要；AES-256-GCM：EdgeSocket 原生链路加密。" rules={[{ required: true }]}><Select options={algorithms.map((value) => ({
          value, label: value === 'TLCP' ? 'TLCP（仅登记）' : value === 'SM3' ? 'SM3（无密钥摘要）' : value,
        }))} /></Form.Item>}
      <AdvancedConfig>
      {!row && <>
        <Form.Item name="keyCode" label="密钥标识"><Input maxLength={64} showCount placeholder="留空由系统生成" /></Form.Item>
        {algorithm === 'SM4' && <Form.Item name="cipherMode" label="工作模式">
          <Select options={modes.map((value) => ({ value, label: value }))} /></Form.Item>}
        <Form.Item name="usageScene" label="用途"><Select options={usages} /></Form.Item>
        {materialRequired && <Form.Item name="creationMode" label="生成方式"><Select options={[
          { value: 'AUTO_GENERATE', label: '系统随机生成' }, { value: 'MANUAL_IMPORT', label: '手动导入' },
        ]} /></Form.Item>}
        {materialRequired && creationMode === 'MANUAL_IMPORT' && <>
          <Form.Item name="encoding" label="编码"><Select options={[{ value: 'HEX', label: 'Hex' }, { value: 'BASE64', label: 'Base64' }]} /></Form.Item>
          <Form.Item name="keyMaterial" label="密钥材料" preserve={false} rules={[{ required: true }]}
            tooltip={fieldHelp(algorithm === 'SM2' ? '导入 sm2p256v1 的 PKCS#8 私钥。' : '后端校验密钥长度并加密存储。', '私钥格式')}>
            <Input.Password autoComplete="off" maxLength={16384} /></Form.Item>
        </>}
      </>}
      <Form.Item name="expireTime" label="有效期"><DatePicker showTime format="YYYY-MM-DD HH:mm:ss" /></Form.Item>
      <Form.Item name="remark" label="备注"><Input.TextArea maxLength={512} showCount /></Form.Item>
      </AdvancedConfig>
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
  const [input, setInput] = useState('{"unit_code":"U-01","status":"READY"}');
  const [extra, setExtra] = useState('');
  const [result, setResult] = useState<KeyTestResult>();
  const action = usePanelAction(() => {});
  const needsIv = operation === 'DECRYPT' && row.algorithm !== 'SM2' && row.cipherMode !== 'ECB';
  const needsSignature = operation.endsWith('VERIFY');
  const extraLabel = needsIv ? 'Base64 IV' : row.algorithm === 'SM3' ? '待校验的摘要'
    : row.algorithm === 'HMAC-SM3' ? '待校验的 HMAC' : '待校验的签名';
  const missing = !input ? '请输入测试数据。' : (needsIv || needsSignature) && !extra.trim() ? `请输入${extraLabel}。` : '';
  return <Drawer open title={'算法自检 · ' + row.name} width="min(680px, 72vw)" onClose={onClose}
    footer={<div className="security-self-test-footer">
      <span className="security-field-note" aria-live="polite">{missing}</span>
      <Button type="primary" loading={action.busy} disabled={!!missing} onClick={() =>
        action.run(async () => setResult(await postData<KeyTestResult>(keysBase + '/' + row.id + '/test', {
          operation, input, iv: needsIv ? extra.trim() : undefined, signature: needsSignature ? extra.trim() : undefined,
        })))}>执行自检</Button>
    </div>}>
    <div className="security-self-test">
      <label className="security-self-test-field">自检操作<Select aria-label="自检操作" value={operation} options={operations.map((value) => ({ value, label: names[value] }))}
        onChange={(value) => { setOperation(value); setExtra(''); setResult(undefined); }} />
      </label>
      <label className="security-self-test-field">测试数据
        <Input.TextArea aria-label="测试数据" aria-describedby="security-test-count" placeholder={operation === 'DECRYPT' ? '输入 Base64 密文' : '输入脱敏测试文本'}
          rows={5} maxLength={16384} value={input} onChange={(event) => setInput(event.target.value)} />
        <span className="security-field-note security-test-count" id="security-test-count">{input.length} / 16384</span>
      </label>
      {(needsIv || needsSignature) && <label className="security-self-test-field">{extraLabel}（必填）
        <Input aria-label={extraLabel} value={extra} placeholder={`输入${extraLabel}`} onChange={(event) => setExtra(event.target.value)} />
      </label>}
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
