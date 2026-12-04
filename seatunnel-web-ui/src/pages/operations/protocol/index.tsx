import { protocolCatalog, queryPath } from '@/services/protocol';
import { history, useLocation } from '@umijs/max';
import { Alert, Button, Drawer, Tabs } from 'antd';
import { useLoad } from '../governance/shared';
import type { OpenManual } from './catalog';
import ProtocolDocTab from './ProtocolDocTab';
import ProtocolListTab from './ProtocolListTab';
import ProtocolOverviewTab from './ProtocolOverviewTab';
import './style.less';

export default function ProtocolPage() {
  const result = useLoad(protocolCatalog);
  const { pathname, search } = useLocation();
  const query = new URLSearchParams(search);
  const tab = query.get('tab') === 'docs' ? 'docs' : 'overview';
  const protocols = result.data?.protocols ?? [];
  const protocol = tab === 'docs' ? protocols.find((item) => item.code === query.get('protocol')) : undefined;
  const direction = protocol && (!protocol.supportSource || (query.get('direction') === 'SINK' && protocol.supportSink))
    ? 'SINK' : 'SOURCE';
  const manualPath: OpenManual = (code, role) => history.push(queryPath(pathname, { tab: 'docs', protocol: code, direction: role }));
  return <div className="governance-page">
    {result.error && <Alert type="error" showIcon message={result.error} action={<Button onClick={result.reload}>重试</Button>} />}
    <Tabs className="governance-tabs" activeKey={tab} onChange={(key) => history.push(queryPath(pathname, { tab: key === 'docs' ? key : undefined }))} items={[
      { key: 'overview', label: '协议全景', children: <ProtocolOverviewTab catalog={result.data} loading={result.loading} failed={!!result.error} onDocs={manualPath} /> },
      { key: 'docs', label: '协议列表与配置手册', children: <ProtocolListTab protocols={protocols} loading={result.loading} onDocs={manualPath} /> },
    ]} />
    <Drawer open={!!protocol} width={900} title={protocol ? `${protocol.name} 配置手册` : '配置手册'}
      onClose={() => history.replace(queryPath(pathname, { tab: 'docs' }))}>
      {protocol && <ProtocolDocTab key={protocol.code} protocol={protocol} direction={direction}
        onDirection={(role) => history.replace(queryPath(pathname, { tab: 'docs', protocol: protocol.code, direction: role }))} />}
    </Drawer>
  </div>;
}
