import AdvancedConfig from '@/components/AdvancedConfig';
import { dataSourceCatalogApi } from '@/pages/data-source/service';
import { cloudBase, type CloudTask, type EdgeConfig } from '@/services/cloud-edge';
import { deleteData, getData, postData, putData, type Id } from '@/services/protocol';
import { listCredentialOptions, listKeyOptions, type ClientCredential, type SecurityKey } from '@/services/security';
import { useAccess, useModel } from '@umijs/max';
import { Alert, AutoComplete, Button, Drawer, Form, Input, InputNumber, Modal, Select, Space, Switch, Tabs, Statistic } from 'antd';
import { useCallback, useEffect, useState } from 'react';
import { ConfirmDelete, GovernanceCellText, GovernanceMoreActions, GovernanceStatus, GovernanceTable, useLoad, usePanelAction } from '../operations/governance/shared';

const liveStatuses = ['RUNNING', 'STARTING', 'STOPPING', 'UNKNOWN'];
const tuning = [
  { key: 'local_queue_capacity', value: 1024, label: '内存队列容量', tip: '每个 Source Reader 在内存中可暂存的最大记录数。' },
  { key: 'queue_backpressure_watermark_ratio', value: 0.9, label: '背压水位比例', tip: '队列达到该占比时即返回队列已满，暂缓接收新消息。' },
  { key: 'queue_full_retry_after_ms', value: 500, label: '队列满重试等待（毫秒）', tip: '队列满时告知边缘端等待多久后再重试。' },
  { key: 'max_retries', value: 3, label: '端口绑定重试次数', tip: '监听端口绑定失败后的最大重试次数，-1 表示不限次数。' },
  { key: 'reconnect_interval_ms', value: 1000, label: '端口绑定重试间隔（毫秒）', tip: '监听端口绑定失败时，两次尝试之间的等待时间。' },
  { key: 'accept_timeout_ms', value: 1000, label: '连接等待超时（毫秒）', tip: '监听套接字单次等待新连接的最长时间。' },
];

