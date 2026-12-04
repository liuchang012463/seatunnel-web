import { LIST_PAGINATION } from '@/config/pagination';
import { cloudBase, type CloudTask, type EdgeConfig } from '@/services/cloud-edge';
import { dataSourceTypeLabel } from '@/constants/dataSourceTaxonomy';
import { TASK_DETAILS_ACTION, taskDetailsTitle } from '@/pages/common/utils/taskDetails';
import { deleteData, getData, postData, type Id } from '@/services/protocol';
import { history, useAccess, useModel } from '@umijs/max';
import { Alert, Button, Descriptions, Drawer, Input, Select, Space, Spin, Tabs, Statistic } from 'antd';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ConfirmDelete, GovernanceCellText, GovernanceMoreActions, GovernanceStatus, GovernanceTable, useLoad, usePanelAction } from '../operations/governance/shared';

import VirtualLogRows, { splitLogLines } from '@/components/VirtualLogRows';
import { ErrorLogPanel } from '@/pages/common/components/JobErrorLog';
import type { JobLogErrorPage, JobLogTailPage } from '@/services/jobLog';
import HttpUtils from '@/utils/HttpUtils';

const liveStatuses = ['RUNNING', 'STARTING', 'STOPPING', 'UNKNOWN'];
function targetLabel(task: CloudTask) {
  let location: string | undefined;
  try {
    const sink = JSON.parse(task.sinkConfigJson || '{}');
    location = sink?.targetTableName || sink?.topic || sink?.index;
  } catch {
    // A legacy row with incomplete connector settings still has a readable task overview.
  }
  return [task.sinkDatasourceName || dataSourceTypeLabel(task.sinkType), location].filter(Boolean).join(' · ') || '—';
}

