import { LIST_PAGINATION } from '@/config/pagination';
import AdvancedConfig from '@/components/AdvancedConfig';
import HelpHint, { fieldHelp } from '@/components/HelpHint';
import { cloudBase, downloadArtifact, edgeBase, listEngineOptions, readPackage, uploadPackage, type CloudTask, type EdgeConfig } from '@/services/cloud-edge';
import { deleteData, getData, postData, putData, type Id } from '@/services/protocol';
import { listCredentialOptions, listKeyOptions, type ClientCredential, type SecurityKey } from '@/services/security';
import { history, useAccess, useModel } from '@umijs/max';
import { Alert, Button, Collapse, Descriptions, Drawer, Form, Input, InputNumber, Modal, Select, Space, Switch, Tag, Typography } from 'antd';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ConfirmDelete, errorMessage, GovernanceCellText, GovernanceMoreActions, GovernanceStatus, GovernanceTable, useLoad, usePanelAction } from '../operations/governance/shared';
import EdgeConnectionCheck from './EdgeConnectionCheck';

function newEdgeId(prefix: string) {
  // getRandomValues also works when the intranet is accessed directly over HTTP.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return prefix + '-' + Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}


const workspace = '/sync/cloud-edge';

type DownloadState = { path: string; tone: 'info' | 'success' | 'error'; message: string };

export default function EdgeAccessTab({ tasks, configs, taskId, agentId, deployId, createRequested, loading, onChanged, onPollTasks, onCloseRoute }: {
  tasks: CloudTask[]; configs: EdgeConfig[]; taskId?: Id; agentId?: Id; deployId?: Id; createRequested: boolean;
  loading: boolean; onChanged: () => void; onPollTasks: () => void; onCloseRoute: () => void;
}) {
  const access = useAccess(); const { initialState } = useModel('@@initialState');
  const hosted = useLoad(readPackage); const action = usePanelAction(onChanged);
  const upload = usePanelAction(hosted.reload);
  const [edit, setEdit] = useState<EdgeConfig | null>();
  const [uploading, setUploading] = useState(false);
  const [file, setFile] = useState<File>();
  const [deleting, setDeleting] = useState<EdgeConfig>();
  const [keyword, setKeyword] = useState('');
  const [page, setPage] = useState(1); const [size, setSize] = useState<number>(LIST_PAGINATION.single.pageSize);
  const [transfer, setTransfer] = useState<DownloadState>();
  const downloadBusy = useRef(false);
  const editor = edit !== undefined ? edit : agentId ? configs.find((config) => String(config.id) === String(agentId))
    : (taskId || createRequested) ? null : undefined;
  const selected = deployId ? configs.find((item) => String(item.id) === String(deployId)) : undefined;
  const closeEditor = () => { setEdit(undefined); if (taskId || agentId || createRequested) onCloseRoute(); };
  const canEdit = (row: EdgeConfig) => access.canAdmin || String(row.createUserId) === String(initialState?.currentUser?.userid);
  const linked = (row: EdgeConfig) => tasks.find((t) => String(t.edgeAgentConfigId) === String(row.id) || String(t.id) === String(row.cloudEdgeTaskId));
  const selectedTask = selected ? linked(selected) : undefined;
  useEffect(() => {
    if (selectedTask?.status !== 'STARTING') return;
    const timer = setInterval(() => { if (!document.hidden) onPollTasks(); }, 4000);
    return () => clearInterval(timer);
  }, [onPollTasks, selectedTask?.status]);
  const shown = configs.filter((row) => !keyword.trim() || [row.name, row.endpoint].some((value) => value?.toLowerCase().includes(keyword.trim().toLowerCase())));
  const pageNo = Math.min(page, Math.max(1, Math.ceil(shown.length / size)));
  const showDeploy = (row: EdgeConfig) => { setTransfer(undefined); history.push(workspace + '?deploy=' + row.id); };
  const pathFor = (row: EdgeConfig, kind: 'bundle' | 'agent-yaml') => edgeBase + '/configs/' + row.id + '/' + kind;
  const download = async (path: string, filename: string) => {
    if (downloadBusy.current) return;
    downloadBusy.current = true;
    setTransfer({ path, tone: 'info', message: '正在准备下载…' });
    try {
      await downloadArtifact(path, filename);
      setTransfer({ path, tone: 'success', message: '已交给浏览器下载，可在下载列表查看进度。' });
    } catch (reason) {
      setTransfer({ path, tone: 'error', message: errorMessage(reason) });
    } finally { downloadBusy.current = false; }
  };
  const startBundle = (row: EdgeConfig) => download(pathFor(row, 'bundle'), `edge-agent-${row.id}.tar.gz`);
  const startYaml = (row: EdgeConfig) => download(pathFor(row, 'agent-yaml'), 'agent.yaml');
  const releasePath = edgeBase + '/package/download';
  const feedback = (state?: DownloadState) => state && <Alert showIcon type={state.tone}
    message={state.message} role={state.tone === 'error' ? 'alert' : 'status'} />;
  const pending = (path: string) => transfer?.tone === 'info' && transfer.path === path;
  const closeDeploy = () => { setTransfer(undefined); onCloseRoute(); };
  return <div className="edge-access-content">
    <GovernanceTable<EdgeConfig> minTableWidth={910} rows={shown.slice((pageNo - 1) * size, pageNo * size)} total={shown.length}
      page={pageNo} pageSize={size} onPage={(p, n) => { setPage(n === size ? p : 1); setSize(n); }} loading={loading}
      error={action.error} onRetry={onChanged}
      afterToolbar={!selected && !uploading ? feedback(transfer) : undefined}
      toolbar={<div className="edge-access-tools">
        <Space wrap>
          <Input.Search aria-label="搜索边缘配置" placeholder="配置名称或接入地址" value={keyword}
            onChange={(event) => { setKeyword(event.target.value); setPage(1); }} />
          <Button type="primary" onClick={() => setEdit(null)}>新建边缘配置</Button>
        </Space>
        <Space>
          <Button onClick={() => { setTransfer(undefined); upload.setError(''); setFile(undefined); setUploading(true); }}
            loading={hosted.loading}>Edge Agent 发行包管理</Button>
          <Tag color={hosted.error ? 'error' : hosted.data ? 'success' : undefined}>
            {hosted.error ? '读取失败' : hosted.loading ? '读取中' : hosted.data ? '已托管' : '未上传'}
          </Tag>
        </Space>
      </div>} columns={[
        { title: '配置名称', dataIndex: 'name', width: '25%', render: (value) => <GovernanceCellText>{value}</GovernanceCellText> },
        { title: '接入地址', dataIndex: 'endpoint', width: '21%', render: (value) => <GovernanceCellText>{value}</GovernanceCellText> },
        { title: '采集路径', width: '32%', render: (_, row) => <GovernanceCellText>{JSON.parse(row.inputPathsJson).join('、')}</GovernanceCellText> },
        { title: '关联云边任务', width: '22%', render: (_, row) => {
          const task = linked(row);
          return task ? <Button className="edge-ellipsized-link" type="link" title={task.name}
            onClick={() => history.push(workspace + '?tab=tasks&focusTask=' + task.id)}>{task.name}</Button>
            : <span className="edge-muted">未关联任务</span>;
        } },
        { title: '任务状态', width: 90, render: (_, row) => linked(row) ? <GovernanceStatus status={linked(row)!.status} /> : '—' },
        { title: '操作', width: 244, fixed: 'right', render: (_, row) => <Space size={4}>
          <Button type="link" onClick={() => showDeploy(row)}>查看部署</Button>
          {canEdit(row) && <>
            <Button type="primary" size="small" loading={pending(pathFor(row, 'bundle'))} onClick={() => startBundle(row)}>下载部署包</Button>
            <GovernanceMoreActions items={[
              { key: 'yaml', label: '仅下载 agent.yaml', onClick: () => startYaml(row) },
              { key: 'edit', label: '编辑', onClick: () => setEdit(row) },
              ...(!row.clientId ? [{ key: 'copy', label: '复制', onClick: () => action.run(() => postData(`${edgeBase}/configs/${row.id}/copy`)) }] : []),
              { key: 'delete', label: '删除', danger: true, onClick: () => setDeleting(row) },
            ]} />
          </>}
        </Space> },
      ]} />
    {editor !== undefined && <AgentEditor key={editor?.id ?? 'create'} row={editor} tasks={tasks} taskId={taskId} onClose={closeEditor}
      onSaved={(saved) => {
        setEdit(undefined); onChanged();
        if (!editor && !taskId && saved?.clientId) showDeploy(saved);
        else closeEditor();
      }} />}
    {deleting && <ConfirmDelete title={'删除边缘配置：' + deleting.name} onClose={() => setDeleting(undefined)}
      onConfirm={async () => { await deleteData(`${edgeBase}/configs/${deleting.id}`); onChanged(); }} />}
    {selected && <EdgeDeploymentDrawer key={selected.id} row={selected} task={selectedTask} editable={!!canEdit(selected)}
      hosted={!!hosted.data} onClose={closeDeploy} feedback={feedback(transfer)}
      bundleBusy={pending(pathFor(selected, 'bundle'))} yamlBusy={pending(pathFor(selected, 'agent-yaml'))}
      onBundle={() => startBundle(selected)} onYaml={() => startYaml(selected)} />}
    {uploading && <Modal open title="Edge Agent 发行包管理" okText={hosted.data ? '上传并替换' : '上传并托管'} cancelText="关闭"
      onCancel={() => { setTransfer(undefined); setUploading(false); }} confirmLoading={upload.busy}
      okButtonProps={{ disabled: !file }} footer={access.canAdmin ? undefined : <Button onClick={() => setUploading(false)}>关闭</Button>}
      onOk={() => upload.run(async () => {
        if (!file) throw new Error('请选择 tar.gz 或 zip 发行包');
        await uploadPackage(file); setUploading(false); setFile(undefined);
      })}>
      {hosted.data && <Space direction="vertical" className="edge-package-info"><strong>SeaTunnel Edge Agent {hosted.data.version}</strong>
        <span>{hosted.data.fileName} · {(hosted.data.fileSize / 1024 / 1024).toFixed(2)} MB</span>
        <Typography.Text copyable={{ text: hosted.data.sha256 }}>SHA-256：{hosted.data.sha256}</Typography.Text>
        <Button loading={pending(releasePath)} onClick={() => download(releasePath, hosted.data!.fileName)}>下载标准发行包</Button>
      </Space>}
      {!hosted.data && !hosted.error && <p>尚未托管发行包。</p>}
      {hosted.error && <Alert type="error" message={hosted.error} action={<Button onClick={hosted.reload}>重试</Button>} />}
      {access.canAdmin && <div className="mt-3">
        <input aria-label="选择 Edge Agent 部署包" type="file" accept=".tar.gz,.zip" onChange={(e) => setFile(e.target.files?.[0])} />
        <HelpHint topic="Edge Agent 部署包">仅上传 3.0.0 标准发行包，须包含 bin/seatunnel-edge-agent.sh 与 Agent JAR，最大 500MB。不要上传带凭据的部署包。</HelpHint>
      </div>}
      {upload.error && <Alert type="error" message={upload.error} />}
      {feedback(transfer?.path === releasePath ? transfer : undefined)}
    </Modal>}
  </div>;
}

function EdgeDeploymentDrawer({ row, task, editable, hosted, onClose, onBundle, onYaml, bundleBusy, yamlBusy, feedback }: {
  row: EdgeConfig; task?: CloudTask; editable: boolean; hosted: boolean; onClose: () => void;
  onBundle: () => void; onYaml: () => void; feedback?: ReactNode; bundleBusy: boolean; yamlBusy: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const read = useCallback(() => expanded ? getData<string>(`${edgeBase}/configs/${row.id}/preview`) : Promise.resolve(undefined), [expanded, row.id]);
  const yaml = useLoad(read);
  const taskLink = task ? workspace + '?tab=tasks&focusTask=' + task.id : undefined;
  return <Drawer open title={`边缘部署 · ${row.name}`} width="min(860px, 72vw)" onClose={onClose}
    footer={editable && <div className="edge-drawer-footer">
      {feedback}
      <Space wrap>
        <Button type="primary" loading={bundleBusy} onClick={onBundle}>下载部署包</Button>
        <Button loading={yamlBusy} onClick={onYaml}>仅下载 agent.yaml</Button>
        {!hosted && <span className="edge-muted">需先在发行包管理中托管标准发行包。</span>}
      </Space>
    </div>}>
    <div className="edge-deploy-body">
      <Descriptions bordered size="small" column={1} items={[
        { key: 'endpoint', label: '接入地址', children: row.endpoint },
        { key: 'paths', label: '采集路径', children: JSON.parse(row.inputPathsJson).join('、') },
        { key: 'task', label: '关联云边任务', children: task ? <Space wrap>
          <Button type="link" onClick={() => history.push(taskLink!)}>{task.name}</Button><GovernanceStatus status={task.status} />
        </Space> : '尚未关联任务' },
        { key: 'security', label: '传输保护', children: row.encryptionKeyId ? 'Token + AES-256-GCM' : 'Token' },
      ]} />
      <section className="edge-deploy-step">
        <strong>1. 确认云边任务已启动</strong>
        {taskLink ? <Button href={taskLink}>查看运行监控</Button> : editable && row.clientId
          ? <Button type="primary" href={workspace + '/create?edgeConfigId=' + row.id}>创建并启动云边任务</Button> : null}
        <span>引擎任务需要先在所选端口监听，Agent 才能开始发送。</span>
      </section>
      <section className="edge-deploy-step">
        <strong>2. 下载并启动 Agent</strong>
        <span>把部署包放到边缘设备，解压一次，在包含 bin/ 的目录执行以下命令。</span>
        <Typography.Text code copyable>bash bin/seatunnel-edge-agent.sh start</Typography.Text>
        <span className="edge-muted">接入地址应能从边缘设备访问。如果引擎在容器内，检查监听端口是否已映射或地址是否能直达 Worker。</span>
      </section>
      {editable && <section className="edge-deploy-step">
        <strong>3. 检查配置与收数</strong>
        <EdgeConnectionCheck id={row.id} />
        <span className="edge-muted">对已部署的 Agent，可先让采集文件产生一行新内容，再验证接收量是否增加。</span>
      </section>}
      <Collapse size="small" onChange={(keys) => setExpanded(keys.includes('yaml'))} items={[{
        key: 'yaml', label: '查看原始配置（脱敏）', children: yaml.error
          ? <Alert showIcon type="error" message={yaml.error} action={<Button onClick={yaml.reload}>重试</Button>} />
          : <pre className="governance-code" aria-label="脱敏 agent.yaml">{yaml.loading ? '读取配置中…' : yaml.data}</pre>,
      }]} />
    </div>
  </Drawer>;
}
function AgentEditor({ row, tasks, taskId, onClose, onSaved }: { row: EdgeConfig | null; tasks: CloudTask[]; taskId?: Id; onClose: () => void; onSaved: (saved?: EdgeConfig) => void }) {
  const [form] = Form.useForm(); const action = usePanelAction(() => {}); const [yaml, setYaml] = useState(''); const [previewError, setPreviewError] = useState('');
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
    <div className="edge-config-editor"><Form form={form} layout="vertical" initialValues={defaults} onFinish={(values) => action.run(async () => {
      const saved = row ? await putData<EdgeConfig>(`${edgeBase}/configs/${row.id}`, body(values)) : await postData<EdgeConfig>(edgeBase + '/configs', body(values));
      onSaved(saved);
    })}>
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
        <Form.Item name="readFromBeginning" label="首次从文件开头采集" valuePropName="checked" initialValue={false}
          tooltip={fieldHelp('关闭时只采集 Agent 启动后追加的内容。开启时首次读取已有内容，已有读取进度时仍从保存的位置继续。', '首次从文件开头采集')}><Switch /></Form.Item>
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
