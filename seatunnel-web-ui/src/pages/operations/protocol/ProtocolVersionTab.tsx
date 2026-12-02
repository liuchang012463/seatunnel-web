import { listVersionRuleOptions, listVersions, postData, protocolBase, putData, verifyVersionSample,
  type Id, type Protocol, type Revision } from '@/services/protocol';
import { Alert, Button, Descriptions, Drawer, Form, Input, Modal, Select, Space } from 'antd';
import { useCallback, useState } from 'react';
import { GovernanceStatus, GovernanceTable, useLoad, usePanelAction } from '../governance/shared';

const modes = [
  { value: 'STRICT', label: '严格校验' }, { value: 'BACKWARD_COMPATIBLE', label: '向后兼容' },
  { value: 'IGNORE_UNKNOWN_FIELDS', label: '忽略未知字段' },
];

export default function ProtocolVersionTab({ protocols, isAdmin, onChanged }: {
  protocols: Protocol[]; isAdmin: boolean; onChanged: () => void;
}) {
  const [selected, setSelected] = useState<Id>();
  const id = selected ?? protocols[0]?.id;
  const [editing, setEditing] = useState<Revision | null>();
  const [checking, setChecking] = useState<Revision>();
  const [page, setPage] = useState(1);
  const path = protocolBase + '/' + id + '/versions';
  const read = useCallback(() => id == null ? Promise.resolve([]) : listVersions(id), [id]);
  const list = useLoad(read);
  const action = usePanelAction(() => { list.reload(); onChanged(); });
  return <>
    <GovernanceTable<Revision> rows={(list.data || []).slice((page - 1) * 10, page * 10)} total={list.data?.length}
      page={page} onPage={(next) => setPage(next)} loading={list.loading} error={action.error || list.error} onRetry={list.reload}
      toolbar={<Space wrap>
        <Select aria-label="协议" placeholder="选择协议" style={{ width: 250 }} value={id}
          options={protocols.map((item) => ({ value: item.id, label: item.name }))}
          onChange={(value) => { setSelected(value); setPage(1); }} />
        {isAdmin && <Button type="primary" disabled={id == null} onClick={() => setEditing(null)}>新增版本</Button>}
      </Space>}
      columns={[
        { title: '版本号', dataIndex: 'version' },
        { title: '兼容模式', dataIndex: 'compatMode', render: (value) => modes.find((item) => item.value === value)?.label || value },
        { title: '结构摘要', render: (_, row) => row.fields.length + ' 个字段' },
        { title: '状态', dataIndex: 'status', render: (status) => <GovernanceStatus status={status} /> },
        { title: '关联任务', dataIndex: 'referencedJobCount' },
        { title: '操作', render: (_, row) => <Space size={0}>
          <Button type="link" onClick={() => setChecking(row)}>验证样本</Button>
          {isAdmin && <Button type="link" onClick={() => setEditing(row)}>复制版本</Button>}
          {isAdmin && row.status === 'COMPATIBLE' && <>
            <Button type="link" disabled={action.busy} onClick={() => action.run(() => putData(path + '/' + row.id + '/default'))}>设为默认</Button>
            <Button type="link" danger disabled={action.busy} onClick={() => action.run(() => putData(path + '/' + row.id + '/deprecate'))}>废弃</Button>
          </>}
        </Space> },
      ]} />
    {editing !== undefined && <EditRevision path={path} value={editing} onClose={() => setEditing(undefined)}
      onSaved={() => { setEditing(undefined); list.reload(); onChanged(); }} />}
    {checking && <VerifyRevision value={checking} revisions={list.data || []} onClose={() => setChecking(undefined)} />}
  </>;
}

