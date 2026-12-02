import { listRuleOptions, protocolOptions, scriptRuleOptions, type Id, type Mapping, type Protocol, type Rule } from '@/services/protocol';
import { listCredentialOptions, listKeyOptions, type ClientCredential, type SecurityKey } from '@/services/security';
import { Alert, App, Button, Divider, Select, Space } from 'antd';
import React, { useEffect, useState } from 'react';
import { protocolCode, type WorkflowEndpoint } from './governanceGraph';

export interface GovernanceEnv {
  protocolRuleId?: Id | null;
  protocolRuleName?: string | null;
  protocolVersion?: string | null;
  protocolRuleApplied?: boolean | null;
  encryptionKeyId?: Id | null;
  encryptionKeyName?: string | null;
  encryptionKeyVersion?: number | null;
  encryptionAlgorithm?: string | null;
  encryptionScope?: 'TRANSPORT' | 'FIELD' | 'BOTH' | null;
  encryptedFields?: string[] | null;
  clientAuthId?: Id | null;
  clientAuthName?: string | null;
}

export interface GovernanceContext {
  source?: WorkflowEndpoint | string;
  target?: WorkflowEndpoint | string;
  script?: string;
  fields?: string[];
  apply?: (mappings: Mapping[]) => void;
}

export const scopeLabels = { TRANSPORT: '传输链路加密', FIELD: '字段级加密', BOTH: '传输 + 字段双重加密' };

const sameId = (left?: Id | null, right?: Id | null) => left != null && right != null && String(left) === String(right);

