import StatusChip from '@/components/StatusChip';
import { deleteData, getData, postData, protocolBase, putData, type Protocol, type ParseResult, type RuleDraft } from '@/services/protocol';
import { listKeyOptions } from '@/services/security';
import { Alert, Button, Descriptions, Drawer, Form, Input, Modal, Select, Space, Switch, Table } from 'antd';
import { useState } from 'react';
import { ConfirmDelete, GovernanceStatus, GovernanceTable, useLoad, usePaged, usePanelAction } from '../governance/shared';

const categories = [
  ['RELATIONAL', '关系型数据库'], ['CDC', '实时变更捕获'], ['MESSAGE_QUEUE', '消息队列'],
  ['API', '接口服务'], ['OLAP', '数仓与搜索'], ['FILE_TRANSFER', '文件与对象存储'], ['CUSTOM', '自定义'],
] as const;
const samples: Record<string, string> = {
  JSON: '{"unit_code":"U-01","equip_state":"ready","report_time":"2026-12-02"}',
  XML: '<record><unit_code>U-01</unit_code><equip_state>ready</equip_state></record>',
  CSV: 'unit_code,equip_state\nU-01,ready',
  KV: 'unit_code=U-01;equip_state=ready',
  '半结构化文本': 'unit_code: U-01\nequip_state: ready\nreport_time: 2026-12-02',
};

export default function SmartParseTab({ isAdmin, onChanged, onConvert }: {
  isAdmin: boolean; onChanged: () => void; onConvert: (draft: Partial<RuleDraft>, sample: string) => void;
}) {
  const list = usePaged<Protocol>(protocolBase);
  const [category, setCategory] = useState<string>();
  const [keyword, setKeyword] = useState('');
  const [detail, setDetail] = useState<Protocol>();
  const [editing, setEditing] = useState<Protocol | null>();
  const [sampleProtocol, setSampleProtocol] = useState<Protocol | null>();
  const [deleting, setDeleting] = useState<Protocol>();
  const action = usePanelAction(() => { list.reload(); onChanged(); });
  return <>
    <GovernanceTable<Protocol> rows={list.data?.records} total={list.data?.total} page={list.page}
      pageSize={list.size} onPage={list.change} loading={list.loading} error={action.error || list.error} onRetry={list.reload}
      toolbar={<Space wrap>
        <Input.Search aria-label="搜索协议" placeholder="协议名称或编码" value={keyword}
          onChange={(event) => setKeyword(event.target.value)} onSearch={(value) => list.search({ keyword: value, category })} />
        <Select allowClear aria-label="协议分类" placeholder="全部类别" style={{ width: 174 }} value={category}
          options={categories.map(([value, label]) => ({ value, label }))}
          onChange={(value) => { setCategory(value); list.search({ keyword, category: value }); }} />
        <Button type="primary" onClick={() => setSampleProtocol(null)}>解析样本</Button>
        {isAdmin && <Button onClick={() => setEditing(null)}>新增自定义协议</Button>}
      </Space>}
      columns={[
        { title: '协议名称', dataIndex: 'name', render: (name, row) => <Button type="link" onClick={() => action.run(async () => {
          const value = await getData<Protocol>(protocolBase + '/' + row.id);
          if (value) setDetail(value);
        })}>{name}</Button> },
        { title: '编码', dataIndex: 'code' },
        { title: '类别', dataIndex: 'category', render: (value) => categories.find(([code]) => code === value)?.[1] || value },
        { title: '传输方式', dataIndex: 'transportType' },
        { title: '方向', render: (_, row) => [row.supportSource && '来源', row.supportSink && '去向'].filter(Boolean).join(' / ') || '—' },
        { title: '默认版本', dataIndex: 'defaultVersion', render: (value) => value || '—' },
        { title: '数据源数', dataIndex: 'dataSourceCount' }, { title: '任务数', dataIndex: 'taskCount' },
        { title: '状态', render: (_, row) => <GovernanceStatus status={row.enabled ? 'ENABLED' : 'DISABLED'} /> },
        { title: '操作', render: (_, row) => <Space size={0}>
          <Button type="link" onClick={() => setSampleProtocol(row)}>解析</Button>
          {isAdmin && <Button type="link" onClick={() => setEditing(row)}>编辑</Button>}
          {isAdmin && <Button type="link" loading={action.busy} onClick={() => action.run(() =>
            putData(protocolBase + '/' + row.id + '/enabled?enabled=' + !row.enabled))}>{row.enabled ? '停用' : '启用'}</Button>}
          {isAdmin && !row.builtIn && <Button type="link" danger onClick={() => setDeleting(row)}>删除</Button>}
        </Space> },
      ]} />
    {detail && <Drawer open title="协议参数详情" width={720} onClose={() => setDetail(undefined)}>
      <Descriptions column={2} items={[
        { key: 'name', label: '协议名称', children: detail.name },
        { key: 'connector', label: '连接器', children: detail.connectorName || '—' },
        { key: 'types', label: '对应数据源类型', children: detail.dataSourceTypes.join('、') || '—' },
        { key: 'key', label: '推荐密钥标识', children: detail.defaultSecurityKeyId || '—' },
      ]} />
      <Table size="middle" pagination={false} rowKey={(row) => [row.type, row.connectorType, row.paramName].join(':')}
        dataSource={detail.connectorParameters || []} columns={[
          { title: '类型', dataIndex: 'type' }, { title: '方向', dataIndex: 'connectorType' },
          { title: '参数', dataIndex: 'paramName' }, { title: '说明', dataIndex: 'paramDesc' },
        ]} />
    </Drawer>}
    {editing !== undefined && <EditProtocol value={editing} onClose={() => setEditing(undefined)} onSaved={() => {
      setEditing(undefined); list.reload(); onChanged();
    }} />}
    {sampleProtocol !== undefined && <ParseDrawer protocol={sampleProtocol} onClose={() => setSampleProtocol(undefined)}
      onConvert={(draft, sample) => { setSampleProtocol(undefined); onConvert(draft, sample); }} />}
    {deleting && <ConfirmDelete title={'删除协议：' + deleting.name} onClose={() => setDeleting(undefined)}
      onConfirm={async () => { await deleteData(protocolBase + '/' + deleting.id); list.reload(); onChanged(); }} />}
  </>;
}