export default function CloudEdgeTasksTab({ active, focusTask, tasks, configs, loading, onPoll, onChanged, onConfigure, onCloseFocus }: {
  active: boolean; tasks: CloudTask[]; configs: EdgeConfig[]; loading: boolean; onPoll: () => void; onChanged: () => void;
  onConfigure: (row: CloudTask) => void; focusTask?: Id; onCloseFocus: () => void;
}) {
  const access = useAccess(); const { initialState } = useModel('@@initialState');
  const [keyword, setKeyword] = useState(''); const [status, setStatus] = useState<string>();
  const [deleting, setDeleting] = useState<CloudTask>();
  const [detailId, setDetailId] = useState<Id>();
  const detail = tasks.find((row) => String(row.id) === String(focusTask ?? detailId));
  const closeDetail = () => {
    setDetailId(undefined);
    if (focusTask) onCloseFocus();
  };
  const [page, setPage] = useState(1);
  const [size, setSize] = useState<number>(LIST_PAGINATION.single.pageSize);
  const action = usePanelAction(onChanged);
  const shouldPoll = active && !detail && !deleting && !action.busy
    && tasks.some((task) => liveStatuses.includes(task.status));
  useEffect(() => {
    if (!shouldPoll) return;
    // Ant Tabs 保留已访问的面板，只有任务页签可见时才静默更新任务状态。
    const timer = setInterval(() => { if (!document.hidden) onPoll(); }, 10000);
    return () => clearInterval(timer);
  }, [onPoll, shouldPoll]);
  const filtered = tasks.filter((task) => task.name.includes(keyword) && (!status || task.status === status));
  const canEdit = (row: CloudTask) => access.canAdmin || String(row.createUserId) === String(initialState?.currentUser?.userid);
  return <>
    <GovernanceTable<CloudTask> minTableWidth={1060} rows={filtered.slice((page - 1) * size, page * size)} total={filtered.length} page={page} pageSize={size} onPage={(p, s) => { setPage(s === size ? p : 1); setSize(s); }} loading={loading}
      error={action.error} onRetry={onChanged} toolbar={<div className="edge-access-tools"><Space wrap>
        <Input.Search aria-label="搜索云边任务" placeholder="任务名称" value={keyword} onChange={(e) => { setKeyword(e.target.value); setPage(1); }} />
        <Select allowClear aria-label="运行状态筛选" placeholder="全部状态" style={{ width: 160 }} value={status} options={['CREATED', 'STARTING', 'RUNNING', 'STOPPING', 'CANCELED', 'FINISHED', 'FAILED'].map((value) => ({ value, label: { CREATED: '待启动', STARTING: '启动中', RUNNING: '运行中', STOPPING: '停止中', CANCELED: '已停止', FINISHED: '已结束', FAILED: '失败' }[value] }))} onChange={(value) => { setStatus(value); setPage(1); }} />
      </Space><Space><Button onClick={onChanged}>刷新</Button>
        <Button type="primary" onClick={() => history.push('/sync/cloud-edge/create')}>新建云边协同任务</Button>
      </Space></div>} columns={[
        { title: '任务名称', dataIndex: 'name', width: '29%', render: (value) => <GovernanceCellText>{value}</GovernanceCellText> },
        { title: '同步模式', dataIndex: 'syncMode', width: 104, render: (value) => value === 'FULL' ? '全量镜像同步' : '增量差异同步' },
        { title: '监听地址', dataIndex: 'endpoint', width: '29%', render: (value) => <GovernanceCellText>{value}</GovernanceCellText> },
        { title: '安全配置', width: 156, render: (_, row) => row.encryptionKeyId ? 'Token + AES-256-GCM' : 'Token' },
        { title: '目标去向', width: '42%', render: (_, row) => <GovernanceCellText>{targetLabel(row)}</GovernanceCellText> },
        { title: '运行状态', dataIndex: 'status', width: 90, render: (value) => <GovernanceStatus status={value} /> },
        { title: '边缘配置数', width: 90, align: 'center', render: (_, row) => configs.filter((c) => String(c.cloudEdgeTaskId) === String(row.id) || String(c.id) === String(row.edgeAgentConfigId)).length },
        { title: '操作', width: 320, fixed: 'right', render: (_, row) => <Space size={0}>
          {canEdit(row) && <Button type="link" loading={action.busy} onClick={() => action.run(() => postData(`${cloudBase}/${row.id}/${liveStatuses.includes(row.status) ? 'stop' : 'start'}`))}>{liveStatuses.includes(row.status) ? '停止' : '启动'}</Button>}
          {canEdit(row) && <Button type="link" onClick={() => onConfigure(row)}>{row.edgeAgentConfigId ? '边缘部署' : '配置边缘端'}</Button>}
          <Button type="link" onClick={() => setDetailId(row.id)}>{TASK_DETAILS_ACTION}</Button>
          {canEdit(row) && <GovernanceMoreActions items={[
            { key: 'edit', label: '编辑', onClick: () => history.push('/sync/cloud-edge/' + row.id + '/detail') },
            { key: 'delete', label: '删除', danger: true, onClick: () => setDeleting(row) },
          ]} />}
        </Space> },
      ]} />
    {deleting && <ConfirmDelete title={'删除云边任务：' + deleting.name} onClose={() => setDeleting(undefined)}
      onConfirm={async () => { await deleteData(`${cloudBase}/${deleting.id}`); onChanged(); }} />}
    {active && detail && <Drawer open width="min(900px, 76vw)" title={taskDetailsTitle(detail.name)} onClose={closeDetail}
      extra={<GovernanceStatus status={detail.status} />}>
      <Tabs key={`${detail.id}-${focusTask ? 'metrics' : 'detail'}`}
        defaultActiveKey={focusTask ? 'metrics' : detail.status === 'FAILED' ? 'errors' : 'config'} items={[
        { key: 'config', label: '配置与信息', children: <Descriptions size="small" column={2} items={[
          { key: 'name', label: '任务名称', children: detail.name },
          { key: 'source', label: '来源', children: '边缘 Agent' },
          { key: 'sink', label: '目标去向', children: targetLabel(detail) },
          { key: 'endpoint', label: '监听地址', children: detail.endpoint || '—' },
          { key: 'mode', label: '同步模式', children: detail.syncMode === 'FULL' ? '全量镜像同步' : '增量差异同步' },
          { key: 'security', label: '安全配置', children: detail.encryptionKeyId ? 'Token + AES-256-GCM' : 'Token' },
        ]} /> },
        { key: 'metrics', label: '运行监控', children: <TaskMetrics id={detail.id} /> },
        { key: 'logs', label: '运行日志', children: <CloudLogPanel id={detail.id} /> },
        { key: 'errors', label: '报错日志', children: <CloudErrorLog id={detail.id} /> },
        { key: 'hocon', label: 'HOCON', children: <CloudHocon id={detail.id} /> },
      ]} />
    </Drawer>}
  </>;
}

