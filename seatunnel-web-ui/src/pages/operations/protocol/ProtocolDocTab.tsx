import { getData, protocolBase, type Protocol } from '@/services/protocol';
import { Alert, Button, Input, Segmented, Space, Table, Tag, Typography } from 'antd';
import React, { useCallback, useState } from 'react';
import { useLoad } from '../governance/shared';
import type { Direction } from './catalog';

interface Parameter { paramName: string; paramDesc: string; paramType: string; requiredFlag: number; defaultValue?: string; exampleValue?: string }
interface Document { direction: Direction; parameters: Parameter[]; hoconExample: string }
export default function ProtocolDocTab({ protocol, direction, onDirection }: {
  protocol: Protocol; direction: Direction; onDirection: (direction: Direction) => void;
}) {
  const [keyword, setKeyword] = useState('');
  const [copied, setCopied] = useState('');
  const read = useCallback(() => getData<Document>(`${protocolBase}/${protocol.id}/params?direction=${direction}`), [protocol.id, direction]);
  const doc = useLoad(read);
  const document = doc.data?.direction === direction ? doc.data : undefined;
  return <section className="protocol-doc">
    <Space wrap><Tag>{protocol.connectorName}</Tag><span>兼容版本 {String(protocol.parameters?.compatibleVersions || protocol.defaultVersion || '—')}</span>
      {((protocol.parameters?.features || []) as string[]).map((feature) => <Tag key={feature}>{feature}</Tag>)}</Space>
    <Space wrap>
      <Segmented<Direction> aria-label="配置方向" value={direction} onChange={(value) => { onDirection(value); setCopied(''); }} options={[
        { value: 'SOURCE', label: 'Source（来源配置）', disabled: !protocol.supportSource },
        { value: 'SINK', label: 'Sink（去向配置）', disabled: !protocol.supportSink },
      ]} />
      <Input.Search aria-label="搜索配置参数" placeholder="参数名或中文说明" value={keyword} onChange={(event) => setKeyword(event.target.value)} style={{ width: 240 }} />
    </Space>
    {doc.error && <Alert type="error" showIcon message={doc.error} action={<Button onClick={doc.reload}>重试</Button>} />}
    <div className="protocol-doc-scroll">
      <Table<Parameter> rowKey="paramName" size="small" loading={doc.loading} pagination={false}
        dataSource={document?.parameters.filter((p) => `${p.paramName} ${p.paramDesc}`.toLowerCase().includes(keyword.trim().toLowerCase()))} columns={[
          { title: 'HOCON 参数键', dataIndex: 'paramName', render: (name) => <Typography.Text code>{name}</Typography.Text> },
          { title: '类型', dataIndex: 'paramType' }, { title: '必填', dataIndex: 'requiredFlag', render: (flag) => flag ? '是' : '否' },
          { title: '默认值', dataIndex: 'defaultValue', render: (value) => value ?? '—' },
          { title: '示例值', dataIndex: 'exampleValue', render: (value) => value ?? '—' }, { title: '中文说明', dataIndex: 'paramDesc' },
        ]} scroll={{ x: 'max-content' }} />
      <Space className="protocol-example-tools"><strong>HOCON 配置示例</strong><Button disabled={!document} onClick={async () => {
        if (!document) return;
        try { await navigator.clipboard.writeText(document.hoconExample); setCopied('已复制 HOCON'); }
        catch { setCopied('复制失败，请选中下方脚本复制'); }
      }}>复制 HOCON</Button><span role="status">{copied}</span>
        <Button href={protocol.code === 'EDGESOCKET' ? '/sync/cloud-edge/create' : '/sync/online-ingestion'}>
          {protocol.code === 'EDGESOCKET' ? '去创建云边协同任务' : '去脚本模式创建任务'}</Button></Space>
      <pre className="governance-code">{document?.hoconExample}</pre>
    </div>
  </section>;
}
