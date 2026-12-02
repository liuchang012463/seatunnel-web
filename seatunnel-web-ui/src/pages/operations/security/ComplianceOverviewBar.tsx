import StatusChip from '@/components/StatusChip';
import { securityOverview } from '@/services/security';
import { Alert, Button, Card, Space, Spin, Statistic } from 'antd';
import { useCallback } from 'react';
import { useLoad } from '../governance/shared';

export default function ComplianceOverviewBar({ revision }: { revision: number }) {
  const read = useCallback(() => securityOverview(), [revision]);
  const overview = useLoad(read);
  if (overview.error) return <Alert showIcon type="error" message={overview.error}
    action={<Button onClick={overview.reload}>重试</Button>} />;
  if (!overview.data) return <Spin aria-label="加载安全概览" />;
  const stats = overview.data;
  return <section aria-label="安全合规概览" className="governance-overview">
    <Card size="small" title="国密引擎与静态保护">
      <Space wrap><StatusChip tone={stats.cryptoSelfCheckStatus === 'READY' ? 'success' : 'error'}
        label={stats.cryptoSelfCheckStatus === 'READY' ? '国密自检就绪' : '国密自检失败'} />
        <StatusChip tone={stats.staticEncryptionEnabled ? 'success' : 'warning'}
          label={stats.staticEncryptionEnabled ? 'AES-GCM 静态保护已启用' : '静态保护不可用'} /></Space>
    </Card>
    <Card size="small"><Statistic title="启用中密钥数" value={stats.activeKeyCount} />
      <div>30 天内到期：{stats.expiringKeyCount}</div></Card>
    <Card size="small"><Statistic title="已授权采集端数" value={stats.authorizedClientCount} />
      <div>已吊销：{stats.revokedClientCount}</div></Card>
    <Card size="small"><Statistic title="任务加密配置率" value={stats.configuredTaskPercentage} suffix="%" />
      <div>{stats.configuredTaskCount} / {stats.totalTaskCount}；仅配置，不代表链路生效</div></Card>
  </section>;
}
