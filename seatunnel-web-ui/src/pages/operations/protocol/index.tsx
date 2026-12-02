import { protocolOptions, type Rule, type RuleDraft } from '@/services/protocol';
import { useAccess } from '@umijs/max';
import { Alert, Button, Tabs } from 'antd';
import { useState } from 'react';
import { useLoad } from '../governance/shared';
import ProtocolConvertTab from './ProtocolConvertTab';
import ProtocolRuleTab from './ProtocolRuleTab';
import ProtocolVersionTab from './ProtocolVersionTab';
import SmartParseTab from './SmartParseTab';

export default function ProtocolPage() {
  const access = useAccess();
  const isAdmin = !!access.canAdmin;
  const protocols = useLoad(protocolOptions);
  const [tab, setTab] = useState('parse');
  const [editor, setEditor] = useState<{ serial: number; seed: Partial<RuleDraft>; sample: string; editing?: Rule }>({
    serial: 0, seed: {}, sample: '',
  });
  const openEditor = (seed: Partial<RuleDraft>, sample = '', editing?: Rule) => {
    setEditor((current) => ({ serial: current.serial + 1, seed, sample, editing }));
    setTab('convert');
  };

  return <div className="governance-page">
    {protocols.error && <Alert showIcon type="error" message={protocols.error}
      action={<Button onClick={protocols.reload}>重试</Button>} />}
    <Tabs className="governance-tabs" activeKey={tab} onChange={setTab} destroyOnHidden items={[
      { key: 'parse', label: '智能协议解析', children: <SmartParseTab isAdmin={isAdmin}
        onChanged={protocols.reload} onConvert={openEditor} /> },
      { key: 'convert', label: '接入协议转换', children: <ProtocolConvertTab key={editor.serial}
        protocols={protocols.data || []} seed={editor.seed} sample={editor.sample} editing={editor.editing}
        isAdmin={isAdmin} onSaved={() => {
          setEditor((current) => ({ serial: current.serial + 1, seed: {}, sample: '' }));
          setTab('rules');
        }} /> },
      { key: 'versions', label: '协议版本兼容', children: <ProtocolVersionTab protocols={protocols.data || []}
        isAdmin={isAdmin} onChanged={protocols.reload} /> },
      { key: 'rules', label: '协议规则管理', children: <ProtocolRuleTab protocols={protocols.data || []}
        isAdmin={isAdmin} onEdit={(rule) => openEditor(rule, '', rule)} onCreate={() => openEditor({})} /> },
    ]} />
  </div>;
}
