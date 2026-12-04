import { buildGroupedDataSourceOptions, DATA_SOURCE_REGISTRY, dataSourceTypeLabel } from '@/constants/dataSourceTaxonomy';
import AdvancedConfig from '@/components/AdvancedConfig';
import StatusChip from '@/components/StatusChip';
import HelpHint, { fieldHelp } from '@/components/HelpHint';
import { dataSourceCatalogApi, testDataSourceConnection } from '@/pages/data-source/service';
import { cloudBase, listEdgeConfigs, listEngineOptions, type CloudTask } from '@/services/cloud-edge';
import { getData, postData, putData, type Id } from '@/services/protocol';
import { useAccess, useModel, useParams, useLocation, history } from '@umijs/max';
import { Alert, AutoComplete, Button, Form, Input, InputNumber, Select, Space, Spin, Steps, Switch } from 'antd';
import { useCallback, useEffect, useRef, useState } from 'react';
import { errorMessage, useLoad } from '../operations/governance/shared';
import EdgeConnectionCheck from './EdgeConnectionCheck';
import './style.less';

const workspace = '/sync/cloud-edge';
const targetTypes = DATA_SOURCE_REGISTRY.filter(({ cloudEdgeTarget }) => cloudEdgeTarget).map(({ dbType }) => dbType);
const targetOptions = buildGroupedDataSourceOptions(targetTypes);
const syncModes = [
  { value: 'INCREMENTAL', label: '增量差异同步（推荐）' },
  { value: 'FULL', label: '全量镜像同步' },
];
const steps = ['基础配置', '连接与引擎', '写入配置与环境'];
const mappingTypes = ['STRING', 'BOOLEAN', 'INT', 'BIGINT', 'FLOAT', 'DOUBLE', 'DATE', 'TIMESTAMP'];
interface Source { id: Id; name: string; dbType: string; sinkEnabled: boolean }
const readSources = () => getData<Source[]>('/api/v1/data-source/all');
const asOptions = (values: string[]) => values.filter(Boolean).map((value) => ({ value }));
const testStates = {
  idle: { label: '待检测', tone: 'neutral' },
  pending: { label: '检测中', tone: 'processing' },
  success: { label: '连通', tone: 'success' },
  failure: { label: '未连通', tone: 'error' },
} as const;
type TestState = keyof typeof testStates;
const tuning = [
  { key: 'local_queue_capacity', value: 1024, label: '内存队列容量', tip: '每个 Source Reader 在内存中可暂存的最大记录数。' },
  { key: 'queue_backpressure_watermark_ratio', value: 0.9, label: '背压水位比例', tip: '队列达到该占比时即返回队列已满，暂缓接收新消息。' },
  { key: 'queue_full_retry_after_ms', value: 500, label: '队列满重试等待（毫秒）', tip: '队列满时告知边缘端等待多久后再重试。' },
  { key: 'max_retries', value: 3, label: '端口绑定重试次数', tip: '监听端口绑定失败后的最大重试次数，-1 表示不限次数。' },
  { key: 'reconnect_interval_ms', value: 1000, label: '端口绑定重试间隔（毫秒）', tip: '监听端口绑定失败时，两次尝试之间的等待时间。' },
  { key: 'accept_timeout_ms', value: 1000, label: '连接等待超时（毫秒）', tip: '监听套接字单次等待新连接的最长时间。' },
];

interface Fields {
  name: string; syncMode: string; remark?: string; targetType: string;
  edgeAgentConfigId?: Id; sinkDatasourceId: Id; database?: string; targetTableName: string; autoCreateTable: boolean;
  jsonMode: boolean; fields?: { name: string; type: string }[]; checkpointInterval: number; priority: string;
  [key: string]: unknown;
}

export default function TaskWizardPage() {
  const { id } = useParams<{ id?: string }>();
  const { search } = useLocation();
  const edgeConfigId = new URLSearchParams(search).get('edgeConfigId') || undefined;
  const read = useCallback(() => id ? getData<CloudTask>(cloudBase + '/' + id) : Promise.resolve(undefined), [id]);
  const existing = useLoad(read);
  if (id && !existing.data) {
    return <div className="governance-page">{existing.loading ? <Spin /> : <Alert showIcon type="error"
      message={existing.error || '云边任务不存在'} action={<Button onClick={existing.reload}>重试</Button>} />}</div>;
  }
  return <TaskWizard key={id ?? edgeConfigId ?? 'create'} row={existing.data} edgeConfigId={edgeConfigId} />;
}

