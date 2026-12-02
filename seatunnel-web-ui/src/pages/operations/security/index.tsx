import { useAccess } from '@umijs/max';
import { Alert, Tabs } from 'antd';
import { useState } from 'react';
import ClientAuthTab from './ClientAuthTab';
import ComplianceOverviewBar from './ComplianceOverviewBar';
import SecurityKeyTab from './SecurityKeyTab';

export default function SecurityPage() {
  const access = useAccess();
  const [revision, setRevision] = useState(0);
  const changed = () => setRevision((value) => value + 1);
  if (!access.canAdmin) {
    return <div className="governance-page"><Alert showIcon type="warning" message="安全加密管理需要管理员权限" /></div>;
  }
  return <div className="governance-page">
    <ComplianceOverviewBar revision={revision} />
    <Tabs className="governance-tabs" destroyOnHidden items={[
      { key: 'keys', label: '国密算法与密钥管理', children: <SecurityKeyTab onChanged={changed} /> },
      { key: 'auth', label: '采集端身份鉴权', children: <ClientAuthTab onChanged={changed} /> },
    ]} />
  </div>;
}