function EditProtocol({ value, onClose, onSaved }: { value: Protocol | null; onClose: () => void; onSaved: () => void }) {
  const keys = useLoad(listKeyOptions);
  const [form] = Form.useForm();
  const action = usePanelAction(onSaved);
  return <Modal open title={value ? '编辑协议' : '新增自定义协议'} onCancel={onClose}
    okText="保存" cancelText="取消" confirmLoading={action.busy} onOk={() => form.submit()} width={560}>
    <Form form={form} layout="vertical" initialValues={value || {
      category: 'CUSTOM', transportType: 'CUSTOM', supportSource: true, supportSink: true, enabled: true,
    }} onFinish={(fields) => action.run(() => value
      ? putData(protocolBase + '/' + value.id, { ...value, ...fields, defaultSecurityKeyId: fields.defaultSecurityKeyId ?? null })
      : postData(protocolBase, fields))}>
      {action.error && <Alert showIcon type="error" message={action.error} />}
      <Form.Item name="code" label="协议编码" rules={[{ required: true, message: '请输入协议编码' }]}><Input disabled={!!value} maxLength={64} showCount /></Form.Item>
      <Form.Item name="name" label="协议名称" rules={[{ required: true, message: '请输入协议名称' }]}><Input disabled={value?.builtIn} maxLength={128} showCount /></Form.Item>
      <Form.Item name="category" label="类别" rules={[{ required: true }]}><Select disabled={value?.builtIn} options={categories.map(([item, label]) => ({ value: item, label }))} /></Form.Item>
      <Form.Item name="transportType" label="传输方式" rules={[{ required: true }]}><Input disabled={value?.builtIn} maxLength={32} showCount /></Form.Item>
      {!value?.builtIn && <Space>
        <Form.Item name="supportSource" label="支持作为来源" valuePropName="checked"><Switch /></Form.Item>
        <Form.Item name="supportSink" label="支持作为去向" valuePropName="checked"><Switch /></Form.Item>
      </Space>}
      <Form.Item name="defaultSecurityKeyId" label="推荐安全密钥"><Select allowClear loading={keys.loading}
        options={(keys.data || []).map((key) => ({ value: key.id, label: key.name + ' · v' + key.version }))} /></Form.Item>
      <Form.Item name="remark" label="备注"><Input.TextArea maxLength={512} showCount /></Form.Item>
    </Form>
  </Modal>;
}

