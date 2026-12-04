import AdvancedConfig from '@/components/AdvancedConfig';
import { cloudBase, downloadArtifact, edgeBase, listEngineOptions, readPackage, uploadPackage, type CloudTask, type EdgeConfig } from '@/services/cloud-edge';
import { deleteData, getData, postData, putData, type Id } from '@/services/protocol';
import { listCredentialOptions, listKeyOptions, type ClientCredential, type SecurityKey } from '@/services/security';
import { useAccess, useModel } from '@umijs/max';
import { Alert, Button, Drawer, Form, Input, InputNumber, Modal, Select, Space, Switch, Typography } from 'antd';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ConfirmDelete, GovernanceCellText, GovernanceMoreActions, GovernanceTable, useLoad, usePanelAction } from '../operations/governance/shared';
import EdgeConnectionCheck from './EdgeConnectionCheck';

export default function EdgeAccessTab({ tasks, configs, taskId, agentId, createRequested, loading, onChanged, onCloseRoute }: {
  tasks: CloudTask[]; configs: EdgeConfig[]; taskId?: Id; agentId?: Id; createRequested: boolean;
  loading: boolean; onChanged: () => void; onCloseRoute: () => void;
}) {
  const access = useAccess(); const { initialState } = useModel('@@initialState');
  const hosted = useLoad(readPackage); const action = usePanelAction(onChanged);
  const [edit, setEdit] = useState<EdgeConfig | null>(); const [uploading, setUploading] = useState(false); const [file, setFile] = useState<File>();
  const [deleting, setDeleting] = useState<EdgeConfig>();
  const [page, setPage] = useState(1); const [size, setSize] = useState(10);
  const [preview, setPreview] = useState<{ yaml: string; check?: Id }>();
  const editor = edit !== undefined ? edit : agentId ? configs.find((config) => String(config.id) === String(agentId))
    : (taskId || createRequested) ? null : undefined;
  const closeEditor = () => { setEdit(undefined); if (taskId || agentId || createRequested) onCloseRoute(); };
  const canEdit = (row: EdgeConfig) => access.canAdmin || String(row.createUserId) === String(initialState?.currentUser?.userid);
  return <div className="edge-access-content">
    <section className="edge-package-bar">
      {hosted.data ? <Space wrap><strong>SeaTunnel Edge Agent {hosted.data.version}</strong><span>{hosted.data.fileName}</span><span>{(hosted.data.fileSize / 1024 / 1024).toFixed(2)} MB</span>
        <Typography.Text copyable={{ text: hosted.data.sha256 }}>SHA-256：{hosted.data.sha256}</Typography.Text>
        <Button onClick={() => action.run(() => downloadArtifact(edgeBase + '/package/download', hosted.data!.fileName))}>下载 Edge Agent 部署包</Button></Space>
        : <span>可直接下载 agent.yaml，上传部署包后支持一键打包下载。</span>}
      {access.canAdmin && <Button onClick={() => setUploading(true)}>上传/替换部署包</Button>}
      {hosted.error && <Alert type="error" message={hosted.error} action={<Button onClick={hosted.reload}>重试</Button>} />}
    </section>
    <GovernanceTable<EdgeConfig> minTableWidth={1020} rows={configs.slice((page - 1) * size, page * size)} total={configs.length} page={page} pageSize={size} onPage={(p, s) => { setPage(s === size ? p : 1); setSize(s); }} loading={loading}
        error={action.error} onRetry={onChanged} toolbar={<Button type="primary" onClick={() => setEdit(null)}>新建边缘配置</Button>} columns={[
          { title: '配置名称', dataIndex: 'name', width: '19%', render: (value) => <GovernanceCellText>{value}</GovernanceCellText> },
          { title: '关联云边任务', width: '19%', render: (_, row) => <GovernanceCellText>{tasks.filter((t) => String(t.edgeAgentConfigId) === String(row.id) || String(t.id) === String(row.cloudEdgeTaskId)).map((t) => t.name).join('、') || '—'}</GovernanceCellText> },
          { title: '接入地址', dataIndex: 'endpoint', width: '19%', render: (value) => <GovernanceCellText>{value}</GovernanceCellText> },
          { title: '采集路径', width: '25%', render: (_, row) => <GovernanceCellText>{JSON.parse(row.inputPathsJson).join('、')}</GovernanceCellText> },
          { title: '离线缓存', width: 112, render: (_, row) => row.deliveryGuarantee === 'NON' ? '极简低功耗' : 'WAL 离线缓存' },
          { title: '安全模式', width: 156, render: (_, row) => row.encryptionKeyId ? 'Token + AES-256-GCM' : 'Token' },
          { title: '更新时间', dataIndex: 'updateTime', width: '18%', render: (value) => <GovernanceCellText>{value || '—'}</GovernanceCellText> },
          { title: '操作', width: 236, fixed: 'right', render: (_, row) => <Space size={0}>
            <Button type="link" onClick={() => action.run(async () => setPreview({
              yaml: await getData<string>(`${edgeBase}/configs/${row.id}/preview`) || '', check: canEdit(row) ? row.id : undefined,
            }))}>查看配置</Button>
            {canEdit(row) && <><Button type="link" onClick={() => action.run(() => downloadArtifact(`${edgeBase}/configs/${row.id}/agent-yaml`, 'agent.yaml'))}>下载 agent.yaml</Button>
              <GovernanceMoreActions items={[
                { key: 'bundle', label: '下载完整部署包', disabled: !hosted.data, onClick: () => action.run(() => downloadArtifact(`${edgeBase}/configs/${row.id}/bundle`, `edge-agent-${row.id}.tar.gz`)) },
                { key: 'edit', label: '编辑', onClick: () => setEdit(row) },
                ...(!row.clientId ? [{ key: 'copy', label: '复制', onClick: () => action.run(() => postData(`${edgeBase}/configs/${row.id}/copy`)) }] : []),
                { key: 'delete', label: '删除', danger: true, onClick: () => setDeleting(row) },
              ]} /></>}
          </Space> },
        ]} />
    {editor !== undefined && <AgentEditor key={editor?.id ?? 'create'} row={editor} tasks={tasks} taskId={taskId} onClose={closeEditor} onSaved={() => { closeEditor(); onChanged(); }} />}
    {deleting && <ConfirmDelete title={'删除边缘配置：' + deleting.name} onClose={() => setDeleting(undefined)}
      onConfirm={async () => { await deleteData(`${edgeBase}/configs/${deleting.id}`); onChanged(); }} />}
    {preview && <Drawer open title="agent.yaml" width={760} onClose={() => setPreview(undefined)}>
      <Space direction="vertical" style={{ width: '100%' }}>
        <pre className="governance-code">{preview.yaml}</pre>
        {preview.check && <EdgeConnectionCheck id={preview.check} />}
      </Space>
    </Drawer>}
    {uploading && <Modal open title="上传 Edge Agent 3.0.0 发行包" okText="上传并托管" cancelText="取消" onCancel={() => setUploading(false)} confirmLoading={action.busy} onOk={() => action.run(async () => {
      if (!file) throw new Error('请选择 tar.gz 或 zip 发行包'); await uploadPackage(file); hosted.reload(); setUploading(false); setFile(undefined);
    })}><p>选择包含 bin/seatunnel-edge-agent.sh 与 Agent JAR 的 3.0.0 发行包，最大 500MB。</p><input aria-label="选择 Edge Agent 部署包" type="file" accept=".tar.gz,.zip" onChange={(e) => setFile(e.target.files?.[0])} />
      {action.error && <Alert type="error" message={action.error} />}</Modal>}
  </div>;
}
function AgentEditor({ row, tasks, taskId, onClose, onSaved }: { row: EdgeConfig | null; tasks: CloudTask[]; taskId?: Id; onClose: () => void; onSaved: () => void }) {
  const [form] = Form.useForm(); const action = usePanelAction(onSaved); const [yaml, setYaml] = useState(''); const [previewError, setPreviewError] = useState('');
  const legacy = !!taskId || (!!row && !row.clientId);
  const [advanced, setAdvanced] = useState(false);
  const [keys, setKeys] = useState<SecurityKey[]>([]); const [credentials, setCredentials] = useState<ClientCredential[]>([]);
  const allValues = Form.useWatch([], form); const manual = Form.useWatch('manualConnection', form); const selected = Form.useWatch('cloudEdgeTaskId', form);
  const packet = Form.useWatch('packetMode', form); const delivery = Form.useWatch('deliveryGuarantee', form);
  const clusterId = Form.useWatch('clientId', form);
  const engines = useLoad(listEngineOptions);
  const lastSuggested = useRef<string>();
  const worker = useRef<string>();
  const updateEndpoint = (port?: number) => {
    const current = form.getFieldValue('endpoint');
    if (current && current !== lastSuggested.current) return;
    const host = worker.current;
    const endpoint = host && port ? `${host.includes(':') && !host.startsWith('[') ? '[' + host + ']' : host}:${port}` : undefined;
    lastSuggested.current = endpoint;
    form.setFieldValue('endpoint', endpoint);
  };
  const task = tasks.find((t) => String(t.id) === String(selected));
  const defaults = useMemo(() => row ? { ...row, inputPaths: JSON.parse(row.inputPathsJson), ...(row.retryOptionsJson ? JSON.parse(row.retryOptionsJson) : {}) }
    : { cloudEdgeTaskId: taskId, inputPaths: [''], manualConnection: !taskId, packetMode: 'PACKET', deliveryGuarantee: 'BEST_EFFORT', walSqlitePath: 'data/wal.db', agentId: 'agent-' + crypto.randomUUID(), inputId: 'input-' + crypto.randomUUID() }, []);
  useEffect(() => { Promise.all([listKeyOptions(), listCredentialOptions()]).then(([k, c]) => { setKeys((k || []).filter((v) => v.algorithm === 'AES-256-GCM')); setCredentials(c || []); }).catch((e) => action.setError(String(e))); }, []);
  useEffect(() => {
    if (legacy || !clusterId) return;
    const unchanged = String(row?.clientId) === String(clusterId);
    let live = true;
    Promise.all([
      getData<{ host: string; role: string }[]>(`/api/v1/devops/client/${clusterId}/nodes`),
      unchanged ? Promise.resolve(row?.port) : getData<number>(`${cloudBase}/recommend-port?clientId=${clusterId}`),
    ]).then(([nodes, port]) => {
      if (!live) return;
      const workers = [...new Set((nodes || []).filter((node) => ['WORKER', 'MASTER_AND_WORKER'].includes(node.role?.toUpperCase())).map((node) => node.host))];
      const hosts = [...new Set((nodes || []).map((node) => node.host))];
      worker.current = workers.length === 1 ? workers[0] : hosts.length === 1 ? hosts[0] : undefined;
      if (!unchanged) { form.setFieldValue('port', port); updateEndpoint(port); }
    }).catch((error) => { if (live) action.setError(String(error)); });
    return () => { live = false; };
  }, [clusterId, legacy]);
  const body = (values: Record<string, any>) => {
    const retry = Object.fromEntries(['max-attempts', 'backoff-ms', 'backoff-max-ms']
      .filter((key) => values[key] != null).map((key) => [key, values[key]]));
    return { ...values, inputPathsJson: JSON.stringify(values.inputPaths), encryptionKeyId: values.encryptionKeyId ?? null,
      retryOptionsJson: Object.keys(retry).length ? JSON.stringify(retry) : null };
  };
  useEffect(() => {
    const connected = allValues?.manualConnection ? allValues.endpoint?.trim() && allValues.clientAuthId : allValues?.cloudEdgeTaskId;
    if (!allValues?.name || !allValues?.inputPaths?.every((p: string) => p?.trim()) || !allValues.inputPaths.length || !connected || (!legacy && !allValues.port)) {
      setYaml('填写配置名称、采集路径与接入参数后生成 agent.yaml。'); setPreviewError(''); return;
    }
    let live = true; const timer = setTimeout(() => postData<string>(edgeBase + '/preview', body(allValues)).then((value) => { if (live) { setYaml(value || ''); setPreviewError(''); } })
      .catch((e) => { if (live) setPreviewError(e instanceof Error ? e.message : '无法生成预览'); }), 300);
    return () => { live = false; clearTimeout(timer); };
  }, [allValues]);
  return <Modal open width={1180} title={row ? '编辑边缘配置' : '新建边缘配置'} onCancel={onClose} okText="保存边缘配置" cancelText="取消" confirmLoading={action.busy} onOk={() => form.submit()}>
    <div className="edge-config-editor"><Form form={form} layout="vertical" initialValues={defaults} onFinish={(values) => action.run(() => row ? putData(`${edgeBase}/configs/${row.id}`, body(values)) : postData(edgeBase + '/configs', body(values)))}>
      <Form.Item name="name" label="边缘配置名称" rules={[{ required: true, message: '请输入边缘配置名称' }]}><Input maxLength={128} showCount /></Form.Item>
      {legacy ? <>
        <Form.Item name="cloudEdgeTaskId" label="关联云边协同任务" tooltip="继承既有任务的 endpoint、Token 与 AES 密钥。" rules={[{ required: !manual }]}><Select disabled={manual} options={tasks.map((t) => ({ value: t.id, label: t.name }))} /></Form.Item>
        {!manual && task && <Space direction="vertical"><span>接入地址 {task.endpoint}</span><span>安全模式 {task.encryptionKeyId ? 'Token + AES-256-GCM' : 'Token'} · {task.packetMode}</span></Space>}
      </> : <>
        <Form.Item name="manualConnection" hidden valuePropName="checked"><Switch /></Form.Item>
        <Form.Item name="clientId" label="接收引擎集群" rules={[{ required: true }]}><Select loading={engines.loading} options={engines.data || []} /></Form.Item>
        {engines.error && <Alert type="error" message={engines.error} action={<Button onClick={engines.reload}>重试</Button>} />}
        <Form.Item name="port" label="监听端口" rules={[{ required: true }]}><InputNumber min={1} max={65535} onChange={(value) => updateEndpoint(value ?? undefined)} /></Form.Item>
      </>}
      {manual && <><Form.Item name="endpoint" label="对外地址 endpoint" rules={[{ required: true }]}><Input placeholder="worker.example:9999" /></Form.Item>
        <Form.Item name="clientAuthId" label="采集端凭证" rules={[{ required: true }]}><Select options={credentials.map((c) => ({ value: c.id, label: c.name }))} onChange={(id) => {
          const defaultKeyId = credentials.find((c) => c.id === id)?.encryptionKeyId;
          const key = keys.find((k) => String(k.id) === String(defaultKeyId));
          form.setFieldValue('encryptionKeyId', packet === 'RAW' ? null : key?.id ?? null);
        }} /></Form.Item>
        <Form.Item name="packetMode" label="帧格式"><Select options={['PACKET','RAW'].map((value) => ({ value, label: value }))} onChange={(value) => { if (value === 'RAW') form.setFieldValue('encryptionKeyId', null); }} /></Form.Item>
        <Form.Item name="encryptionKeyId" label="传输加密密钥"><Select allowClear disabled={packet === 'RAW'} options={keys.map((k) => ({ value: k.id, label: k.name }))} /></Form.Item></>}
      <Form.List name="inputPaths" rules={[{ validator: async (_, paths) => { if (!paths?.length) throw new Error('请至少添加一个采集路径'); } }]}>{(fields, { add, remove }, { errors }) => <>
        <label>边缘采集路径 input.paths</label>{fields.map((field) => <Space key={field.key} className="edge-input-path" align="baseline"><Form.Item name={field.name} rules={[{ required: true, whitespace: true, message: '请输入边缘终端本地文件路径' }]}><Input aria-label={`采集路径 ${field.name + 1}`} placeholder="/var/log/app/*.log" maxLength={2048} /></Form.Item><Button onClick={() => remove(field.name)}>移除</Button></Space>)}
        <Form.ErrorList errors={errors} /><Button onClick={() => add('')}>添加采集路径</Button>
      </>}</Form.List>
      <AdvancedConfig open={advanced} onOpenChange={setAdvanced}>
        {legacy && <Form.Item name="manualConnection" label="手动指定接入参数" valuePropName="checked" tooltip="外部独立部署云端作业时，可手动选择地址、凭证与密钥。"><Switch /></Form.Item>}
        <Form.Item name="deliveryGuarantee" label="离线缓存与可靠性" tooltip="BEST_EFFORT 使用 SQLite WAL 离线缓存并重试；NON 不写盘，失败记录丢弃，资源占用最低。"><Select options={[{ value: 'BEST_EFFORT', label: 'WAL 离线缓存（BEST_EFFORT）' }, { value: 'NON', label: '极简低功耗（NON）' }]} /></Form.Item>
        <Form.Item name="agentId" label="Agent 标识" tooltip="标识边缘 Agent 实例，同一设备重启或升级时请保留。"><Input maxLength={128} /></Form.Item>
        <Form.Item name="inputId" label="Input 标识" tooltip="标识采集输入，用于恢复读取位点；重启时与 WAL 数据库一起保留。"><Input maxLength={128} /></Form.Item>
        {delivery === 'BEST_EFFORT' && <Form.Item name="walSqlitePath" label="WAL 缓存路径"><Input maxLength={512} /></Form.Item>}
        <Form.Item name="max-attempts" label="最大重试次数" tooltip="留空使用 Agent 内置退避策略。"><InputNumber min={1} /></Form.Item>
        <Form.Item name="backoff-ms" label="初始退避（毫秒）"><InputNumber min={1} /></Form.Item>
        <Form.Item name="backoff-max-ms" label="最大退避（毫秒）"><InputNumber min={1} /></Form.Item>
        <Form.Item name="remark" label="备注"><Input.TextArea maxLength={512} showCount /></Form.Item>
      </AdvancedConfig>
      {action.error && <Alert role="alert" type="error" showIcon message={action.error} />}
    </Form><section className="edge-yaml-preview"><strong>config/agent.yaml</strong>{previewError && <Alert type="error" message={previewError} />}<pre className="governance-code">{yaml}</pre></section></div>
  </Modal>;
}
