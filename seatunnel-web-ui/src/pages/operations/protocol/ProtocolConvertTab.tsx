import { ENABLE_ALL_TARGET_DATASOURCES } from '@/config/featureFlags';
import { getData, listVersions, postData, protocolBase, putData, queryPath, rulesBase,
  type Id, type Mapping, type MatrixCell, type PreviewResult, type Protocol, type Rule, type RuleDraft } from '@/services/protocol';
import { Alert, Button, Collapse, Form, Input, Select, Space, Switch, Table, type TableProps } from 'antd';
import { useCallback, useState } from 'react';
import { useLoad, usePanelAction } from '../governance/shared';

const formatOptions = ['AUTO', 'ROW', 'JSON', 'XML', 'CSV', 'KV', 'TEXT'].map((value) => ({ value, label: value }));
const typeOptions = ['STRING', 'INT', 'BIGINT', 'DOUBLE', 'BOOLEAN'].map((value) => ({ value, label: value }));

function valueOf(input: string) {
  if (input === '') return undefined;
  try {
    const value = JSON.parse(input);
    return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? value : input;
  } catch {
    return input;
  }
}

export default function ProtocolConvertTab({ protocols, seed, editing, sample: initialSample, isAdmin, onSaved }: {
  protocols: Protocol[]; seed: Partial<RuleDraft>; editing?: Rule; sample: string;
  isAdmin: boolean; onSaved: () => void;
}) {
  const [form] = Form.useForm<RuleDraft>();
  const [source, setSource] = useState(seed.sourceProtocolId);
  const [target, setTarget] = useState(seed.targetProtocolId);
  const [mapping, setMapping] = useState<Mapping[]>(seed.fieldMappings || []);
  const [sample, setSample] = useState(initialSample);
  const [preview, setPreview] = useState<PreviewResult>();
  const [runtime, setRuntime] = useState('BATCH');
  const action = usePanelAction(() => {});
  const readMatrix = useCallback(() => getData<MatrixCell[]>(queryPath(protocolBase + '/matrix', {
    runtime, allTargets: ENABLE_ALL_TARGET_DATASOURCES,
  })), [runtime]);
  const matrix = useLoad(readMatrix);
  const readSourceVersions = useCallback(() => source == null ? Promise.resolve([]) : listVersions(source), [source]);
  const readTargetVersions = useCallback(() => target == null ? Promise.resolve([]) : listVersions(target), [target]);
  const sourceVersions = useLoad(readSourceVersions);
  const targetVersions = useLoad(readTargetVersions);
  const sources = protocols.filter((row) => row.enabled && row.supportSource);
  const targets = protocols.filter((row) => row.enabled && row.supportSink);

  const select = (side: 'source' | 'target', id: Id) => {
    const selected = protocols.find((row) => row.id === id);
    if (side === 'source') {
      setSource(id); form.setFieldsValue({ sourceProtocolId: id, sourceVersion: selected?.defaultVersion });
    } else {
      setTarget(id); form.setFieldsValue({ targetProtocolId: id, targetVersion: selected?.defaultVersion });
    }
    setPreview(undefined);
  };

  const updateMapping = (index: number, patch: Partial<Mapping>) => {
    setMapping((rows) => rows.map((row, position) => position === index ? { ...row, ...patch } : row));
    setPreview(undefined);
  };

  const save = (publish: boolean) => action.run(async () => {
    const values = await form.validateFields();
    const body = { ...values, fieldMappings: mapping };
    const rule = editing ? await putData<Rule>(rulesBase + '/' + editing.id, body)
      : await postData<Rule>(rulesBase, body);
    if (publish && rule) await postData(rulesBase + '/' + rule.id + '/publish');
    onSaved();
  });

  const columns: TableProps<Protocol>['columns'] = [
    { title: '来源 / 去向', dataIndex: 'name', fixed: 'left' },
    ...targets.filter((item) => matrix.data?.some((cell) => cell.targetProtocolId === item.id && cell.supported))
      .map((item) => ({
        title: item.name, key: String(item.id), render: (_: unknown, row: Protocol) => {
          const cell = matrix.data?.find((candidate) => candidate.sourceProtocolId === row.id && candidate.targetProtocolId === item.id);
          return cell?.supported ? <Button type="link" onClick={() => { select('source', row.id); select('target', item.id); }}>
            {cell.publishedRuleCount ? '可用 · ' + cell.publishedRuleCount + ' 条规则' : '可用'}
          </Button> : '—';
        },
      })),
  ];
  return <div className="governance-stack governance-editor">
    <Collapse items={[{ key: 'matrix', label: '协议转换能力矩阵', children: <Space direction="vertical" style={{ width: '100%' }}>
      <Select aria-label="矩阵任务类型" value={runtime} onChange={setRuntime} options={[
        { value: 'BATCH', label: '批量数据引接' }, { value: 'STREAMING', label: '实时数据引接' },
      ]} />
      {matrix.error && <Alert showIcon type="error" message={matrix.error} />}
      <Table<Protocol> rowKey="id" columns={columns} loading={matrix.loading} size="middle" pagination={false}
        dataSource={sources.filter((item) => matrix.data?.some((cell) => cell.sourceProtocolId === item.id && cell.supported))}
        scroll={{ x: 'max-content' }} />
    </Space> }]} />
    <section className="governance-panel">
      <Form<RuleDraft> form={form} layout="vertical" initialValues={{ sourceFormat: 'AUTO', targetFormat: 'ROW', ...seed }}>
        <div className="governance-form-grid">
          <Form.Item name="name" label="规则名称" rules={[{ required: true, message: '请输入规则名称' }]}><Input maxLength={128} showCount /></Form.Item>
          <Form.Item name="code" label="规则编码" rules={[{ required: true, message: '请输入规则编码' }]}><Input maxLength={64} showCount disabled={!!editing} /></Form.Item>
          <Form.Item name="sourceProtocolId" label="来源协议" rules={[{ required: true, message: '请选择来源协议' }]}>
            <Select onChange={(id) => select('source', id)} options={sources.map((row) => ({ value: row.id, label: row.name }))} />
          </Form.Item>
          <Form.Item name="targetProtocolId" label="去向协议" rules={[{ required: true, message: '请选择去向协议' }]}>
            <Select onChange={(id) => select('target', id)} options={targets.map((row) => ({ value: row.id, label: row.name }))} />
          </Form.Item>
          <Form.Item name="sourceVersion" label="来源版本" rules={[{ required: true, message: '请选择来源版本' }]}><Select loading={sourceVersions.loading}
            options={(sourceVersions.data || []).map((row) => ({ value: row.version, label: row.version, disabled: row.status === 'DEPRECATED' }))} /></Form.Item>
          <Form.Item name="targetVersion" label="去向版本" rules={[{ required: true, message: '请选择去向版本' }]}><Select loading={targetVersions.loading}
            options={(targetVersions.data || []).map((row) => ({ value: row.version, label: row.version, disabled: row.status === 'DEPRECATED' }))} /></Form.Item>
          <Form.Item name="sourceFormat" label="来源格式"><Select options={formatOptions} /></Form.Item>
          <Form.Item name="targetFormat" label="去向格式"><Select options={formatOptions} /></Form.Item>
        </div>
        <Form.Item name="remark" label="备注"><Input maxLength={512} showCount /></Form.Item>
      </Form>
      <div className="governance-stack">
        <Space><strong>字段映射</strong><Button onClick={() => setMapping([...mapping, { sourceField: '', targetField: '', enabled: true }])}>新增映射</Button></Space>
        <Table<Mapping> rowKey={(_, index) => String(index)} pagination={false} size="middle" dataSource={mapping} columns={[
          { title: '源字段', render: (_, row, index) => <Input aria-label={'源字段 ' + (index + 1)} value={row.sourceField} onChange={(event) => updateMapping(index, { sourceField: event.target.value })} /> },
          { title: '目标字段', render: (_, row, index) => <Input aria-label={'目标字段 ' + (index + 1)} value={row.targetField} onChange={(event) => updateMapping(index, { targetField: event.target.value })} /> },
          { title: '目标类型', width: 128, render: (_, row, index) => <Select aria-label={'目标类型 ' + (index + 1)} allowClear style={{ width: '100%' }}
            value={row.targetType} options={typeOptions} onChange={(value) => updateMapping(index, { targetType: value })} /> },
          { title: '默认值', width: 130, render: (_, row, index) => <Input aria-label={'默认值 ' + (index + 1)} defaultValue={row.defaultValue === undefined ? '' : String(row.defaultValue)}
            onChange={(event) => updateMapping(index, { defaultValue: valueOf(event.target.value) })} /> },
          { title: '转换表达式', render: (_, row, index) => <Input aria-label={'转换表达式 ' + (index + 1)} placeholder="如 TRIM(unit_code)"
            value={row.expression} onChange={(event) => updateMapping(index, { expression: event.target.value })} /> },
          { title: '启用', width: 66, render: (_, row, index) => <Switch aria-label={'启用映射 ' + (index + 1)}
            checked={row.enabled !== false} onChange={(checked) => updateMapping(index, { enabled: checked })} /> },
          { title: '操作', width: 70, render: (_, __, index) => <Button type="link" danger onClick={() => {
            setMapping(mapping.filter((item, position) => position !== index)); setPreview(undefined);
          }}>移除</Button> },
        ]} />
        <Input.TextArea aria-label="转换输入样本" placeholder="粘贴脱敏样本，预览一个输入记录" value={sample} maxLength={32768} showCount rows={4}
          onChange={(event) => { setSample(event.target.value); setPreview(undefined); }} />
        <Space wrap>
          <Button loading={action.busy} disabled={!sample.trim() || !mapping.length} onClick={() => action.run(async () => {
            setPreview(await postData<PreviewResult>(rulesBase + '/preview', {
              samplePayload: sample, sourceFormat: form.getFieldValue('sourceFormat'),
              targetFormat: form.getFieldValue('targetFormat'), fieldMappings: mapping,
            }));
          })}>在线转换预览</Button>
          <Button type="primary" loading={action.busy} onClick={() => save(false)}>保存草稿</Button>
          {isAdmin && <Button loading={action.busy} onClick={() => save(true)}>发布规则</Button>}
        </Space>
        {action.error && <Alert showIcon type="error" message={action.error} />}
        {(sourceVersions.error || targetVersions.error) && <Alert showIcon type="error" message={sourceVersions.error || targetVersions.error} />}
        {preview && <div className="governance-form-grid">
          <div><strong>输入结构</strong><pre className="governance-code">{JSON.stringify(preview.source, null, 2)}</pre></div>
          <div><strong>输出结构</strong><pre className="governance-code">{JSON.stringify(preview.target, null, 2)}</pre></div>
        </div>}
      </div>
    </section>
  </div>;
}
