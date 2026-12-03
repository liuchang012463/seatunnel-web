import { postData, protocolOptions, type Id, type Protocol } from '@/services/protocol';
import { listKeyOptions, type SecurityKey } from '@/services/security';
import { Alert, Divider, Select, Space } from 'antd';
import React, { useEffect, useState } from 'react';
import { protocolCode, type WorkflowEndpoint } from './governanceGraph';

export interface GovernanceEnv {
  encryptionKeyId?: Id | null; encryptionKeyName?: string | null; encryptionKeyVersion?: number | null;
  encryptionAlgorithm?: string | null; encryptionScope?: 'TRANSPORT' | 'FIELD' | 'BOTH' | null; encryptedFields?: string[] | null;
}
export interface GovernanceContext { source?: WorkflowEndpoint | string; target?: WorkflowEndpoint | string; script?: string; fields?: string[] }
export const scopeLabels = { TRANSPORT: '传输链路加密', FIELD: '字段级加密', BOTH: '传输 + 字段双重加密' };
export default function GovernanceEnvFields({ context, value, onChange }: {
  context: GovernanceContext; value?: GovernanceEnv; onChange?: (patch: Partial<GovernanceEnv>) => void;
}) {
  const [protocols, setProtocols] = useState<Protocol[]>([]); const [keys, setKeys] = useState<SecurityKey[]>([]); const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    Promise.all([protocolOptions(), listKeyOptions()]).then(([p, k]) => { if (active) { setProtocols(p || []); setKeys(k || []); } })
      .catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : '无法加载安全配置'); });
    return () => { active = false; };
  }, []);
  const code = (role: 'source' | 'sink', endpoint?: WorkflowEndpoint | string) => {
    if (context.script === undefined) return protocolCode(endpoint);
    const block = context.script.match(new RegExp(`${role}\\s*\\{\\s*([\\w-]+)\\s*\\{`, 'i'));
    return protocolCode(block?.[1] || '');
  };
  const [scriptChain, setScriptChain] = useState<{ source: string[]; target: string[] }>({ source: [], target: [] });
  useEffect(() => {
    if (context.script === undefined) return;
    let live = true; const timer = setTimeout(() => postData<{ source: string[]; target: string[] }>('/api/v1/task-protocol-chain', { hoconContent: context.script }).then((chain) => {
      if (live) setScriptChain(chain || { source: [], target: [] });
    }).catch((reason) => { if (live) setError(reason instanceof Error ? reason.message : '无法识别协议链'); }), 300);
    return () => { live = false; clearTimeout(timer); };
  }, [context.script]);
  const source = code('source', context.source), target = code('sink', context.target);
  const sourceCodes = context.script === undefined ? [source] : scriptChain.source;
  const targetCodes = context.script === undefined ? [target] : scriptChain.target;
  const label = (c: string) => protocols.find((p) => p.code === c)?.name || c || '未识别';
  const selected = keys.find((k) => String(k.id) === String(value?.encryptionKeyId));
  return <div className="flex flex-col gap-3 text-[14px]">
    <Divider orientation="left">当前协议链</Divider>
    {error && <Alert type="error" showIcon message={error} />}
    <div aria-label="当前协议链">{sourceCodes.map(label).join('、') || '未识别来源'} → SeaTunnel 3.0.0 → {targetCodes.map(label).join('、') || '未识别去向'}</div>
    <Space wrap>{sourceCodes.filter(Boolean).map((c) => <a key={'source-' + c} target="_blank" rel="noreferrer" href={`/operations/protocol?tab=docs&protocol=${encodeURIComponent(c)}`}>查看{label(c)}来源配置手册</a>)}
      {targetCodes.filter(Boolean).map((c) => <a key={'sink-' + c} target="_blank" rel="noreferrer" href={`/operations/protocol?tab=docs&protocol=${encodeURIComponent(c)}&direction=SINK`}>查看{label(c)}去向配置手册</a>)}</Space>
    <Divider orientation="left">安全加密</Divider>
    <label>数据加密密钥<Select allowClear aria-label="数据加密密钥" placeholder="请选择密钥" disabled={!onChange} style={{ width: '100%' }}
      value={value?.encryptionKeyId ?? undefined} options={[
        ...keys.map((k) => ({ value: k.id, label: `${k.algorithm}${k.cipherMode && k.algorithm === 'SM4' ? '-' + k.cipherMode : ''} · ${k.name} (v${k.version})` })),
        ...(value?.encryptionKeyId != null && !selected ? [{ value: value.encryptionKeyId, label: `${value.encryptionKeyName || value.encryptionKeyId}（原绑定）`, disabled: true }] : []),
      ]} onChange={(id) => {
        const k = keys.find((item) => String(item.id) === String(id));
        onChange?.({ encryptionKeyId: k?.id ?? null, encryptionKeyName: k?.name ?? null, encryptionKeyVersion: k?.version ?? null,
          encryptionAlgorithm: k ? k.algorithm + (k.algorithm === 'SM4' && k.cipherMode ? '-' + k.cipherMode : '') : null,
          encryptionScope: k ? 'TRANSPORT' : null, encryptedFields: null });
      }} /></label>
    {value?.encryptionKeyId != null && <label>加密范围<Select aria-label="加密范围" disabled={!onChange} style={{ width: '100%' }} value={value.encryptionScope ?? 'TRANSPORT'}
      options={Object.entries(scopeLabels).map(([scope, label]) => ({ value: scope, label }))} onChange={(scope) => onChange?.({ encryptionScope: scope as GovernanceEnv['encryptionScope'], ...(scope === 'TRANSPORT' ? { encryptedFields: null } : {}) })} /></label>}
    {value?.encryptionKeyId != null && value.encryptionScope && value.encryptionScope !== 'TRANSPORT' && <label>敏感加密字段
      <Select aria-label="敏感加密字段" disabled={!onChange} mode={context.fields?.length ? 'multiple' : 'tags'} style={{ width: '100%' }}
        value={value.encryptedFields ?? []} options={context.fields?.map((field) => ({ value: field, label: field }))}
        onChange={(fields) => onChange?.({ encryptedFields: fields })} /></label>}
  </div>;
}