export default function CloudEdgeTasksTab({ active, tasks, configs, loading, onPoll, onChanged, onConfigure, createRequested, onCreateHandled }: {
  active: boolean; tasks: CloudTask[]; configs: EdgeConfig[]; loading: boolean; onPoll: () => void; onChanged: () => void;
  onConfigure: (id: Id) => void; createRequested: boolean; onCreateHandled: () => void;
}) {
  const access = useAccess(); const { initialState } = useModel('@@initialState');
  const [edit, setEdit] = useState<CloudTask | null>(); const [keyword, setKeyword] = useState(''); const [status, setStatus] = useState<string>();
  const [deleting, setDeleting] = useState<CloudTask>();
  const [detail, setDetail] = useState<{ task: CloudTask; hocon: string; logs: string }>(); const [page, setPage] = useState(1); const [size, setSize] = useState(10);
  const action = usePanelAction(onChanged);
  useEffect(() => { if (createRequested) { setEdit(null); onCreateHandled(); } }, [createRequested, onCreateHandled]);
  const shouldPoll = active && !createRequested && edit === undefined && !detail && !deleting && !action.busy
    && tasks.some((task) => liveStatuses.includes(task.status));
  useEffect(() => {
    if (!shouldPoll) return;
    // Ant Tabs 保留已访问的面板，只有任务页签可见时才静默更新任务状态。
    const timer = setInterval(() => { if (!document.hidden) onPoll(); }, 10000);
    return () => clearInterval(timer);
  }, [onPoll, shouldPoll]);
  const filtered = tasks.filter((task) => task.name.includes(keyword) && (!status || task.status === status));
  const canEdit = (row: CloudTask) => access.canAdmin || String(row.createUserId) === String(initialState?.currentUser?.userid);
  return <>
    <GovernanceTable<CloudTask> minTableWidth={1060} rows={filtered.slice((page - 1) * size, page * size)} total={filtered.length} page={page} pageSize={size} onPage={(p, s) => { setPage(s === size ? p : 1); setSize(s); }} loading={loading}
      error={action.error} onRetry={onChanged} toolbar={<Space wrap>
        <Input.Search aria-label="搜索云边任务" placeholder="任务名称" value={keyword} onChange={(e) => { setKeyword(e.target.value); setPage(1); }} />
        <Select allowClear aria-label="运行状态筛选" placeholder="全部状态" style={{ width: 160 }} value={status} options={['CREATED', 'STARTING', 'RUNNING', 'STOPPING', 'CANCELED', 'FINISHED', 'FAILED'].map((value) => ({ value, label: { CREATED: '待启动', STARTING: '启动中', RUNNING: '运行中', STOPPING: '停止中', CANCELED: '已停止', FINISHED: '已结束', FAILED: '失败' }[value] }))} onChange={(value) => { setStatus(value); setPage(1); }} />
        <Button type="primary" onClick={() => setEdit(null)}>新建云边协同任务</Button><Button onClick={onChanged}>刷新</Button>
      </Space>} columns={[
        { title: '任务名称', dataIndex: 'name', width: 132, render: (value) => <GovernanceCellText>{value}</GovernanceCellText> },
        { title: '同步模式', dataIndex: 'syncMode', width: 104, render: (value) => value === 'FULL' ? '全量镜像同步' : '增量差异同步' },
        { title: '监听地址', dataIndex: 'endpoint', width: 124, render: (value) => <GovernanceCellText>{value}</GovernanceCellText> },
        { title: '安全配置', width: 156, render: (_, row) => row.encryptionKeyId ? 'Token + AES-256-GCM' : 'Token' },
        { title: '目标去向', render: (_, row) => { const sink = JSON.parse(row.sinkConfigJson); return <GovernanceCellText>{`${row.sinkDatasourceName || row.sinkType} · ${sink.targetTableName || sink.topic || sink.index || '—'}`}</GovernanceCellText>; } },
        { title: '运行状态', dataIndex: 'status', width: 90, render: (value) => <GovernanceStatus status={value} /> },
        { title: '边缘配置数', width: 90, align: 'center', render: (_, row) => configs.filter((c) => String(c.cloudEdgeTaskId) === String(row.id)).length },
        { title: '操作', width: 320, fixed: 'right', render: (_, row) => <Space size={0}>
          {canEdit(row) && <Button type="link" loading={action.busy} onClick={() => action.run(() => postData(`${cloudBase}/${row.id}/${liveStatuses.includes(row.status) ? 'stop' : 'start'}`))}>{liveStatuses.includes(row.status) ? '停止' : '启动'}</Button>}
          {canEdit(row) && <Button type="link" onClick={() => onConfigure(row.id)}>去配置边缘端</Button>}
          <Button type="link" onClick={() => action.run(async () => {
            const [hocon, logs] = await Promise.all([getData<string>(`${cloudBase}/${row.id}/hocon`), getData<string>(`${cloudBase}/${row.id}/logs`)]);
            setDetail({ task: row, hocon: hocon || '', logs: logs || '' });
          })}>日志与 HOCON</Button>
          {canEdit(row) && <GovernanceMoreActions items={[
            { key: 'edit', label: '编辑', onClick: () => setEdit(row) },
            { key: 'delete', label: '删除', danger: true, onClick: () => setDeleting(row) },
          ]} />}
        </Space> },
      ]} />
    {edit !== undefined && <TaskEditor row={edit} onClose={() => setEdit(undefined)} onSaved={(row) => { setEdit(undefined); onChanged(); onConfigure(row.id); }} />}
    {deleting && <ConfirmDelete title={'删除云边任务：' + deleting.name} onClose={() => setDeleting(undefined)}
      onConfirm={async () => { await deleteData(`${cloudBase}/${deleting.id}`); onChanged(); }} />}
    {detail && <Drawer open width={900} title={'日志与 HOCON：' + detail.task.name} onClose={() => setDetail(undefined)}><Tabs items={[
      { key: 'metrics', label: '运行监控', children: <TaskMetrics id={detail.task.id} /> },
      { key: 'logs', label: '运行日志', children: <pre className="governance-code">{detail.logs || '暂无运行日志'}</pre> },
      { key: 'hocon', label: 'HOCON', children: <pre className="governance-code">{detail.hocon}</pre> },
    ]} /></Drawer>}
  </>;
}
interface Source { id: Id; name: string; dbType: string; sinkEnabled: boolean }
interface Cluster { value: Id; label: string }
function TaskEditor({ row, onClose, onSaved }: { row: CloudTask | null; onClose: () => void; onSaved: (task: CloudTask) => void }) {
  const [form] = Form.useForm(); const action = usePanelAction(() => {});
  const [clusters, setClusters] = useState<Cluster[]>([]); const [sources, setSources] = useState<Source[]>([]);
  const [credentials, setCredentials] = useState<ClientCredential[]>([]); const [keys, setKeys] = useState<SecurityKey[]>([]);
  const [tables, setTables] = useState<string[]>([]); const [databases, setDatabases] = useState<string[]>([]); const [separated, setSeparated] = useState(false);
  const clientId = Form.useWatch('clientId', form); const sourceId = Form.useWatch('sinkDatasourceId', form);
  const database = Form.useWatch('database', form); const packetMode = Form.useWatch('packetMode', form);
  const jsonMode = Form.useWatch('jsonMode', form); const target = sources.find((s) => String(s.id) === String(sourceId));
  const tabularTarget = !!target && !['KAFKA', 'ELASTICSEARCH'].includes(target.dbType);
  useEffect(() => { Promise.all([getData<Cluster[]>('/api/v1/devops/client/option'), getData<Source[]>('/api/v1/data-source/all'), listCredentialOptions(), listKeyOptions()]).then(([c, s, auth, k]) => {
    setClusters(c || []); setSources((s || []).filter((v) => v.sinkEnabled && ['MYSQL','POSTGRE_SQL','JDBC','DAMENG','KINGBASE','VASTBASE','ZEONEDB','ORACLE','DORIS','KAFKA','ELASTICSEARCH'].includes(v.dbType)));
    setCredentials(auth || []); setKeys((k || []).filter((v) => v.algorithm === 'AES-256-GCM'));
    if (!row) {
      if (c?.length === 1) form.setFieldValue('clientId', c[0].value);
      // 逐字段回填，避免 rc-field-form 在批量更新中比较共享的 errors/warnings 数组。
      if (auth?.length) {
        form.setFieldValue('clientAuthId', auth[0].id);
        form.setFieldValue('encryptionKeyId', auth[0].encryptionKeyId);
      }
    }
  }).catch((e) => action.setError(String(e))); }, []);
  useEffect(() => { if (!clientId) return; let live = true;
    Promise.all([getData<{ deployMode?: string; clientAddress?: string }>(`${cloudBase}/clusters/${clientId}`), getData<{ host: string; role: string }[]>(`/api/v1/devops/client/${clientId}/nodes`), getData<number>(`${cloudBase}/recommend-port?clientId=${clientId}`)]).then(([cluster, nodes, port]) => {
      if (!live) return; const separated = cluster?.deployMode === 'SEPARATED_CLUSTER'; setSeparated(separated);
      if (!row || String(row.clientId) !== String(clientId)) { const listen = port || 9999; form.setFieldValue('port', listen);
        form.setFieldValue('endpoint', !separated && nodes?.length === 1 ? `${nodes[0].host}:${listen}` : undefined); }
    }).catch((e) => { if (live) action.setError(String(e)); }); return () => { live = false; };
  }, [clientId]);
  useEffect(() => { if (!sourceId || !tabularTarget) return;
    dataSourceCatalogApi.listDatabases(String(sourceId)).then((r) => setDatabases((r.data || []).map((d: any) => typeof d === 'string' ? d : d.databaseName || d.name || d.database))).catch(() => setDatabases([]));
  }, [sourceId, tabularTarget]);
  useEffect(() => { if (!sourceId || !database) return; let live = true;
    dataSourceCatalogApi.listTablesByDatabase(String(sourceId), database).then((r) => { if (live) setTables((r.data || []).map((t: any) => typeof t === 'string' ? t : t.tableName || t.name)); }).catch(() => setTables([])); return () => { live = false; };
  }, [sourceId, database]);
  const sink = row ? JSON.parse(row.sinkConfigJson) : {}; const fields = row?.schemaJson ? JSON.parse(row.schemaJson).fields : {};
  return <Modal open width={760} title={row ? '编辑云边协同任务' : '新建云边协同任务'} onCancel={onClose} okText="保存并配置边缘端" cancelText="取消" onOk={() => form.submit()} confirmLoading={action.busy}>
    <Form form={form} layout="vertical" initialValues={{ syncMode: 'INCREMENTAL', packetMode: 'PACKET', port: 9999, checkpointInterval: 30, priority: 'MEDIUM', autoCreateTable: true,
      ...(row || {}), ...sink, jsonMode: !!row?.schemaJson, fields: Object.entries(fields).map(([name, type]) => ({ name, type })), ...(row?.edgeOptionsJson ? JSON.parse(row.edgeOptionsJson) : {}) }} onFinish={(values) => action.run(async () => {
      const body = { name: values.name, clientId: values.clientId, port: values.port, endpoint: values.endpoint, clientAuthId: values.clientAuthId,
        sinkDatasourceId: values.sinkDatasourceId, syncMode: values.syncMode, packetMode: values.packetMode, encryptionKeyId: values.encryptionKeyId ?? null,
        checkpointInterval: values.checkpointInterval, priority: values.priority, remark: values.remark,
        schemaJson: values.jsonMode ? JSON.stringify({ fields: Object.fromEntries((values.fields || []).map((f: any) => [f.name, f.type])) }) : null,
        sinkConfigJson: JSON.stringify({ targetTableName: values.targetTableName, database: values.database, topic: values.targetTableName, index: values.targetTableName, autoCreateTable: values.autoCreateTable, writeMode: 'APPEND' }),
        edgeOptionsJson: JSON.stringify(Object.fromEntries(tuning.map(({ key }) => key).filter((key) => values[key] != null).map((key) => [key, values[key]]))),
      };
      const saved = row ? await putData<CloudTask>(`${cloudBase}/${row.id}`, body) : await postData<CloudTask>(cloudBase, body); if (saved) onSaved(saved);
    })}>
      <Form.Item name="name" label="任务名称" rules={[{ required: true, message: '请输入任务名称' }]}><Input maxLength={128} showCount /></Form.Item>
      <Form.Item name="clientId" label="引接引擎集群" tooltip="选择承载中心 EdgeSocket 接收的 SeaTunnel 3.0.0 集群" rules={[{ required: true }]}><Select options={clusters} /></Form.Item>
      <Space align="start" className="cloud-edge-address"><Form.Item name="port" label="监听端口" rules={[{ required: true }]} tooltip="Worker 内部监听端口，系统推荐同集群未占用的端口。"><InputNumber min={1} max={65535} /></Form.Item>
        <Form.Item name="endpoint" label="对外地址 endpoint" tooltip="填写边缘设备实际可连通的 host:port；映射端口可与监听端口不同。" rules={[{ required: true, message: '请输入 host:port' }]}><Input placeholder="worker.example:9999" /></Form.Item></Space>
      {separated && <Alert type="info" showIcon message="分离集群：请填写实际 Worker IP、VIP 或端口映射地址" />}
      <Form.Item name="clientAuthId" label="采集端身份鉴权（EdgeSocket Token）" tooltip="边缘端建立连接时校验 Token，绑定的 AES 密钥会自动带入。" rules={[{ required: true }]}><Select options={credentials.map((c) => ({ value: c.id, label: c.name }))} onChange={(id) => {
        const auth = credentials.find((c) => c.id === id);
        form.setFieldValue('encryptionKeyId', packetMode === 'RAW' ? null : auth?.encryptionKeyId ?? null);
      }} /></Form.Item>
      <Form.Item name="sinkDatasourceId" label="目标数据源" rules={[{ required: true }]}><Select showSearch optionFilterProp="label" options={sources.map((s) => ({ value: s.id, label: `[${s.dbType}] ${s.name}` }))} onChange={() => {
        form.setFieldValue('database', undefined);
        form.setFieldValue('targetTableName', undefined);
      }} /></Form.Item>
      {tabularTarget && <Form.Item name="database" label="目标数据库"><AutoComplete options={databases.filter(Boolean).map((value) => ({ value }))} /></Form.Item>}
      <Form.Item name="targetTableName" label={target?.dbType === 'KAFKA' ? '目标 Topic' : target?.dbType === 'ELASTICSEARCH' ? '目标索引' : '目标表'} rules={[{ required: true, message: '请输入目标表、Topic 或索引' }]}><AutoComplete options={tables.filter(Boolean).map((value) => ({ value }))} /></Form.Item>
      <AdvancedConfig>
        <Form.Item name="syncMode" label="同步模式"><Select options={[{ value: 'INCREMENTAL', label: '增量差异同步' }, { value: 'FULL', label: '全量镜像同步' }]} /></Form.Item>
        <Form.Item name="packetMode" label="帧格式" tooltip="PACKET 支持 AES-GCM 加密与帧校验；RAW 为纯文本行。"><Select options={['PACKET','RAW'].map((value) => ({ value, label: value }))} onChange={(v) => { if (v === 'RAW') form.setFieldValue('encryptionKeyId', null); }} /></Form.Item>
        <Form.Item name="encryptionKeyId" label="传输加密密钥" tooltip="可覆盖凭证默认密钥；边缘配置严格跟随本任务实际设置。"><Select allowClear disabled={packetMode === 'RAW'} options={keys.map((k) => ({ value: k.id, label: k.name }))} /></Form.Item>
        <Form.Item name="jsonMode" label="JSON 结构化字段" valuePropName="checked"
          tooltip="开启后解析 Edge Agent 采集日志中的业务 JSON，每行需为有效 JSON 对象。"
          extra={tabularTarget && !jsonMode ? <>默认按单列 <code>value</code>（原始文本）写入。若边缘日志为 JSON 且需按字段入库，请开启结构化字段并补充字段定义。</> : undefined}><Switch /></Form.Item>
        {jsonMode && <Form.List name="fields">{(fields, { add, remove }) => <><Space direction="vertical">{fields.map((field) => <Space key={field.key} align="baseline"><Form.Item name={[field.name, 'name']} rules={[{ required: true }]}><Input placeholder="字段名" /></Form.Item><Form.Item name={[field.name, 'type']} rules={[{ required: true }]}><Select style={{ width: 130 }} options={['STRING','BOOLEAN','INT','BIGINT','DOUBLE','DATE','TIMESTAMP'].map((value) => ({ value, label: value }))} /></Form.Item><Button onClick={() => remove(field.name)}>移除</Button></Space>)}</Space><Button onClick={() => add({ type: 'STRING' })}>添加字段</Button></>}</Form.List>}
        <Form.Item name="autoCreateTable" label="自动创建目标表" valuePropName="checked"><Switch /></Form.Item>
        {tuning.map(({ key, value, label, tip }) => <Form.Item key={key} name={key} label={label} tooltip={tip} initialValue={value}><InputNumber min={key === 'max_retries' ? -1 : key.includes('ratio') ? 0.01 : 1} max={key.includes('ratio') ? 1 : undefined} step={key.includes('ratio') ? 0.1 : 1} /></Form.Item>)}
        <Form.Item name="checkpointInterval" label="检查点间隔（秒）"><InputNumber min={1} max={86400} /></Form.Item>
        <Form.Item name="priority" label="传输优先级"><Select options={[{ value: 'HIGH', label: '高' }, { value: 'MEDIUM', label: '中' }, { value: 'LOW', label: '低' }]} /></Form.Item>
        <Form.Item name="remark" label="备注"><Input.TextArea maxLength={512} showCount /></Form.Item>
      </AdvancedConfig>
      {action.error && <Alert role="alert" type="error" showIcon message={action.error} />}
    </Form>
  </Modal>;
}

