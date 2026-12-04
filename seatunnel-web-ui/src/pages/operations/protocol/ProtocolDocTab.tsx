import { getData, protocolBase, type Protocol, type ProtocolComponent } from '@/services/protocol';
import { copyText } from '@/utils/copyText';
import { Alert, Button, Input, Segmented, Space, Table, Tag, Typography } from 'antd';
import React, { useCallback, useState } from 'react';
import { useLoad } from '../governance/shared';
import { compatibleVersion, typeLabels, type Direction } from './catalog';

interface Parameter { paramName: string; paramDesc: string; paramType: string; requiredFlag: number; defaultValue?: string; exampleValue?: string }
interface Document { direction: Direction; parameters: Parameter[]; hoconExample: string }

function HoconExample({ example }: { example: string }) {
  // Treat the example as text and color tokens without injecting markup.
  return <pre className="governance-code protocol-example">{example.split(/("(?:\\.|[^"\\])*"|#[^\n]*|\b\d+\b|\b(?:env|source|transform|sink)\b)/g)
    .map((token, index) => index % 2 ? <span key={index} className={token.startsWith('#') ? 'protocol-comment' : undefined}>{token}</span> : token)}</pre>;
}

export default function ProtocolDocTab({ protocol, component, direction, onDirection }: {
  protocol?: Protocol; component?: ProtocolComponent; direction: Direction; onDirection?: (direction: Direction) => void;
}) {
  const [keyword, setKeyword] = useState('');
  const [copied, setCopied] = useState('');
  const path = protocol ? `${protocolBase}/${protocol.id}/params?direction=${direction}`
    : `${protocolBase}/components/${component?.code}/params`;
  const read = useCallback(() => getData<Document>(path), [path]);
  const doc = useLoad(read);
  const document = doc.data?.direction === direction ? doc.data : undefined;
  return <section className="protocol-doc">
    <Space wrap><Tag>{protocol?.connectorName || typeLabels[direction]}</Tag>
      <span>兼容版本 {protocol ? compatibleVersion(protocol) : component?.defaultVersion}</span>
      {((protocol?.parameters?.features || []) as string[]).map((feature) => <Tag key={feature}>{feature}</Tag>)}</Space>
    <Space wrap>
      {protocol && <Segmented<Direction> aria-label="配置方向" value={direction} onChange={(value) => { onDirection?.(value); setCopied(''); }} options={[
        { value: 'SOURCE', label: 'Source（来源配置）', disabled: !protocol.supportSource },
        { value: 'SINK', label: 'Sink（去向配置）', disabled: !protocol.supportSink },
      ]} />}
      <Input.Search aria-label="搜索配置参数" placeholder="参数名或中文说明" value={keyword} onChange={(event) => setKeyword(event.target.value)} style={{ width: 240 }} />
    </Space>
    {doc.error && <Alert type="error" showIcon message={doc.error} action={<Button onClick={doc.reload}>重试</Button>} />}
    <div>
      <Table<Parameter> rowKey="paramName" size="small" loading={doc.loading} pagination={false} tableLayout="fixed"
        dataSource={document?.parameters.filter((p) => `${p.paramName} ${p.paramDesc}`.toLowerCase().includes(keyword.trim().toLowerCase()))} columns={[
          { title: 'HOCON 参数键', dataIndex: 'paramName', width: '20%', render: (name) => <Typography.Text code>{name}</Typography.Text> },
          { title: '类型', dataIndex: 'paramType', width: '9%' }, { title: '必填', dataIndex: 'requiredFlag', width: '7%', render: (flag) => flag ? '是' : '否' },
          { title: '默认值', dataIndex: 'defaultValue', width: '12%', render: (value) => value ?? '—' },
          { title: '示例值', dataIndex: 'exampleValue', width: '18%', render: (value) => value ?? '—' },
          { title: '中文说明', dataIndex: 'paramDesc', width: '34%' },
        ]} />
      <Space wrap className="protocol-example-tools"><strong>HOCON 配置示例</strong><Button disabled={!document} onClick={async () => {
        if (!document) return;
        try { await copyText(document.hoconExample); setCopied('已复制 HOCON'); }
        catch { setCopied('复制失败，请选中下方脚本复制'); }
      }}>复制 HOCON</Button><span role="status">{copied}</span>
        <Button href={protocol?.code === 'EDGESOCKET' ? '/sync/cloud-edge/create' : '/sync/online-ingestion'}>
          {protocol?.code === 'EDGESOCKET' ? '去创建云边协同任务' : '去脚本模式创建任务'}</Button></Space>
      {document && <HoconExample example={document.hoconExample} />}
    </div>
  </section>;
}
