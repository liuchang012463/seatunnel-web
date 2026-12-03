import { Tabs } from 'antd';
import { useState } from 'react';
import ClientAuthTab from './ClientAuthTab';
import ComplianceOverviewBar from './ComplianceOverviewBar';
import SecurityKeyTab from './SecurityKeyTab';

export default function SecurityPage() {
  const [revision, setRevision] = useState(0);
  const changed = () => setRevision((value) => value + 1);
  return <div className="governance-page">
    <ComplianceOverviewBar revision={revision} />
    <Tabs className="governance-tabs" destroyOnHidden items={[
      { key: 'keys', label: '加密密钥管理', children: <SecurityKeyTab onChanged={changed} /> },
      { key: 'auth', label: '采集端身份鉴权（EdgeSocket Token）', children: <ClientAuthTab onChanged={changed} /> },
    ]} />
  </div>;
}
