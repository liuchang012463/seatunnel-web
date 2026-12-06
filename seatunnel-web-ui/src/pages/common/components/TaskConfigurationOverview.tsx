import { apiPrefix as batchDefinitions } from '@/pages/batch-link-up/api';
import CodeBlockWithCopy from '@/pages/batch-link-up/workflow/operator/CodeBlockWithCopy';
import { apiPrefix as streamingDefinitions } from '@/pages/stream-link-up/api';
import { readTaskDefinition, type TaskKind } from '@/pages/common/workflow/TaskDefinitionView';
import { scopeLabels } from '@/pages/common/workflow/GovernanceEnvFields';
import HttpUtils from '@/utils/HttpUtils';
import { Alert, Button, Collapse, Descriptions, Spin, Table } from 'antd';
import React, { useEffect, useState } from 'react';

type Mapping = { source?: string; target?: string };
type DefinitionResponse = NonNullable<Awaited<ReturnType<typeof readTaskDefinition>>>;
type Summary = DefinitionResponse & {
  id?: string | number;
  executionMode?: string;
  scheduleStatus?: string;
  cronExpression?: string;
  nextScheduleTime?: string;
};
type Overview = {
  tables?: Mapping[];
  hocon?: string;
  selection?: { mode?: string; keyword?: string; namespace?: string; sourceTopic?: string; targetTopic?: string };
};

const labels: Record<string, string> = {
  GUIDE_SINGLE: '单表全量', GUIDE_SINGLE_INCREMENTAL: '单表增量',
  GUIDE_MULTI: '多表同步', SCRIPT: '自定义脚本', FILE_SYNC: '文件同步',
};
const matchLabels: Record<string, string> = { '1': '自定义', '2': '正则匹配', '3': '精准匹配', '4': '整库同步' };

function configuration(kind: TaskKind, id: string, includeHocon: boolean, signal: AbortSignal) {
  const prefix = kind === 'STREAMING' ? streamingDefinitions : batchDefinitions;
  return HttpUtils.get<Overview>(
    `${prefix}/${encodeURIComponent(id)}/configuration${includeHocon ? '?includeHocon=true' : ''}`,
    { signal, skipErrorHandler: true },
  ).then((response) => {
    if (response?.code !== 0 || !response.data) throw new Error('无法读取配置');
    return response.data;
  });
}