function ParseDrawer({ protocol, onClose, onConvert }: {
  protocol: Protocol | null; onClose: () => void; onConvert: (draft: Partial<RuleDraft>, sample: string) => void;
}) {
  const [sample, setSample] = useState('');
  const [targets, setTargets] = useState('');
  const [result, setResult] = useState<ParseResult>();
  const action = usePanelAction(() => {});
  return <Drawer open title={protocol ? '解析样本：' + protocol.name : '智能协议解析'} width={820} onClose={onClose}>
    <div className="governance-stack">
      <Alert showIcon type="info" message="请仅使用脱敏样本。配置模型后，样本和目标字段会提交给模型解析。模型不可用时使用本地规则。" />
      <Space wrap>{Object.keys(samples).map((format) => <Button key={format} onClick={() => {
        setSample(samples[format]); setResult(undefined);
      }}>{format} 示例</Button>)}</Space>
      <Input.TextArea aria-label="原始报文样本" placeholder="粘贴脱敏报文样本" value={sample} rows={5}
        showCount maxLength={32768} onChange={(event) => { setSample(event.target.value); setResult(undefined); }} />
      <Input aria-label="目标字段" placeholder="目标字段（可选，逗号分隔）" value={targets} onChange={(event) => setTargets(event.target.value)} />
      <Space><Button type="primary" loading={action.busy} disabled={!sample.trim()} onClick={() => action.run(async () => {
        setResult(await postData<ParseResult>(protocolBase + '/smart-parse', {
          protocolId: protocol?.id, samplePayload: sample, targetFields: targets.split(/[,，]/).map((field) => field.trim()).filter(Boolean),
        }));
      })}>开始解析</Button>
      {result && <StatusChip tone="success" label={result.parseEngine === 'LLM' ? '智能模型解析' : '本地规则解析'} extra={result.format} />}</Space>
      {action.error && <Alert showIcon type="error" message={action.error} />}
      {result && <>
        <Table rowKey="jsonPath" pagination={false} dataSource={result.fields} columns={[
          { title: '字段名', render: (_, row, index) => <Input aria-label={'字段名 ' + (index + 1)} value={row.fieldName}
            onChange={(event) => setResult({ ...result, fields: result.fields.map((item, position) =>
              position === index ? { ...item, fieldName: event.target.value } : item) })} /> },
          { title: '路径', dataIndex: 'jsonPath' }, { title: '类型', render: (_, row, index) => <Input aria-label={'类型 ' + (index + 1)}
            value={row.dataType} onChange={(event) => setResult({ ...result, fields: result.fields.map((item, position) =>
              position === index ? { ...item, dataType: event.target.value } : item) })} /> },
          { title: '样例值', dataIndex: 'sampleValue', render: (value) => value == null ? '—' : JSON.stringify(value) },
          { title: '业务含义', dataIndex: 'comment', render: (value) => value || '—' },
        ]} />
        <Button onClick={() => onConvert({ sourceProtocolId: protocol?.id, sourceVersion: protocol?.defaultVersion,
          sourceFormat: result.format,
          fieldMappings: result.fields.map((field) => ({
            sourceField: field.fieldName,
            targetField: result.suggestedMappings.find((row) => row.sourceField === field.fieldName)?.targetField || field.fieldName,
            enabled: true,
          })) }, sample)}>去配置协议转换</Button>
      </>}
    </div>
  </Drawer>;
}