function CloudHocon({ id }: { id: Id }) {
  const result = useLoad(useCallback(() => getData<string>(`${cloudBase}/${id}/hocon`), [id]));
  if (result.loading) return <Spin />;
  if (result.error) return <Alert type="error" showIcon message="无法读取 HOCON"
    action={<Button size="small" onClick={result.reload}>重试</Button>} />;
  return <pre className="governance-code">{result.data || '暂无 HOCON'}</pre>;
}

type CloudLogPage = Pick<JobLogTailPage, 'content' | 'startCursor' | 'endCursor' | 'hasOlder' | 'hasNewer'>;

async function fetchCloudLog<T>(path: string): Promise<T> {
  const response = await HttpUtils.get<T>(path, { skipErrorHandler: true });
  if (response?.code !== 0 || response.data == null) {
    throw new Error(response?.msg || '读取云边日志失败');
  }
  return response.data;
}

function CloudLogPanel({ id }: { id: Id }) {
  const [cursor, setCursor] = useState('');
  const [refresh, setRefresh] = useState(0);
  const viewport = useRef<HTMLDivElement>(null);
  const { data, error, loading } = useLoad(useCallback(() =>
    fetchCloudLog<CloudLogPage>(`${cloudBase}/${id}/logs/tail${cursor}`), [id, cursor, refresh]));
  const lines = useMemo(() => splitLogLines(data?.content ?? ''), [data?.content]);
  const loadPage = (query: string) => {
    if (viewport.current) viewport.current.scrollTop = 0;
    setCursor(query);
    setRefresh((value) => value + 1);
  };
  return <Space direction="vertical" style={{ width: '100%' }}>
    <Space wrap>
      <Button disabled={loading || !data?.hasOlder}
        onClick={() => loadPage(`?beforeCursor=${data?.startCursor}`)}>加载更早日志</Button>
      <Button disabled={loading || !data?.hasNewer}
        onClick={() => loadPage(`?afterCursor=${data?.endCursor}`)}>加载更新日志</Button>
      <Button disabled={loading} onClick={() => loadPage('')}>跳到最新</Button>
    </Space>
    {error && <Alert type="error" showIcon message={error} />}
    <div ref={viewport} tabIndex={0} aria-label="云边运行日志"
      className="max-h-[360px] overflow-auto rounded-xl bg-slate-950 p-3 font-mono text-sm text-slate-100">
      {loading ? <Spin /> : lines.length
        ? <VirtualLogRows viewport={viewport} lines={lines} />
        : '暂无运行日志'}
    </div>
  </Space>;
}

function CloudErrorLog({ id }: { id: Id }) {
  const load = useCallback((page: number) => fetchCloudLog<JobLogErrorPage>(`${cloudBase}/${id}/logs/errors?page=${page}`), [id]);
  return <ErrorLogPanel load={load} />;
}

function TaskMetrics({ id }: { id: Id }) {
  const metrics = useLoad(useCallback(() => getData<{ jobStatus?: string; collectTimeMs?: number; pipelineMetrics?: Record<string, { readQps?: number; writeQps?: number; readRowCount?: number; writeRowCount?: number; intermediateQueueSize?: number; lagCount?: number }> }>(`${cloudBase}/${id}/metrics`), [id]));
  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden) void metrics.reloadSilent(); }, 5000);
    return () => clearInterval(timer);
  }, [metrics.reloadSilent]);
  const values = Object.values(metrics.data?.pipelineMetrics || {}); const total = (key: keyof typeof values[number]) => values.reduce((sum, row) => sum + Number(row[key] || 0), 0);
  return <Space direction="vertical" style={{ width: '100%' }}>{metrics.error && <Alert type="error" message={metrics.error} action={<Button onClick={metrics.reload}>重试</Button>} />}
    {!values.length ? <span>暂无引擎运行指标，启动作业并接入边缘数据后自动刷新。</span> : <Space wrap size={32}>
      <Statistic title="接收吞吐（行/秒）" value={total('readQps')} /><Statistic title="写入吞吐（行/秒）" value={total('writeQps')} />
      <Statistic title="累计接收行数" value={total('readRowCount')} /><Statistic title="累计写入行数" value={total('writeRowCount')} />
      <Statistic title="中间队列积压" value={total('intermediateQueueSize')} /><Statistic title="延迟记录数" value={total('lagCount')} />
    </Space>}<Button onClick={metrics.reload}>刷新监控</Button></Space>;
}