export default function TaskConfigurationOverview({ item, kind }: { item: Summary; kind: TaskKind }) {
  const id = String(item.id ?? '');
  const [summary, setSummary] = React.useState<DefinitionResponse | null>();
  const [overview, setOverview] = useState<Overview>();
  const [loadFailed, setLoadFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const [scriptOpen, setScriptOpen] = useState(false);
  const [script, setScript] = useState<Overview>();
  const [scriptFailed, setScriptFailed] = useState(false);
  const [retryScript, setRetryScript] = useState(0);

  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    setLoadFailed(false);
    readTaskDefinition(kind, id, controller.signal).then(
      (definition) => { if (!controller.signal.aborted) setSummary(definition); },
      () => { if (!controller.signal.aborted) setLoadFailed(true); },
    );
    configuration(kind, id, false, controller.signal).then(
      (definition) => { if (!controller.signal.aborted) setOverview(definition); },
      () => { if (!controller.signal.aborted) setLoadFailed(true); },
    );
    return () => controller.abort();
  }, [id, kind, reload]);

  useEffect(() => {
    if (!id || !scriptOpen || script) return;
    const controller = new AbortController();
    setScriptFailed(false);
    configuration(kind, id, true, controller.signal).then(
      (data) => { if (!controller.signal.aborted) setScript(data); },
      () => { if (!controller.signal.aborted) setScriptFailed(true); },
    );
    return () => controller.abort();
  }, [id, kind, retryScript, script, scriptOpen]);

  // The list can have enriched datasource/schedule labels missing from the definition response.
  const current: Summary = { ...item, ...Object.fromEntries(
    Object.entries(summary ?? {}).filter(([, value]) => value != null),
  ) };
  const source = current.sourceDatasourceName || current.sourceType || '—';
  const target = current.sinkDatasourceName || current.sinkType || '—';
  const online = current.releaseState === 'ONLINE' ? '已上线'
    : current.releaseState === 'OFFLINE' ? '已下线' : current.releaseState || '—';
  const selection = overview?.selection;
  const hasDynamicScope = selection?.mode === '2' || selection?.mode === '4' || selection?.sourceTopic || selection?.targetTopic;
  const mappings = overview?.tables?.length ? overview.tables : (
    hasDynamicScope ? [] :
    current.sourceTable || current.sinkTable ? [{ source: current.sourceTable, target: current.sinkTable }] : []
  );
  const governance = current.governance;
  const executionMode = current.executionMode || (current.cronExpression ? 'AUTO' : 'MANUAL');

  return (
    <section className="h-full overflow-auto p-4" aria-label="配置与信息">
      <div className="space-y-4 rounded-lg border border-[var(--st-color-line)] bg-[var(--st-color-bg-panel)] p-4">
        <h3 className="m-0 text-base font-semibold">配置与信息</h3>
        {summary === null && <Alert type="warning" showIcon message="任务已删除" />}
        {loadFailed && <Alert type="warning" showIcon message="部分配置未能读取"
          action={<Button size="small" onClick={() => setReload((count) => count + 1)}>重试配置</Button>} />}
        <Descriptions size="small" column={2} items={[
          { key: 'job', label: '任务名称', children: current.jobName || '—' },
          { key: 'id', label: '定义 ID', children: id || '—' },
          { key: 'mode', label: '任务模式', children: labels[current.mode ?? ''] ?? current.mode ?? '—' },
          { key: 'state', label: '发布状态', children: online },
          { key: 'src', label: '来源数据源', children: source },
          { key: 'dst', label: '目标数据源', children: target },
          ...(selection?.mode && matchLabels[selection.mode] ? [{
            key: 'match', label: '表匹配方式', children: [matchLabels[selection.mode], selection.keyword].filter(Boolean).join(' · '),
          }] : []),
          ...(selection?.namespace ? [{ key: 'namespace', label: '来源数据库 / Schema', children: selection.namespace }] : []),
          ...(selection?.sourceTopic ? [{ key: 'sourceTopic', label: '来源主题', children: selection.sourceTopic }] : []),
          ...(selection?.targetTopic ? [{ key: 'targetTopic', label: '目标主题', children: selection.targetTopic }] : []),
          { key: 'desc', label: '任务说明', span: 2, children: current.jobDesc || '—' },
          ...(governance?.encryptionKeyId != null ? [{
            key: 'encryption', label: '安全加密', span: 2,
            children: [governance.encryptionAlgorithm, governance.encryptionKeyName
              && (governance.encryptionKeyName + (governance.encryptionKeyVersion ? ' v' + governance.encryptionKeyVersion : '')),
            governance.encryptionScope && scopeLabels[governance.encryptionScope],
            governance.encryptedFields?.join('、')].filter(Boolean).join(' · '),
          }] : []),
        ]} />
        {mappings.length > 0 && (
          <section aria-label={current.mode === 'FILE_SYNC' ? '目录映射' : '表映射'}>
            <h4 className="mb-2 text-sm font-semibold">{current.mode === 'FILE_SYNC' ? '目录映射' : '表映射'}</h4>
            <Table rowKey="key" size="small"
              dataSource={mappings.map((mapping, index) => ({ ...mapping, key: JSON.stringify([mapping.source, mapping.target, index]) }))}
              pagination={mappings.length > 10 ? { pageSize: 10, showSizeChanger: false } : false}
              columns={[
                { title: current.mode === 'FILE_SYNC' ? '来源路径' : '来源表 / 文件', dataIndex: 'source', render: (value) => value || '—' },
                { title: current.mode === 'FILE_SYNC' ? '目标路径' : '目标表', dataIndex: 'target', render: (value) => value || '—' },
              ]}
            />
          </section>
        )}
        <Descriptions title="调度计划" size="small" column={2} items={[
          { key: 'type', label: '执行方式', children: kind === 'STREAMING' ? '持续运行'
            : executionMode === 'AUTO' ? '自动调度' : '手动触发' },
          ...(kind === 'BATCH' && executionMode === 'AUTO' ? [
            { key: 'cron', label: 'Cron 表达式', children: current.cronExpression || '—' },
            { key: 'next', label: '下次调度', children: current.nextScheduleTime || '—' },
          ] : []),
        ]} />
        <Collapse onChange={(keys) => setScriptOpen(keys.includes('script'))} items={[{
          key: 'script', label: 'HOCON 预览',
          children: scriptFailed ? <Alert type="error" showIcon message="暂时无法生成脚本预览"
            action={<Button size="small" onClick={() => setRetryScript((count) => count + 1)}>重试脚本</Button>} />
            : !script ? <Spin aria-label="正在生成脚本预览" />
              : script.hocon ? <CodeBlockWithCopy content={script.hocon} height={320} title="HOCON" />
                : <span>此任务暂无可预览的 HOCON。</span>,
        }]} />
      </div>
    </section>
  );
}