function EditRevision({ path, value, onClose, onSaved }: {
  path: string; value: Revision | null; onClose: () => void; onSaved: () => void;
}) {
  const [form] = Form.useForm();
  const action = usePanelAction(onSaved);
  return <Modal open title={value ? '复制协议版本' : '新增协议版本'} width={640}
    onCancel={onClose} okText="保存" cancelText="取消" confirmLoading={action.busy} onOk={() => form.submit()}>
    <Form form={form} layout="vertical" initialValues={{ compatMode: value?.compatMode || 'STRICT', samplePayload: value?.samplePayload }}
      onFinish={(fields) => action.run(() => postData(path, {
        ...fields, fields: fields.samplePayload === value?.samplePayload ? value?.fields : undefined,
      }))}>
      {action.error && <Alert showIcon type="error" message={action.error} />}
      <Form.Item name="version" label="版本号" rules={[{ required: true, message: '请输入版本号' }]}><Input placeholder="v2.0" maxLength={32} showCount /></Form.Item>
      <Form.Item name="compatMode" label="兼容模式"><Select options={modes} /></Form.Item>
      <Form.Item name="samplePayload" label="脱敏报文样例" extra="填写样本时，以样本推导该版本的字段结构。">
        <Input.TextArea rows={5} maxLength={32768} showCount />
      </Form.Item>
      <Form.Item name="changeLog" label="变更说明"><Input.TextArea maxLength={512} showCount /></Form.Item>
    </Form>
  </Modal>;
}

function VerifyRevision({ value, revisions, onClose }: { value: Revision; revisions: Revision[]; onClose: () => void }) {
  const [version, setVersion] = useState(value.version);
  const [sample, setSample] = useState(value.samplePayload || '');
  const [ruleId, setRuleId] = useState<Id>();
  const [check, setCheck] = useState<Awaited<ReturnType<typeof verifyVersionSample>>>();
  const revision = revisions.find((row) => row.version.toLowerCase() === version.trim().toLowerCase());
  const sourceVersion = revision?.version;
  const protocolId = value.protocolId;
  const loadRules = useCallback(() => sourceVersion ? listVersionRuleOptions(protocolId, sourceVersion) : Promise.resolve([]),
    [protocolId, sourceVersion]);
  const ruleList = useLoad(loadRules);
  const rules = (ruleList.data || []).filter((rule) => String(rule.sourceProtocolId) === String(protocolId)
    && rule.sourceVersion?.toLowerCase() === sourceVersion?.toLowerCase());
  const rule = rules.find((item) => item.id === ruleId);
  const action = usePanelAction(() => {});
  const resetCheck = () => { setCheck(undefined); action.setError(''); };
  const result = check?.structure;
  return <Drawer open title="协议版本验证" onClose={onClose} width={620}>
    <div className="governance-stack">
      {revision && <Descriptions column={1} items={[{ key: 'schema', label: '版本字段', children: revision.fields.map((field) => field.fieldName + ' · ' + field.dataType).join('、') || '未定义字段约束' }]} />}
      <Input aria-label="验证版本号" value={version} maxLength={32} showCount disabled={action.busy}
        onChange={(event) => { setVersion(event.target.value); setRuleId(undefined); resetCheck(); }} />
      <Input.TextArea aria-label="待验证报文" value={sample} rows={5} maxLength={32768} showCount disabled={action.busy}
        onChange={(event) => { setSample(event.target.value); resetCheck(); }} />
      <Select allowClear aria-label="转换规则" placeholder="转换规则（可选，不选仅校验版本结构）" value={ruleId}
        loading={ruleList.loading} disabled={!revision || ruleList.loading || !!ruleList.error || action.busy}
        options={rules.map((item) => ({ value: item.id, label: item.name + ' · ' + item.code }))}
        notFoundContent="没有匹配该版本的转换规则" onChange={(id) => { setRuleId(id); resetCheck(); }} />
      {ruleList.error && <Alert showIcon type="error" message={ruleList.error} action={<Button onClick={ruleList.reload}>重试</Button>} />}
      <Button type="primary" loading={action.busy} disabled={!sample.trim() || !version.trim()} onClick={() => action.run(async () => {
        setCheck(undefined);
        setCheck(await verifyVersionSample(protocolId, version.trim(), sample, rule));
      })}>验证兼容性</Button>
      {action.error && <Alert showIcon type="error" message={action.error} />}
      {result && <Alert showIcon type={result.compatible ? 'success' : 'warning'} message={result.compatible ? '版本验证通过' : '版本验证未通过'}
        description={result.compatible ? result.fields.map((field) => field.fieldName).join('、') : result.errors.join('；')} />}
      {check?.preview && <div><strong>转换后的目标结构</strong><pre className="governance-code">{JSON.stringify(check.preview.target, null, 2)}</pre></div>}
    </div>
  </Drawer>;
}
