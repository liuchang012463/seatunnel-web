import { protocolOptions } from '@/services/protocol';
import { Alert, Button, Tabs } from 'antd';
import { useState } from 'react';
import { useLoad } from '../governance/shared';
import ProtocolDocTab from './ProtocolDocTab';
import ProtocolOverviewTab from './ProtocolOverviewTab';
import './style.less';
export default function ProtocolPage() {
  const data = useLoad(protocolOptions);
  const query = new URLSearchParams(window.location.search);
  const [tab, setTab] = useState(query.get('tab') || 'overview');
  const [code, setCode] = useState(query.get('protocol') || undefined);
  return <div className="governance-page">
    {data.error && <Alert type="error" showIcon message={data.error} action={<Button onClick={data.reload}>重试</Button>} />}
    <Tabs className="governance-tabs" activeKey={tab} onChange={setTab} items={[
      { key: 'overview', label: '协议全景与版本兼容', children: <ProtocolOverviewTab protocols={data.data || []} onDocs={(value) => { setCode(value); setTab('docs'); }} /> },
      { key: 'docs', label: '协议配置手册（HOCON 规则）', children: <ProtocolDocTab protocols={data.data || []} initialCode={code} initialDirection={query.get('direction') || 'SOURCE'} /> },
    ]} />
  </div>;
}
