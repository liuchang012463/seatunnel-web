import { getData, protocolBase, type Protocol } from '@/services/protocol';
import { Alert, Button, Input, Segmented, Select, Space, Table, Tag, Tooltip, Typography } from 'antd';
import React, { useCallback, useEffect, useState } from 'react';
import { useLoad } from '../governance/shared';

interface Parameter { paramName: string; paramDesc: string; paramType: string; requiredFlag: number; defaultValue?: string; exampleValue?: string }
interface Document { direction: string; parameters: Parameter[]; hoconExample: string }
export default function ProtocolDocTab({ protocols, initialCode, initialDirection = 'SOURCE' }: { protocols: Protocol[]; initialCode?: string; initialDirection?: string }) {
  const [code, setCode] = useState(initialCode || protocols[0]?.code);
  const [direction, setDirection] = useState(initialDirection);
  const [keyword, setKeyword] = useState('');
  const [copied, setCopied] = useState('');
  const protocol = protocols.find((p) => p.code === code) || protocols[0];
  useEffect(() => {
    if (!initialCode) return;
    const selected = protocols.find((p) => p.code === initialCode);
    if (!selected) return;
    setCode(initialCode); setDirection(initialDirection === 'SINK' && selected.supportSink ? 'SINK' : 'SOURCE');
  }, [initialCode, initialDirection, protocols]);
  const read = useCallback(() => protocol ? getData<Document>(`${protocolBase}/${protocol.id}/params?direction=${direction}`) : Promise.resolve(undefined), [protocol?.id, direction]);
  const doc = useLoad(read);
  if (!protocol) return null;
  return <section className="governance-panel protocol-doc">
    <Space wrap>
      <Select aria-label="数据源类型" style={{ minWidth: 260 }} value={protocol.code} options={protocols.map((p) => ({ value: p.code, label: p.name }))}
        onChange={(value) => { setCode(value); setDirection('SOURCE'); setCopied(''); }} />
      <Tooltip title={!protocol.supportSink ? '此协议仅支持作为来源' : undefined}>
        <Segmented aria-label="配置方向" value={direction} onChange={(value) => { setDirection(value); setCopied(''); }} options={[
          { value: 'SOURCE', label: 'Source（来源配置）' }, { value: 'SINK', label: 'Sink（去向配置）', disabled: !protocol.supportSink },
        ]} />
      </Tooltip>
      <Input.Search aria-label="搜索配置参数" placeholder="参数名或中文说明" value={keyword} onChange={(event) => setKeyword(event.target.value)} style={{ width: 240 }} />
    </Space>
    <Space wrap><Tag>{protocol.connectorName}</Tag><span>兼容版本：{String(protocol.parameters?.compatibleVersions || 'SeaTunnel 3.0.0')}</span>
      {((protocol.parameters?.features || []) as string[]).map((feature) => <Tag key={feature}>{feature}</Tag>)}</Space>
    {doc.error && <Alert type="error" showIcon message={doc.error} action={<Button onClick={doc.reload}>重试</Button>} />}
    <div className="protocol-doc-scroll">
      <Table<Parameter> rowKey="paramName" size="small" loading={doc.loading} pagination={false}
        dataSource={doc.data?.parameters.filter((p) => `${p.paramName} ${p.paramDesc}`.toLowerCase().includes(keyword.toLowerCase()))} columns={[
          { title: 'HOCON 参数键', dataIndex: 'paramName', render: (name) => <Typography.Text code>{name}</Typography.Text> },
          { title: '类型', dataIndex: 'paramType' }, { title: '必填', dataIndex: 'requiredFlag', render: (flag) => flag ? '是' : '否' },
          { title: '默认值', dataIndex: 'defaultValue', render: (value) => value ?? '—' },
          { title: '示例值', dataIndex: 'exampleValue', render: (value) => value ?? '—' }, { title: '中文说明', dataIndex: 'paramDesc' },
        ]} scroll={{ x: 'max-content' }} />
      <Space className="protocol-example-tools"><strong>HOCON 配置示例</strong><Button disabled={!doc.data} onClick={async () => {
        try { await navigator.clipboard.writeText(doc.data!.hoconExample); setCopied('已复制 HOCON'); }
        catch { setCopied('复制失败，请选中下方脚本复制'); }
      }}>复制 HOCON</Button><span role="status">{copied}</span>
        <Button href={protocol.code === 'EDGESOCKET' ? '/sync/cloud-edge' : '/sync/online-ingestion'}>
          {protocol.code === 'EDGESOCKET' ? '去创建云边协同任务' : '去脚本模式创建任务'}</Button></Space>
      <pre className="governance-code">{doc.data?.hoconExample}</pre>
    </div>
  </section>;
}