function TaskWizard({ row, edgeConfigId }: { row?: CloudTask; edgeConfigId?: string }) {
  const [form] = Form.useForm<Fields>();
  const access = useAccess();
  const { initialState } = useModel('@@initialState');
  const sources = useLoad(readSources);
  const agents = useLoad(listEdgeConfigs);
  const engines = useLoad(listEngineOptions);
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState<'save' | 'start'>();
  const [error, setError] = useState('');
  const [savedId, setSavedId] = useState(row?.id);
  const [savedMessage, setSavedMessage] = useState('');
  const [engineState, setEngineState] = useState<TestState>('idle');
  const [targetState, setTargetState] = useState<TestState>('idle');
  const [engineDetail, setEngineDetail] = useState('');
  const [targetDetail, setTargetDetail] = useState('');
  const [detail, setDetail] = useState('');
  const [preview, setPreview] = useState('');
  const [previewError, setPreviewError] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [databases, setDatabases] = useState<string[]>([]);
  const [tables, setTables] = useState<string[]>([]);
  const generatedName = useRef('');
  const testSequence = useRef({ engine: 0, target: 0 });
  const values = Form.useWatch([], form) as Fields | undefined;
  const targetType = values?.targetType;
  const sourceId = values?.sinkDatasourceId;
  const database = values?.database;
  const agentId = values?.edgeAgentConfigId;
  const existingLegacy = !row?.edgeAgentConfigId && row;
  const managed = (agents.data || []).filter((a) => !!a.clientId &&
    (access.canAdmin || String(a.createUserId) === String(initialState?.currentUser?.userid)));
  const agent = managed.find((a) => String(a.id) === String(agentId));
  const connection = agent || (!agentId && existingLegacy) || undefined;
  const tabular = targetType && !['KAFKA', 'ELASTICSEARCH'].includes(targetType);
  const sink = row ? JSON.parse(row.sinkConfigJson) : {};
  const mappings = row?.schemaJson ? JSON.parse(row.schemaJson).fields : {};
  const defaults = {
    ...sink, name: row?.name, remark: row?.remark, targetType: row?.sinkType, syncMode: row?.syncMode || 'INCREMENTAL',
    targetTableName: sink.targetTableName || sink.topic || sink.index,
    edgeAgentConfigId: row?.edgeAgentConfigId ?? managed.find((item) => String(item.id) === edgeConfigId)?.id,
    sinkDatasourceId: row?.sinkDatasourceId,
    jsonMode: !!row?.schemaJson, fields: Object.entries(mappings).map(([name, type]) => ({ name, type })),
    checkpointInterval: row?.checkpointInterval ?? 30, priority: row?.priority || 'MEDIUM',
    autoCreateTable: sink.autoCreateTable ?? true, ...(row?.edgeOptionsJson ? JSON.parse(row.edgeOptionsJson) : {}),
  };
  useEffect(() => {
    if (row || !edgeConfigId || form.isFieldTouched('edgeAgentConfigId')) return;
    const candidate = agents.data?.find((item) => String(item.id) === edgeConfigId && item.clientId
      && (access.canAdmin || String(item.createUserId) === String(initialState?.currentUser?.userid)));
    if (candidate) form.setFieldValue('edgeAgentConfigId', candidate.id);
  }, [access.canAdmin, agents.data, edgeConfigId, form, initialState?.currentUser?.userid, row]);

  useEffect(() => {
    let current = true;
    setDatabases([]);
    if (sourceId && tabular) {
      dataSourceCatalogApi.listDatabases(String(sourceId)).then((result) => {
        if (current) setDatabases((result.data || []).map((item) => typeof item === 'string' ? item : item.databaseName));
      }).catch(() => {});
    }
    return () => { current = false; };
  }, [sourceId, tabular]);
  useEffect(() => {
    let current = true;
    setTables([]);
    if (sourceId && database && tabular) {
      dataSourceCatalogApi.listTablesByDatabase(String(sourceId), database).then((result) => {
        if (current) setTables((result.data || []).map((item) => typeof item === 'string' ? item : item.tableName));
      }).catch(() => {});
    }
    return () => { current = false; };
  }, [sourceId, database, tabular]);

  const draft = useCallback((data: Fields) => ({
    ...(existingLegacy ? { clientId: row?.clientId, port: row?.port, endpoint: row?.endpoint, packetMode: row?.packetMode,
      clientAuthId: row?.clientAuthId, encryptionKeyId: row?.encryptionKeyId ?? null } : {}),
    name: data.name, remark: data.remark, syncMode: data.syncMode, edgeAgentConfigId: data.edgeAgentConfigId ?? null,
    sinkDatasourceId: data.sinkDatasourceId, checkpointInterval: data.checkpointInterval, priority: data.priority,
    schemaJson: data.jsonMode ? JSON.stringify({ fields: Object.fromEntries((data.fields || []).filter((f) => f?.name && f.type).map((f) => [f.name, f.type])) }) : null,
    sinkConfigJson: JSON.stringify({ targetTableName: data.targetTableName, database: data.database, topic: data.targetTableName,
      index: data.targetTableName, autoCreateTable: data.autoCreateTable, writeMode: 'APPEND' }),
    edgeOptionsJson: JSON.stringify(Object.fromEntries(tuning.filter(({ key }) => data[key] != null).map(({ key }) => [key, data[key]]))),
  }), [existingLegacy, row]);
  const previewBody = step === 2 && values?.targetTableName ? JSON.stringify(draft(values)) : undefined;
  useEffect(() => {
    setPreview(''); setPreviewError(''); setPreviewLoading(!!previewBody);
    if (!previewBody) return;
    let current = true;
    const timer = setTimeout(() => {
      const path = savedId ? cloudBase + '/' + savedId + '/hocon' : cloudBase + '/hocon';
      postData<string>(path, JSON.parse(previewBody)).then((script) => { if (current) setPreview(script || ''); })
        .catch((reason) => { if (current) setPreviewError(errorMessage(reason)); })
        .finally(() => { if (current) setPreviewLoading(false); });
    }, 350);
    return () => { current = false; clearTimeout(timer); };
  }, [previewBody, savedId]);

  const runTest = async (part: 'engine' | 'target') => {
    const sequence = ++testSequence.current[part];
    const setState = part === 'engine' ? setEngineState : setTargetState;
    const setText = part === 'engine' ? setEngineDetail : setTargetDetail;
    setState('pending'); setText('');
    try {
      if (part === 'target') {
        const result = sourceId && await testDataSourceConnection(String(sourceId));
        if (!result || result.data !== true) throw new Error('目标数据源连接失败');
      } else {
        const nodes = await postData<{ healthStatus?: string }[]>(`/api/v1/devops/client/${connection?.clientId}/nodes/refresh`);
        if (!nodes?.some((node) => node.healthStatus === 'LIVE')) {
          throw new Error('未检测到健康引擎节点');
        }
      }
      if (testSequence.current[part] === sequence) setState('success');
    } catch (reason) {
      if (testSequence.current[part] !== sequence) return;
      setState('failure'); setText(errorMessage(reason));
    }
  };
  const resetTest = (part: 'engine' | 'target') => {
    testSequence.current[part]++;
    if (part === 'engine') { setEngineState('idle'); setEngineDetail(''); }
    else { setTargetState('idle'); setTargetDetail(''); }
  };
  const updateTarget = (value: string) => {
    const name = form.getFieldValue('name');
    if (!name || name === generatedName.current) {
      generatedName.current = '边缘接入-至-' + dataSourceTypeLabel(value) + '任务';
      form.setFieldValue('name', generatedName.current);
    }
    form.setFieldValue('sinkDatasourceId', undefined);
    form.setFieldValue('database', undefined);
    form.setFieldValue('targetTableName', undefined);
    resetTest('target');
  };
  const next = async () => {
    setError('');
    try { await form.validateFields(step === 0 ? ['name', 'targetType'] : ['edgeAgentConfigId', 'sinkDatasourceId']); }
    catch { return; }
    setStep(step + 1);
  };
  const save = async (start: boolean) => {
    let body: Fields;
    try { body = await form.validateFields(); } catch { return; }
    setBusy(start ? 'start' : 'save'); setError(''); setSavedMessage('');
    try {
      const saved = savedId ? await putData<CloudTask>(cloudBase + '/' + savedId, draft(body)) : await postData<CloudTask>(cloudBase, draft(body));
      if (!saved?.id) throw new Error('任务未保存');
      setSavedId(saved.id);
      if (start) {
        setSavedMessage('配置已保存');
        await postData(cloudBase + '/' + saved.id + '/start');
      }
      history.replace(start && body.edgeAgentConfigId
        ? workspace + '?deploy=' + body.edgeAgentConfigId
        : workspace + '?tab=tasks');
    } catch (reason) { setError(errorMessage(reason)); }
    finally { setBusy(undefined); }
  };

  return <Form className="governance-page cloud-edge-wizard" form={form} layout="vertical" initialValues={defaults} aria-label={row ? '编辑云边协同任务' : '新建云边协同任务'}>
    <Steps current={step} items={steps.map((title) => ({ title }))} />
    <div className="cloud-edge-wizard-scroll">
      <section className="governance-panel" hidden={step !== 0}>
        <h3>数据同步方式</h3>
        {agent && <span className="edge-muted">边缘配置已带入：{agent.name}</span>}
        <div className="cloud-edge-grid">
          <Form.Item label="来源"><Input value="Edge Agent（EdgeSocket 边缘接入）" readOnly /></Form.Item>
          <Form.Item name="targetType" label="去向类型" rules={[{ required: true }]}><Select onChange={updateTarget}
            options={targetOptions} /></Form.Item>
        </div>
        <h3>任务信息</h3>
        <Form.Item name="name" label="任务名称" rules={[{ required: true, whitespace: true }]}><Input maxLength={128} showCount /></Form.Item>
        <Form.Item name="remark" label="任务描述"><Input.TextArea maxLength={512} showCount rows={2} /></Form.Item>
        <h3>同步模式<HelpHint topic="云边同步模式">增量差异同步持续引接边缘端采集的新记录。</HelpHint></h3>
        <div className="cloud-edge-grid" role="group" aria-label="同步模式">
          <Form.Item name="syncMode" hidden><Input /></Form.Item>
          {syncModes.map((mode) => <Button key={mode.value} className="cloud-edge-mode-card"
            aria-pressed={values?.syncMode === mode.value} type={values?.syncMode === mode.value ? 'primary' : 'default'}
            onClick={() => form.setFieldValue('syncMode', mode.value)}>
            <strong>{mode.label}</strong>
          </Button>)}
        </div>
      </section>
      <section className="cloud-edge-canvas" aria-label="连接与引擎画布" hidden={step !== 1}>
        <div className="governance-panel">
          <h3>Edge Agent 边缘端</h3>
          <Form.Item name="edgeAgentConfigId" label="边缘接入配置" rules={[{ required: !existingLegacy }]}>
            <Select allowClear={!!existingLegacy} loading={agents.loading} placeholder={existingLegacy ? '沿用现有接入参数' : '选择已配置的边缘来源'}
              options={managed.map((item) => ({ value: item.id, label: item.name }))}
              onChange={() => { resetTest('engine'); setDetail(''); }} />
          </Form.Item>
          {agents.error && <Alert type="error" message={agents.error} />}
          <a href={workspace + '?create=agent'} target="_blank" rel="noreferrer" onClick={() => setDetail('在新标签保存边缘配置后，刷新来源选项。')}>新建边缘配置</a>
          <Button onClick={agents.reload}>刷新来源</Button>
          {detail && <span role="status">{detail}</span>}
          {connection && <><span>对外地址 {connection.endpoint}</span>
            <span>{connection.packetMode} · {connection.encryptionKeyId ? 'Token + AES-256-GCM' : 'Token'}</span></>}
          {step === 1 && agent && <EdgeConnectionCheck key={agent.id} id={agent.id} />}
        </div>
        <span aria-hidden="true">→</span>
        <div className="governance-panel">
          <h3>数据引接引擎</h3>
          <span>{engines.data?.find((engine) => String(engine.value) === String(connection?.clientId))?.label || '未选择集群'}</span>
          {connection && <span>监听端口 {connection.port}</span>}
          <StatusChip {...testStates[engineState]} />
          <Button loading={engineState === 'pending'} disabled={!connection?.clientId} onClick={() => runTest('engine')}>检查引擎节点</Button>
          {engineDetail && <Alert type="error" message={engineDetail} />}
        </div>
        <span aria-hidden="true">→</span>
        <div className="governance-panel">
          <h3>目标去向</h3>
          <Form.Item name="sinkDatasourceId" label="目标数据源" rules={[{ required: true }]}>
            <Select showSearch optionFilterProp="label" loading={sources.loading}
              options={(sources.data || []).filter((item) => item.sinkEnabled && item.dbType === targetType).map((item) => ({ value: item.id, label: item.name }))}
              onChange={() => { form.setFieldValue('database', undefined); form.setFieldValue('targetTableName', undefined); resetTest('target'); }} />
          </Form.Item>
          {sources.error && <Alert type="error" message={sources.error} />}
          <StatusChip {...testStates[targetState]} />
          <Button loading={targetState === 'pending'} disabled={!sourceId} onClick={() => runTest('target')}>测试连通性</Button>
          {targetDetail && <Alert type="error" message={targetDetail} />}
        </div>
      </section>
      <section className="cloud-edge-writes" hidden={step !== 2}>
        <div className="governance-panel">
          <h3>写入配置</h3>
          {tabular && <Form.Item name="database" label="目标数据库"><AutoComplete options={asOptions(databases)} onChange={() => form.setFieldValue('targetTableName', undefined)} /></Form.Item>}
          <Form.Item name="targetTableName" label={targetType === 'KAFKA' ? '目标 Topic' : targetType === 'ELASTICSEARCH' ? '目标索引' : '目标表'}
            rules={[{ required: true, whitespace: true }]}><AutoComplete options={asOptions(tables)} /></Form.Item>
          {tabular && <Form.Item name="autoCreateTable" label="自动创建目标表" valuePropName="checked"><Switch /></Form.Item>}
          <Form.Item name="jsonMode" label="JSON 结构化字段" valuePropName="checked"
            tooltip={fieldHelp(tabular && !values?.jsonMode
              ? '默认按单列 value（原始文本）写入。开启后用 JsonPath 解析业务 JSON，再用 FieldMapper 映射字段。'
              : '开启后用 JsonPath 解析 Edge Agent 采集的业务 JSON，再用 FieldMapper 映射字段。', '业务 JSON')}><Switch /></Form.Item>
          {values?.jsonMode && <Form.List name="fields" rules={[{ validator: async (_, fields: Fields['fields']) => {
            if (!fields?.length || new Set(fields.map((field) => field?.name)).size !== fields.length) throw new Error('请添加至少一个字段，字段名不能重复');
          } }]}>{(fields, { add, remove }, { errors }) => <>
            {fields.map((field) => <Space key={field.key} align="baseline">
              <Form.Item name={[field.name, 'name']} rules={[{ required: true, pattern: /^[A-Za-z_][A-Za-z0-9_]{0,127}$/ }]}><Input aria-label="字段名" placeholder="字段名" /></Form.Item>
              <Form.Item name={[field.name, 'type']} rules={[{ required: true }]}><Select aria-label="字段类型" style={{ width: 140 }} options={asOptions(mappingTypes)} /></Form.Item>
              <Button onClick={() => remove(field.name)}>移除字段</Button>
            </Space>)}
            <Form.ErrorList errors={errors} /><Button onClick={() => add({ type: 'STRING' })}>添加字段</Button>
          </>}</Form.List>}
        </div>
        <aside className="governance-panel">
          <h3>环境与 HOCON 预览</h3>
          <div className="cloud-edge-grid">
            <Form.Item name="checkpointInterval" label="检查点间隔（秒）" rules={[{ required: true }]}><InputNumber min={1} max={86400} /></Form.Item>
            <Form.Item name="priority" label="传输优先级" rules={[{ required: true }]}><Select options={[{ value: 'HIGH', label: '高' }, { value: 'MEDIUM', label: '中' }, { value: 'LOW', label: '低' }]} /></Form.Item>
          </div>
          <AdvancedConfig label="EdgeSocket 队列与背压">
            {tuning.map(({ key, value, label, tip }) => <Form.Item key={key} name={key} label={label} tooltip={fieldHelp(tip, label)} initialValue={value}>
              <InputNumber min={key === 'max_retries' ? -1 : key.includes('ratio') ? 0.01 : 1} max={key.includes('ratio') ? 1 : undefined} step={key.includes('ratio') ? 0.1 : 1} />
            </Form.Item>)}
          </AdvancedConfig>
          {previewError && <Alert type="warning" message={previewError} />}
          <pre className="governance-code" aria-label="脱敏 HOCON">{previewLoading ? '生成预览中…' : preview || '选择目标后生成配置预览'}</pre>
        </aside>
      </section>
    </div>
    {(error || savedMessage) && <Alert showIcon type={error ? 'error' : 'success'} message={[savedMessage, error].filter(Boolean).join(' · ')} />}
    <div className="cloud-edge-wizard-actions">
      <Button disabled={!!busy} onClick={() => history.push(workspace + '?tab=tasks')}>取消</Button>
      {step > 0 && <Button disabled={!!busy} onClick={() => setStep(step - 1)}>上一步</Button>}
      {step < 2 ? <Button type="primary" onClick={next}>下一步</Button> : <>
        <Button loading={busy === 'save'} disabled={busy === 'start'} onClick={() => save(false)}>保存配置</Button>
        <Button type="primary" loading={busy === 'start'} disabled={busy === 'save'} onClick={() => save(true)}>保存并启动</Button>
      </>}
    </div>
  </Form>;
}