export default function GovernanceEnvFields({ context, value, onChange }: {
  context: GovernanceContext; value?: GovernanceEnv; onChange?: (patch: Partial<GovernanceEnv>) => void;
}) {
  const { modal } = App.useApp();
  const [sourceCodes, setSourceCodes] = useState<string[]>([]);
  const [targetCodes, setTargetCodes] = useState<string[]>([]);
  const [rules, setRules] = useState<Rule[]>([]);
  const [protocolsByCode, setProtocolsByCode] = useState<Record<string, Protocol>>({});
  const [keys, setKeys] = useState<SecurityKey[]>([]);
  const [clients, setClients] = useState<ClientCredential[]>([]);
  const [loadError, setLoadError] = useState('');
  const [ruleError, setRuleError] = useState('');
  const [applyFeedback, setApplyFeedback] = useState<{ message: string; type: 'success' | 'error' }>();
  const sourceCode = protocolCode(context.source);
  const targetCode = protocolCode(context.target);
  const script = context.script;
  const selectedRule = rules.find((rule) => sameId(rule.id, value?.protocolRuleId));
  const selectedKey = keys.find((key) => sameId(key.id, value?.encryptionKeyId));

  useEffect(() => {
    let current = true;
    Promise.all([protocolOptions(), listKeyOptions(), listCredentialOptions()]).then(([protocols, availableKeys, credentials]) => {
      if (!current) return;
      setProtocolsByCode(Object.fromEntries((protocols || []).map((protocol) => [protocol.code, protocol])));
      setKeys(availableKeys || []);
      setClients(credentials || []);
    }).catch((error) => {
      if (current) setLoadError(error instanceof Error ? error.message : '无法加载协议和安全选项');
    });
    return () => { current = false; };
  }, []);

  useEffect(() => {
    let current = true;
    setRules([]);
    setRuleError('');
    setSourceCodes(sourceCode ? [sourceCode] : []);
    setTargetCodes(targetCode ? [targetCode] : []);
    const timeout = setTimeout(async () => {
      try {
        if (script !== undefined) {
          if (!script.trim()) return;
          const result = await scriptRuleOptions(script);
          if (!current) return;
          setSourceCodes(result?.source || []);
          setTargetCodes(result?.target || []);
          setRules(result?.rules || []);
        } else if (sourceCode && targetCode) {
          const options = await listRuleOptions([sourceCode], [targetCode]);
          if (current) setRules(options || []);
        }
      } catch (error) {
        if (current) setRuleError(error instanceof Error ? error.message : '无法加载匹配规则');
      }
    }, script === undefined ? 0 : 350);
    return () => { current = false; clearTimeout(timeout); };
  }, [sourceCode, targetCode, script]);

  const chooseRule = (id?: Id) => {
    const rule = rules.find((row) => sameId(row.id, id));
    setApplyFeedback(undefined);
    onChange?.({ protocolRuleId: rule?.id ?? null, protocolVersion: rule?.sourceVersion ?? null,
      protocolRuleName: rule?.name ?? null, protocolRuleApplied: null });
  };
  const chooseKey = (id?: Id) => {
    const key = keys.find((row) => sameId(row.id, id));
    onChange?.({ encryptionKeyId: key?.id ?? null, encryptionKeyName: key?.name ?? null,
      encryptionKeyVersion: key?.version ?? null,
      encryptionAlgorithm: key ? key.algorithm + (key.algorithm === 'SM4' && key.cipherMode ? '-' + key.cipherMode : '') : null,
      encryptionScope: key ? 'TRANSPORT' : null, encryptedFields: null });
  };
  const chooseClient = (id?: Id) => {
    const client = clients.find((row) => sameId(row.id, id));
    onChange?.({ clientAuthId: client?.id ?? null, clientAuthName: client?.name ?? null });
  };

  const chainSide = (codes: string[], side: 'source' | 'target') => {
    const ruleProtocolId = side === 'source' ? selectedRule?.sourceProtocolId : selectedRule?.targetProtocolId;
    const ruleVersion = side === 'source' ? selectedRule?.sourceVersion : selectedRule?.targetVersion;
    return codes.map((code) => {
      const protocol = protocolsByCode[code];
      let version: string | null | undefined;
      if (value?.protocolRuleId == null) {
        version = protocol?.defaultVersion;
      } else if (selectedRule) {
        version = sameId(protocol?.id, ruleProtocolId) ? ruleVersion : undefined;
      } else if (side === 'source' && codes.length === 1) {
        // 原绑定只保存了源版本，不能用当前默认版本给旧任务补齐未知端点。
        version = value.protocolVersion;
      }
      const name = protocol?.name || code;
      return version ? `${name} (${version})` : name;
    }).join('、');
  };

  return <div className="flex flex-col gap-3 text-[14px]">
    <Divider orientation="left">协议适配</Divider>
    {loadError && <Alert showIcon type="error" message={loadError} />}
    {ruleError && <Alert showIcon type="error" message={ruleError} />}
    <div aria-label="当前协议链">{chainSide(sourceCodes, 'source') || '未识别来源'}
      {' → SeaTunnel → '}{chainSide(targetCodes, 'target') || '未识别去向'}</div>
    <label>协议规则及版本
      <Select allowClear aria-label="协议规则及版本" placeholder="无（直通映射）" disabled={!onChange} style={{ width: '100%' }}
        value={value?.protocolRuleId ?? undefined} options={[
          ...rules.map((row) => ({ value: row.id, label: row.name + ' · ' + row.sourceVersion })),
          ...(value?.protocolRuleId != null && !selectedRule ? [{ value: value.protocolRuleId,
            label: (value.protocolRuleName || value.protocolRuleId) + ' · ' + (value.protocolVersion || '已绑定'), disabled: true }] : []),
        ]} onChange={chooseRule} />
    </label>
    {context.apply && !!selectedRule?.fieldMappings.length && <Button disabled={!onChange} onClick={() => modal.confirm({
      title: '应用规则映射到字段配置？', content: '本操作会更新当前链路的字段映射，保存任务后才生效。',
      okText: '确认应用', cancelText: '取消',
      onOk: () => {
        try {
          context.apply?.(selectedRule.fieldMappings);
          onChange?.({ protocolRuleApplied: true });
          setApplyFeedback({ message: '已回填字段映射，请核对后保存任务。', type: 'success' });
        } catch (error) {
          setApplyFeedback({ message: error instanceof Error ? error.message : '无法应用字段映射', type: 'error' });
        }
      },
    })}>应用规则映射到字段配置</Button>}
    {applyFeedback && <Alert showIcon type={applyFeedback.type} message={applyFeedback.message} />}
    <Divider orientation="left">安全加密</Divider>
    <Alert showIcon type="info" message="仅保存任务策略，不执行加密或采集端鉴权，不影响任务启动。" />
    <label>加密算法与密钥
      <Select allowClear aria-label="加密算法与密钥" placeholder="不加密（默认）" disabled={!onChange} style={{ width: '100%' }}
        value={value?.encryptionKeyId ?? undefined} options={[
          ...keys.map((row) => ({ value: row.id, label: '[' + row.algorithm
            + (row.algorithm === 'SM4' && row.cipherMode ? '-' + row.cipherMode : '') + '] ' + row.name + ' (v' + row.version + ')' })),
          ...(value?.encryptionKeyId != null && !selectedKey ? [{ value: value.encryptionKeyId,
            label: (value.encryptionKeyName || value.encryptionKeyId) + '（原绑定）', disabled: true }] : []),
        ]} onChange={chooseKey} />
    </label>
    {value?.encryptionKeyId != null && <label>加密范围
      <Select aria-label="加密范围" disabled={!onChange} style={{ width: '100%' }} value={value.encryptionScope ?? 'TRANSPORT'}
        options={Object.entries(scopeLabels).map(([scope, label]) => ({
          value: scope, label, disabled: (selectedKey?.algorithm || value.encryptionAlgorithm) === 'TLCP' && scope !== 'TRANSPORT',
        }))} onChange={(scope) => onChange?.({ encryptionScope: scope as GovernanceEnv['encryptionScope'],
          ...(scope === 'TRANSPORT' ? { encryptedFields: null } : {}) })} />
    </label>}
    {value?.encryptionKeyId != null && value.encryptionScope && value.encryptionScope !== 'TRANSPORT' && <label>敏感加密字段
      <Select mode={context.fields?.length ? 'multiple' : 'tags'} aria-label="敏感加密字段" disabled={!onChange}
        tokenSeparators={[',', '，']} style={{ width: '100%' }} value={value.encryptedFields ?? []}
        options={[...new Set([...(context.fields || []), ...(value.encryptedFields || [])])].map((field) => ({ value: field, label: field }))}
        onChange={(fields) => onChange?.({ encryptedFields: fields })} />
    </label>}
    <Space direction="vertical" size={0}><label htmlFor="governance-client-auth">采集端身份鉴权</label></Space>
    <Select id="governance-client-auth" aria-label="采集端身份鉴权" allowClear placeholder="不启用（默认）" disabled={!onChange}
      value={value?.clientAuthId ?? undefined} options={[
        ...clients.map((row) => ({ value: row.id, label: row.name })),
        ...(value?.clientAuthId != null && !clients.some((row) => sameId(row.id, value.clientAuthId))
          ? [{ value: value.clientAuthId, label: (value.clientAuthName || value.clientAuthId) + '（原绑定）', disabled: true }] : []),
      ]} onChange={chooseClient} />
  </div>;
}
