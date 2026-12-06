import { LIST_PAGINATION } from '@/config/pagination';
import AdvancedConfig from '@/components/AdvancedConfig';
import HelpHint, { fieldHelp } from '@/components/HelpHint';
import { cloudBase, downloadArtifact, edgeBase, listEngineOptions, readPackage, uploadPackage, type CloudTask, type EdgeConfig } from '@/services/cloud-edge';
import { deleteData, getData, postData, putData, type Id } from '@/services/protocol';
import { listCredentialOptions, listKeyOptions, type ClientCredential, type SecurityKey } from '@/services/security';
import { useAccess, useModel } from '@umijs/max';
import { Alert, Button, Drawer, Form, Input, InputNumber, Modal, Select, Space, Switch, Tag, Typography } from 'antd';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ConfirmDelete, GovernanceCellText, GovernanceMoreActions, GovernanceTable, useLoad, usePanelAction } from '../operations/governance/shared';
import EdgeConnectionCheck from './EdgeConnectionCheck';

function newEdgeId(prefix: string) {
  // getRandomValues also works when the intranet is accessed directly over HTTP.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return prefix + '-' + Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export default function EdgeAccessTab({ tasks, configs, taskId, agentId, createRequested, loading, onChanged, onCloseRoute }: {
  tasks: CloudTask[]; configs: EdgeConfig[]; taskId?: Id; agentId?: Id; createRequested: boolean;
  loading: boolean; onChanged: () => void; onCloseRoute: () => void;
}) {
  const access = useAccess(); const { initialState } = useModel('@@initialState');
  const hosted = useLoad(readPackage); const action = usePanelAction(onChanged);
  const [edit, setEdit] = useState<EdgeConfig | null>(); const [uploading, setUploading] = useState(false); const [file, setFile] = useState<File>();
  const [deleting, setDeleting] = useState<EdgeConfig>();
  const [page, setPage] = useState(1); const [size, setSize] = useState<number>(LIST_PAGINATION.single.pageSize);
  const [preview, setPreview] = useState<{ yaml: string; check?: Id }>();
  const editor = edit !== undefined ? edit : agentId ? configs.find((config) => String(config.id) === String(agentId))
    : (taskId || createRequested) ? null : undefined;
  const closeEditor = () => { setEdit(undefined); if (taskId || agentId || createRequested) onCloseRoute(); };
  const canEdit = (row: EdgeConfig) => access.canAdmin || String(row.createUserId) === String(initialState?.currentUser?.userid);
  const visiblePage = Math.min(page, Math.max(1, Math.ceil(configs.length / size)));
  return <div className="edge-access-content">
    <GovernanceTable<EdgeConfig> minTableWidth={1020} rows={configs.slice((visiblePage - 1) * size, visiblePage * size)} total={configs.length} page={visiblePage} pageSize={size} onPage={(p, s) => { setPage(s === size ? p : 1); setSize(s); }} loading={loading}
        error={action.error} onRetry={onChanged} toolbar={<div className="edge-access-tools">
          <Button type="primary" onClick={() => setEdit(null)}>新建边缘配置</Button>
          <Space>
            <Button onClick={() => { setFile(undefined); setUploading(true); }} loading={hosted.loading}>Edge Agent 发行包管理</Button>
            <Tag color={hosted.error ? 'error' : hosted.data ? 'success' : undefined}>
              {hosted.error ? '读取失败' : hosted.loading ? '读取中' : hosted.data ? '已托管' : '未上传'}
            </Tag>
          </Space>
        </div>} columns={[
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
    {uploading && <Modal open title="Edge Agent 发行包管理" okText={hosted.data ? '上传并替换' : '上传并托管'} cancelText="关闭" onCancel={() => setUploading(false)}
      confirmLoading={action.busy} okButtonProps={{ disabled: !file }} footer={access.canAdmin ? undefined : <Button onClick={() => setUploading(false)}>关闭</Button>} onOk={() => action.run(async () => {
      if (!file) throw new Error('请选择 tar.gz 或 zip 发行包'); await uploadPackage(file); hosted.reload(); setUploading(false); setFile(undefined);
    })}>
      {hosted.data && <Space direction="vertical" className="edge-package-info"><strong>SeaTunnel Edge Agent {hosted.data.version}</strong>
        <span>{hosted.data.fileName} · {(hosted.data.fileSize / 1024 / 1024).toFixed(2)} MB</span>
        <Typography.Text copyable={{ text: hosted.data.sha256 }}>SHA-256：{hosted.data.sha256}</Typography.Text>
        <Button onClick={() => action.run(() => downloadArtifact(edgeBase + '/package/download', hosted.data!.fileName))}>下载 Edge Agent 部署包</Button>
      </Space>}
      {!hosted.data && !hosted.error && <p>尚未托管发行包。</p>}
      {hosted.error && <Alert type="error" message={hosted.error} action={<Button onClick={hosted.reload}>重试</Button>} />}
      {access.canAdmin && <div className="mt-3">
        <input aria-label="选择 Edge Agent 部署包" type="file" accept=".tar.gz,.zip" onChange={(e) => setFile(e.target.files?.[0])} />
        <HelpHint topic="Edge Agent 部署包">3.0.0 发行包须包含 bin/seatunnel-edge-agent.sh 与 Agent JAR，最大 500MB。</HelpHint>
      </div>}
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
  const credentialKey = (id?: Id) => {
    const defaultKey = credentials.find((c) => String(c.id) === String(id))?.encryptionKeyId;
    return keys.find((k) => String(k.id) === String(defaultKey))?.id ?? null;
  };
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
    : { cloudEdgeTaskId: taskId, inputPaths: [''], manualConnection: !taskId, packetMode: 'PACKET', deliveryGuarantee: 'BEST_EFFORT', walSqlitePath: 'data/wal.db', agentId: newEdgeId('agent'), inputId: newEdgeId('input') }, []);
  useEffect(() => {
    let live = true;
    Promise.all([listKeyOptions(), listCredentialOptions()]).then(([k, c]) => {
      if (!live) return;
      const availableKeys = (k || []).filter((v) => v.algorithm === 'AES-256-GCM');
      const availableCredentials = c || [];
      setKeys(availableKeys);
      setCredentials(availableCredentials);
      if (!row && !legacy && !form.getFieldValue('clientAuthId')) {
        // 没有专门的默认凭证标记，优先用已关联可用加密密钥的授权凭证。
        const keyFor = (credential: ClientCredential) => availableKeys.find((key) => String(key.id) === String(credential.encryptionKeyId));
        const credential = availableCredentials.find((item) => keyFor(item)) ?? availableCredentials[0];
        if (credential) form.setFieldsValue({ clientAuthId: credential.id, encryptionKeyId: keyFor(credential)?.id ?? null });
      }
    }).catch((error) => { if (live) action.setError(String(error)); });
    return () => { live = false; };
  }, []);
  useEffect(() => {
    if (!row && !legacy && engines.data?.length === 1 && !form.getFieldValue('clientId')) {
      form.setFieldValue('clientId', engines.data[0].value);
    }
  }, [engines.data, form, legacy, row]);
  useEffect(() => {
    if (legacy || !clusterId) return;
    const unchanged = String(row?.clientId) === String(clusterId);
    let live = true;
    worker.current = undefined;
    Promise.all([
      getData<{ host: string; role: string }[]>(`/api/v1/devops/client/${clusterId}/nodes`),
      unchanged ? Promise.resolve(row?.port) : getData<number>(`${cloudBase}/recommend-port?clientId=${clusterId}`),
    ]).then(([nodes, port]) => {
      if (!live) return;
      const workers = [...new Set((nodes || []).filter((node) => ['WORKER', 'MASTER_AND_WORKER'].includes(node.role?.toUpperCase())).map((node) => node.host))];
      const hosts = [...new Set((nodes || []).map((node) => node.host))];
      worker.current = workers.length === 1 ? workers[0] : hosts.length === 1 ? hosts[0] : undefined;
      if (!unchanged) {
        const effectivePort = form.isFieldTouched('port') ? form.getFieldValue('port') : port;
        form.setFieldValue('port', effectivePort);
        updateEndpoint(effectivePort);
      }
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
      <Form.Item name="name" label="边缘配置名称" tooltip={fieldHelp('给这台边缘采集设备起一个便于识别的名称，如“机房日志节点-01”。', '边缘配置名称')}
        rules={[{ required: true, message: '请输入边缘配置名称' }]}><Input maxLength={128} showCount /></Form.Item>
      {legacy ? <>
        <Form.Item name="cloudEdgeTaskId" label="关联云边协同任务" tooltip={fieldHelp('继承既有任务的 endpoint、Token 与 AES 密钥。', '关联云边协同任务')} rules={[{ required: !manual }]}><Select disabled={manual} options={tasks.map((t) => ({ value: t.id, label: t.name }))} /></Form.Item>
        {!manual && task && <Space direction="vertical"><span>接入地址 {task.endpoint}</span><span>安全模式 {task.encryptionKeyId ? 'Token + AES-256-GCM' : 'Token'} · {task.packetMode}</span></Space>}
      </> : <>
        <Form.Item name="manualConnection" hidden valuePropName="checked"><Switch /></Form.Item>
        <div className="edge-receiver-fields">
          <Form.Item name="clientId" label="接收引擎集群" tooltip={fieldHelp('选择接收这台边缘设备数据的中心 SeaTunnel 引擎。', '接收引擎集群')}
            rules={[{ required: true }]}><Select loading={engines.loading} options={engines.data || []}
              onChange={() => form.setFields([{ name: 'port', touched: false }])} /></Form.Item>
          <Form.Item name="port" label="监听端口" tooltip={fieldHelp('中心引擎用这个端口接收数据，系统会推荐一个可用端口。', '监听端口')}
            rules={[{ required: true }]}><InputNumber min={1} max={65535} onChange={(value) => updateEndpoint(value ?? undefined)} /></Form.Item>
        </div>
        {engines.error && <Alert type="error" message={engines.error} action={<Button onClick={engines.reload}>重试</Button>} />}
      </>}
      {manual && <>
        <Form.Item name="endpoint" label="对外地址 endpoint" tooltip={fieldHelp('系统会根据集群和端口推荐地址。若边缘端经公网或 NAT 访问，可改为边缘设备能连通的 IP:端口。', '对外地址 endpoint')}
          rules={[{ required: true }]}><Input placeholder="worker.example:9999" /></Form.Item>
        <Form.Item name="clientAuthId" label="采集端凭证（Auth Token）" tooltip={fieldHelp('边缘端连接时出示这个令牌，只有获授权的设备才能接入。凭证关联的 AES-256-GCM 密钥会自动带入。', '采集端凭证（Auth Token）')}
          rules={[{ required: true }]}><Select options={credentials.map((c) => ({ value: c.id, label: c.name }))}
            onChange={(id) => form.setFieldValue('encryptionKeyId', packet === 'RAW' ? null : credentialKey(id))} /></Form.Item>
      </>}
      <Form.Item label="边缘采集路径（input.paths）" required tooltip={fieldHelp('填写边缘设备上要采集的日志或文本文件绝对路径，支持通配符，例如 /mnt/lc/seatunnel-web/seatunnel-web-logs/*.log。', '边缘采集路径（input.paths）')}>
      <Form.List name="inputPaths" rules={[{ validator: async (_, paths) => { if (!paths?.length) throw new Error('请至少添加一个采集路径'); } }]}>{(fields, { add, remove }, { errors }) => <>
        {fields.map((field) => <Space key={field.key} className="edge-input-path" align="baseline"><Form.Item name={field.name} rules={[{ required: true, whitespace: true, message: '请输入边缘终端本地文件路径' }]}><Input aria-label={`采集路径 ${field.name + 1}`} placeholder="/var/log/app/*.log" maxLength={2048} /></Form.Item><Button onClick={() => remove(field.name)}>移除</Button></Space>)}
        <Form.ErrorList errors={errors} /><Button onClick={() => add('')}>添加采集路径</Button>
      </>}</Form.List></Form.Item>
      <AdvancedConfig open={advanced} onOpenChange={setAdvanced}>
        {legacy && <Form.Item name="manualConnection" label="手动指定接入参数" valuePropName="checked" tooltip={fieldHelp('外部独立部署云端作业时，可手动选择地址、凭证与密钥。', '手动指定接入参数')}><Switch /></Form.Item>}
        {manual && <>
          <Form.Item name="packetMode" label="帧格式" tooltip={fieldHelp('默认 PACKET 支持数据包校验和 AES-256-GCM 加密。只有调试纯明文文本时才选 RAW。', '帧格式')}>
            <Select options={['PACKET', 'RAW'].map((value) => ({ value, label: value }))}
              onChange={(value) => form.setFieldValue('encryptionKeyId', value === 'RAW' ? null : credentialKey(form.getFieldValue('clientAuthId')))} />
          </Form.Item>
          <Form.Item name="encryptionKeyId" label="传输加密密钥" tooltip={fieldHelp('把边缘到云端的网络传输内容加密。默认跟随上方凭证，一般不必修改。', '传输加密密钥')}>
            <Select allowClear disabled={packet === 'RAW'} options={keys.map((k) => ({ value: k.id, label: k.name }))} />
          </Form.Item>
        </>}
        <Form.Item name="deliveryGuarantee" label="离线缓存模式" tooltip={fieldHelp('有缓存时，暂时发不出的数据先保存在边缘设备，恢复后再重试。极简模式不写盘，发送失败的数据会丢弃。', '离线缓存模式')}><Select options={[{ value: 'BEST_EFFORT', label: 'WAL 离线缓存（BEST_EFFORT）' }, { value: 'NON', label: '极简低功耗（NON）' }]} /></Form.Item>
        <Form.Item name="agentId" label="Agent 标识" tooltip={fieldHelp('这台采集程序的编号，同一设备重启或升级时请保持不变。', 'Agent 标识')}><Input maxLength={128} /></Form.Item>
        <Form.Item name="inputId" label="Input 标识" tooltip={fieldHelp('这组采集文件的编号，Agent 用它记住读到哪里。重启时与缓存文件一起保留。', 'Input 标识')}><Input maxLength={128} /></Form.Item>
        {delivery === 'BEST_EFFORT' && <Form.Item name="walSqlitePath" label="WAL 缓存路径" tooltip={fieldHelp('边缘设备保存读取进度和未发数据的位置。要选 Agent 有写权限的路径。', 'WAL 缓存路径')}><Input maxLength={512} /></Form.Item>}
        <Form.Item name="max-attempts" label="最大重试次数" tooltip={fieldHelp('发送一批数据失败后最多重试几次。留空使用 Agent 默认设置。', '最大重试次数')}><InputNumber min={1} /></Form.Item>
        <Form.Item name="backoff-ms" label="初始退避（毫秒）" tooltip={fieldHelp('第一次失败后，等待多久才再次尝试发送。', '初始退避（毫秒）')}><InputNumber min={1} /></Form.Item>
        <Form.Item name="backoff-max-ms" label="最大退避（毫秒）" tooltip={fieldHelp('连续失败时等待时间会延长，最长不超过填写的时间。', '最大退避（毫秒）')}><InputNumber min={1} /></Form.Item>
        <Form.Item name="remark" label="备注" tooltip={fieldHelp('可记录设备位置或用途，不会写进发给 Agent 的配置。', '备注')}><Input.TextArea maxLength={512} showCount /></Form.Item>
      </AdvancedConfig>
      {action.error && <Alert role="alert" type="error" showIcon message={action.error} />}
    </Form><section className="edge-yaml-preview"><strong>config/agent.yaml</strong>{previewError && <Alert type="error" message={previewError} />}<pre className="governance-code">{yaml}</pre></section></div>
  </Modal>;
}