function TaskMetrics({ id }: { id: Id }) {
  const metrics = useLoad(useCallback(() => getData<{ jobStatus?: string; collectTimeMs?: number; pipelineMetrics?: Record<string, { readQps?: number; writeQps?: number; readRowCount?: number; writeRowCount?: number; intermediateQueueSize?: number; lagCount?: number }> }>(`${cloudBase}/${id}/metrics`), [id]));
  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden) void metrics.reloadSilent(); }, 5000);
    return () => clearInterval(timer);
  }, [metrics.reloadSilent]);
  const values = Object.values(metrics.data?.pipelineMetrics || {}); const total = (key: keyof typeof values[number]) => values.reduce((sum, row) => sum + Number(row[key] || 0), 0);
  return <Space direction="vertical" style={{ width: '100%' }}>{metrics.error && <Alert type="error" message={metrics.error} action={<Button onClick={metrics.reload}>重试</Button>} />}
    {!values.length ? <span>暂无引擎运行指标，启动作业并接入边缘数据后自动刷新。</span> : <Space wrap size={32}>
      <Statistic title="接收吞吐（行/秒）" value={total('readQps')} /><Statistic title="写入吞吐（行/秒）" value={total('writeQps')} />
      <Statistic title="累计接收行数" value={total('readRowCount')} /><Statistic title="累计写入行数" value={total('writeRowCount')} />
      <Statistic title="中间队列积压" value={total('intermediateQueueSize')} /><Statistic title="延迟记录数" value={total('lagCount')} />
    </Space>}<Button onClick={metrics.reload}>刷新监控</Button></Space>;
}
