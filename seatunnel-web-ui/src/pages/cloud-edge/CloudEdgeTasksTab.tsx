import { cloudBase, type CloudTask, type EdgeConfig } from '@/services/cloud-edge';
import { deleteData, getData, postData, type Id } from '@/services/protocol';
import { history, useAccess, useModel } from '@umijs/max';
import { Alert, Button, Drawer, Input, Select, Space, Spin, Tabs, Statistic } from 'antd';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ConfirmDelete, GovernanceCellText, GovernanceMoreActions, GovernanceStatus, GovernanceTable, useLoad, usePanelAction } from '../operations/governance/shared';

import VirtualLogRows, { splitLogLines } from '@/components/VirtualLogRows';
import { ErrorLogPanel } from '@/pages/common/components/JobErrorLog';
import type { JobLogErrorPage, JobLogTailPage } from '@/services/jobLog';
import HttpUtils from '@/utils/HttpUtils';

const liveStatuses = ['RUNNING', 'STARTING', 'STOPPING', 'UNKNOWN'];
export default function CloudEdgeTasksTab({ active, tasks, configs, loading, onPoll, onChanged, onConfigure }: {
  active: boolean; tasks: CloudTask[]; configs: EdgeConfig[]; loading: boolean; onPoll: () => void; onChanged: () => void;
  onConfigure: (row: CloudTask) => void;
}) {
  const access = useAccess(); const { initialState } = useModel('@@initialState');
  const [keyword, setKeyword] = useState(''); const [status, setStatus] = useState<string>();
  const [deleting, setDeleting] = useState<CloudTask>();
  const [detail, setDetail] = useState<{ task: CloudTask; hocon: string }>(); const [page, setPage] = useState(1); const [size, setSize] = useState(10);
  const action = usePanelAction(onChanged);
  const readDetail = usePanelAction(() => {});
  const shouldPoll = active && !detail && !deleting && !action.busy && !readDetail.busy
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
      error={action.error || readDetail.error} onRetry={onChanged} toolbar={<Space wrap>
        <Input.Search aria-label="搜索云边任务" placeholder="任务名称" value={keyword} onChange={(e) => { setKeyword(e.target.value); setPage(1); }} />
        <Select allowClear aria-label="运行状态筛选" placeholder="全部状态" style={{ width: 160 }} value={status} options={['CREATED', 'STARTING', 'RUNNING', 'STOPPING', 'CANCELED', 'FINISHED', 'FAILED'].map((value) => ({ value, label: { CREATED: '待启动', STARTING: '启动中', RUNNING: '运行中', STOPPING: '停止中', CANCELED: '已停止', FINISHED: '已结束', FAILED: '失败' }[value] }))} onChange={(value) => { setStatus(value); setPage(1); }} />
        <Button type="primary" onClick={() => history.push('/sync/cloud-edge/create')}>新建云边协同任务</Button><Button onClick={onChanged}>刷新</Button>
      </Space>} columns={[
        { title: '任务名称', dataIndex: 'name', width: '29%', render: (value) => <GovernanceCellText>{value}</GovernanceCellText> },
        { title: '同步模式', dataIndex: 'syncMode', width: 104, render: (value) => value === 'FULL' ? '全量镜像同步' : '增量差异同步' },
        { title: '监听地址', dataIndex: 'endpoint', width: '29%', render: (value) => <GovernanceCellText>{value}</GovernanceCellText> },
        { title: '安全配置', width: 156, render: (_, row) => row.encryptionKeyId ? 'Token + AES-256-GCM' : 'Token' },
        { title: '目标去向', width: '42%', render: (_, row) => { const sink = JSON.parse(row.sinkConfigJson); return <GovernanceCellText>{`${row.sinkDatasourceName || row.sinkType} · ${sink.targetTableName || sink.topic || sink.index || '—'}`}</GovernanceCellText>; } },
        { title: '运行状态', dataIndex: 'status', width: 90, render: (value) => <GovernanceStatus status={value} /> },
        { title: '边缘配置数', width: 90, align: 'center', render: (_, row) => configs.filter((c) => String(c.cloudEdgeTaskId) === String(row.id) || String(c.id) === String(row.edgeAgentConfigId)).length },
        { title: '操作', width: 320, fixed: 'right', render: (_, row) => <Space size={0}>
          {canEdit(row) && <Button type="link" loading={action.busy} onClick={() => action.run(() => postData(`${cloudBase}/${row.id}/${liveStatuses.includes(row.status) ? 'stop' : 'start'}`))}>{liveStatuses.includes(row.status) ? '停止' : '启动'}</Button>}
          {canEdit(row) && <Button type="link" onClick={() => onConfigure(row)}>去配置边缘端</Button>}
          <Button type="link" loading={readDetail.busy} onClick={() => readDetail.run(async () => {
            const hocon = await getData<string>(`${cloudBase}/${row.id}/hocon`);
            setDetail({ task: row, hocon: hocon || '' });
          })}>日志与 HOCON</Button>
          {canEdit(row) && <GovernanceMoreActions items={[
            { key: 'edit', label: '编辑', onClick: () => history.push('/sync/cloud-edge/' + row.id + '/detail') },
            { key: 'delete', label: '删除', danger: true, onClick: () => setDeleting(row) },
          ]} />}
        </Space> },
      ]} />
    {deleting && <ConfirmDelete title={'删除云边任务：' + deleting.name} onClose={() => setDeleting(undefined)}
      onConfirm={async () => { await deleteData(`${cloudBase}/${deleting.id}`); onChanged(); }} />}
    {detail && <Drawer open width={900} title={'日志与 HOCON：' + detail.task.name} onClose={() => setDetail(undefined)}><Tabs defaultActiveKey={detail.task.status === 'FAILED' ? 'errors' : 'metrics'} items={[
      { key: 'metrics', label: '运行监控', children: <TaskMetrics id={detail.task.id} /> },
      { key: 'logs', label: '运行日志', children: <CloudLogPanel id={detail.task.id} /> },
      { key: 'errors', label: '报错日志', children: <CloudErrorLog id={detail.task.id} /> },
      { key: 'hocon', label: 'HOCON', children: <pre className="governance-code">{detail.hocon}</pre> },
    ]} /></Drawer>}
  </>;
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
