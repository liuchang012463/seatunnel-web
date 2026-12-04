import { protocolCatalog, queryPath } from '@/services/protocol';
import { history, useLocation } from '@umijs/max';
import { Alert, Button, Modal, Tabs } from 'antd';
import { useLoad } from '../governance/shared';
import { typeLabels, type Direction, type OpenManual } from './catalog';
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
  const components = result.data?.components ?? [];
  const code = query.get('protocol')?.toUpperCase();
  const protocol = protocols.find((item) => item.code === code);
  const component = !protocol ? components.find((item) => item.code === code) : undefined;
  const requested = query.get('direction')?.toUpperCase() as Direction | undefined;
  const direction = component?.direction ?? (protocol ? (
    !protocol.supportSource || (requested === 'SINK' && protocol.supportSink) ? 'SINK' : 'SOURCE'
  ) : requested && Object.prototype.hasOwnProperty.call(typeLabels, requested) ? requested : 'SOURCE');
  const manualPath: OpenManual = (name, role) => history.push(queryPath(pathname, {
    tab: tab === 'docs' ? 'docs' : undefined, protocol: name, direction: role,
  }));
  const closeManual = () => history.replace(queryPath(pathname, {
    tab: tab === 'docs' ? 'docs' : undefined,
    direction: tab === 'docs' && direction !== 'SOURCE' ? direction : undefined,
  }));
  const changeDirection = (role: Direction) => history.replace(queryPath(pathname, {
    tab: 'docs', protocol: protocol?.code, direction: role,
  }));
  return <div className="governance-page">
    {result.error && <Alert type="error" showIcon message={result.error} action={<Button onClick={result.reload}>重试</Button>} />}
    <Tabs className="governance-tabs" activeKey={tab}
      onChange={(key) => history.push(queryPath(pathname, { tab: key === 'docs' ? key : undefined }))} items={[
        { key: 'overview', label: '协议全景', children: <ProtocolOverviewTab catalog={result.data} loading={result.loading} failed={!!result.error} onDocs={manualPath} /> },
        { key: 'docs', label: '协议列表与配置手册', children:
          <ProtocolListTab protocols={protocols} components={components} loading={result.loading} direction={direction} onDirection={changeDirection} onDocs={manualPath} /> },
      ]} />
    <Modal className="protocol-manual-modal" open={!!(protocol || component)} centered width="min(1200px, 88vw)"
      title={`${protocol?.name ?? component?.name ?? ''} 配置手册`} footer={null} onCancel={closeManual} destroyOnClose>
      {protocol && <ProtocolDocTab key={protocol.code} protocol={protocol} direction={direction} onDirection={(role) => history.replace(queryPath(pathname, {
        tab: tab === 'docs' ? 'docs' : undefined, protocol: protocol.code, direction: role,
      }))} />}
      {component && <ProtocolDocTab key={component.code} component={component} direction={direction} />}
    </Modal>
  </div>;
}
