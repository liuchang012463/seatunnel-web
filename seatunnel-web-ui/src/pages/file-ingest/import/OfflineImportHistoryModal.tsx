import { DoubleRightOutlined, FileOutlined, ReloadOutlined, SearchOutlined } from '@ant-design/icons';
import Header from '@/components/Header';
import VirtualLogRows, { splitLogLines } from '@/components/VirtualLogRows';
import { ErrorLogPanel } from '@/pages/common/components/JobErrorLog';
import { useIntl } from '@umijs/max';
import { Alert, Button, Descriptions, Input, Modal, Spin, Splitter, Tabs } from 'antd';
import dayjs from 'dayjs';
import type { Dayjs } from 'dayjs';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { HistoryItem } from '@/pages/batch-link-up/type';
import HistoryFilterBar from '@/pages/batch-link-up/components/TaskHistoryPanel/components/HistoryFilterBar';
import HistoryList from '@/pages/batch-link-up/components/TaskHistoryPanel/components/HistoryList';
import HistoryPanelHeader from '@/pages/batch-link-up/components/TaskHistoryPanel/components/HistoryPanelHeader';
import HistoryStatusFilters from '@/pages/batch-link-up/components/TaskHistoryPanel/components/HistoryStatusFilters';
import type { TimeRangeType } from '@/pages/common/utils/taskHistoryTime';
import { taskDetailsTitle } from '@/pages/common/utils/taskDetails';
import TaskDetailHeader from '@/pages/batch-link-up/TaskHeader';
import DatabaseIcons from '@/pages/data-source/icon/DatabaseIcons';
import {
  OFFLINE_IMPORT_TYPE_LABELS,
  offlineImportTargetDbType,
  offlineImportTaskApi,
  type OfflineImportTask,
  type OfflineImportTaskRun,
} from './api';
import '@/pages/batch-link-up/components/TaskHistoryPanel/sync.less';

const formatTime = (value?: string) => (value ? String(value).replace('T', ' ').slice(0, 19) : '-');

// 将导入任务状态映射到常规运行历史使用的状态分类。
const historyJobStatus = (status: string) => {
  if (status === 'SUCCESS') return 'FINISHED';
  if (status === 'QUEUED') return 'RUNNING';
  return status;
};

function OfflineImportLogPanel({ taskId, run }: { taskId: string; run: OfflineImportTaskRun }) {
  const [searchKeyword, setSearchKeyword] = useState('');
  const [content, setContent] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const viewport = useRef<HTMLDivElement>(null);
  const runId = String(run.id);
  useEffect(() => {
    let current = true;
    setLoading(true);
    setError('');
    void offlineImportTaskApi.runLog(taskId, runId).then((response) => {
      if (response?.code !== 0) throw new Error(response?.msg || '读取运行日志失败');
      if (current) setContent(response.data || '');
    }).catch((reason) => {
      if (current) setError(reason?.message || '读取运行日志失败');
    }).finally(() => {
      if (current) setLoading(false);
    });
    return () => { current = false; };
  }, [taskId, runId, run.status, refresh]);

  const keyword = searchKeyword.trim().toLowerCase();
  const lines = useMemo(() => {
    const all = splitLogLines(content);
    return keyword ? all.filter((line) => line.toLowerCase().includes(keyword)) : all;
  }, [content, keyword]);

  return <section className="rounded-xl border border-slate-200 bg-white p-4">
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <span>留存日志 · 实例 #{runId}</span>
      <Button icon={<ReloadOutlined />} loading={loading} onClick={() => setRefresh((value) => value + 1)}>刷新</Button>
    </div>
    <Input allowClear prefix={<SearchOutlined />} value={searchKeyword} onChange={(event) => {
      if (viewport.current) viewport.current.scrollTop = 0;
      setSearchKeyword(event.target.value);
    }} placeholder="检索本次运行日志" suffix={keyword ? `命中 ${lines.length} 行` : undefined} />
    {error ? <Alert type="error" showIcon message={error} /> :
      <div ref={viewport} tabIndex={0} aria-label="离线导入运行日志"
        className="mt-3 max-h-[360px] overflow-auto rounded-xl bg-slate-950 p-3 font-mono text-sm text-slate-100">
        {loading && !content ? <Spin /> : lines.length
          ? <VirtualLogRows viewport={viewport} lines={lines} highlight={Boolean(keyword)} />
          : <div className="py-12 text-center">{keyword ? '没有匹配的日志' : '该次运行暂无日志'}</div>}
      </div>}
  </section>;
}

function OfflineImportErrorLog({ taskId, runId }: { taskId: string; runId: string }) {
  const load = useCallback(async (page: number) => {
    const response = await offlineImportTaskApi.runErrors(taskId, runId, page);
    if (response?.code !== 0) throw new Error(response?.msg || '读取报错日志失败');
    return response.data;
  }, [taskId, runId]);
  return <ErrorLogPanel load={load} />;
}

interface OfflineImportHistoryModalProps {
  open: boolean;
  taskId?: string;
  onClose: () => void;
}

function OfflineImportConfiguration({ task }: { task: OfflineImportTask }) {
  const schedule = task.scheduleConfig;
  const cron = schedule?.cronExpression;
  const automatic = schedule?.executionMode === 'AUTO' || (schedule?.executionMode !== 'MANUAL' && Boolean(cron));
  const destination = [task.targetDatasourceName || task.targetDatasourceId, task.targetDatabase, task.targetSchema]
    .filter(Boolean).join(' / ');
  const datapack = task.datapackConfig;
  return (
    <section className="space-y-4 rounded-lg border border-[var(--st-color-line)] bg-[var(--st-color-bg-panel)] p-4"
      aria-label="配置与信息">
      <h3 className="m-0 text-base font-semibold">配置与信息</h3>
      <Descriptions size="small" column={2} items={[
        { key: 'name', label: '任务名称', children: task.name },
        { key: 'id', label: '任务 ID', children: task.id },
        { key: 'type', label: '导入类型', children: OFFLINE_IMPORT_TYPE_LABELS[task.importType] || task.importType },
        { key: 'status', label: '发布状态', children: task.releaseState === 'ONLINE' ? '已上线' : '已下线' },
        { key: 'source', label: '来源文件', children: task.fileName || '—' },
        { key: 'target', label: '目标去向', children: destination || '—' },
        { key: 'desc', label: '任务说明', span: 2, children: task.description || '—' },
        ...(datapack ? [
          { key: 'form', label: '来源表单', children: datapack.formCode },
          { key: 'table', label: '目标表', children: datapack.targetTable },
          { key: 'map', label: '字段映射', span: 2, children: (datapack.mappings || [])
            .map(({ sourceField, targetField }) => `${sourceField} → ${targetField}`).join('、') || '—' },
        ] : []),
      ]} />
      <Descriptions title="调度计划" size="small" column={2} items={[
        { key: 'execution', label: '执行方式', children: automatic ? '自动调度' : '手动触发' },
        ...(automatic ? [{ key: 'cron', label: 'Cron 表达式', children: cron || '—' }] : []),
      ]} />
    </section>
  );
}

const OfflineImportHistoryModal: React.FC<OfflineImportHistoryModalProps> = ({ open, taskId, onClose }) => {
  const intl = useIntl();
  const [task, setTask] = useState<OfflineImportTask>();
  const [runs, setRuns] = useState<OfflineImportTaskRun[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<string>();
  const [keyword, setKeyword] = useState('');
  const [timeRangeType, setTimeRangeType] = useState<TimeRangeType>('最近一周');
  const [customTimeRange, setCustomTimeRange] = useState<[Dayjs | null, Dayjs | null] | null>(null);
  const [statusFilter, setStatusFilter] = useState('all');
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string>();
  const [taskLoadError, setTaskLoadError] = useState(false);
  const requestSeqRef = useRef(0);
  const inFlightRef = useRef(false);

  const load = async (silent = false) => {
    if (!taskId || inFlightRef.current) return;
    inFlightRef.current = true;
    const requestSeq = ++requestSeqRef.current;
    if (!silent) setLoading(true);
    try {
      const [taskResult, runResult] = await Promise.allSettled([
        offlineImportTaskApi.get(taskId, { skipErrorHandler: true }),
        offlineImportTaskApi.history(taskId, { skipErrorHandler: true }),
      ]);
      if (requestSeq !== requestSeqRef.current) return;
      if (taskResult.status === 'fulfilled' && taskResult.value?.code === 0 && taskResult.value.data) {
        setTask(taskResult.value.data as OfflineImportTask);
        setTaskLoadError(false);
      } else if (!silent) {
        setTaskLoadError(true);
      }
      if (runResult.status === 'fulfilled' && runResult.value?.code === 0) {
        const nextRuns = (Array.isArray(runResult.value.data) ? runResult.value.data : []) as OfflineImportTaskRun[];
        setRuns(nextRuns);
        setLoadError(undefined);
        setSelectedRunId((current) => current && nextRuns.some((run) => String(run.id) === current)
          ? current
          : nextRuns[0]?.id);
      } else if (!silent) {
        setLoadError('无法载入任务运行记录，请重试。');
      }
    } finally {
      if (requestSeq === requestSeqRef.current) {
        inFlightRef.current = false;
        if (!silent) setLoading(false);
      }
    }
  };

  useEffect(() => {
    if (!open) return undefined;
    requestSeqRef.current += 1;
    inFlightRef.current = false;
    setTask(undefined);
    setRuns([]);
    setSelectedRunId(undefined);
    setKeyword('');
    setTimeRangeType('最近一周');
    setCustomTimeRange(null);
    setStatusFilter('all');
    setLoadError(undefined);
    setTaskLoadError(false);
    setLoading(true);
    void load();
    const poll = setInterval(() => void load(true), 3000);
    return () => {
      requestSeqRef.current += 1;
      inFlightRef.current = false;
      clearInterval(poll);
    };
    // The interval intentionally reads the current task ID while this modal is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, taskId]);

  const timeAndKeywordFilteredRuns = useMemo(() => {
    const now = dayjs();
    const startTime = timeRangeType === '最近一天'
      ? now.subtract(1, 'day').valueOf()
      : timeRangeType === '最近三天'
        ? now.subtract(3, 'day').valueOf()
        : timeRangeType === '最近一周'
          ? now.subtract(7, 'day').valueOf()
          : customTimeRange?.[0]?.startOf('day').valueOf();
    const endTime = timeRangeType === '自定义'
      ? customTimeRange?.[1]?.endOf('day').valueOf()
      : now.valueOf();
    const normalizedKeyword = keyword.trim().toLowerCase();

    return runs.filter((run) => {
      const timestamp = new Date(run.startTime || run.endTime || 0).getTime();
      const matchesTime = (startTime === undefined || timestamp >= startTime)
        && (endTime === undefined || timestamp <= endTime);
      const matchesKeyword = !normalizedKeyword
        || String(run.id ?? '').includes(normalizedKeyword);
      return matchesTime && matchesKeyword;
    });
  }, [customTimeRange, keyword, runs, timeRangeType]);
  const statusCountMap = useMemo(() => timeAndKeywordFilteredRuns.reduce((counts, run) => {
    const status = historyJobStatus(run.status);
    if (status === 'FINISHED' || status === 'RUNNING' || status === 'FAILED') {
      counts[status] += 1;
    }
    counts.all += 1;
    return counts;
  }, { all: 0, FINISHED: 0, RUNNING: 0, FAILED: 0 }), [timeAndKeywordFilteredRuns]);
  const filteredRuns = useMemo(() => timeAndKeywordFilteredRuns.filter((run) => (
    statusFilter === 'all' || historyJobStatus(run.status) === statusFilter
  )), [statusFilter, timeAndKeywordFilteredRuns]);
  const historyItems = useMemo<HistoryItem[]>(() => filteredRuns.map((run) => ({
    id: String(run.id),
    jobName: run.taskName || task?.name || '-',
    jobStatus: historyJobStatus(run.status),
    time: formatTime(run.startTime),
    startTime: formatTime(run.startTime),
    endTime: run.endTime ? formatTime(run.endTime) : '-',
  })), [filteredRuns, task?.name]);
  const selectedHistoryItem = historyItems.find((item) => item.id === selectedRunId) || historyItems[0];
  const selectedRun = filteredRuns.find((run) => String(run.id) === selectedRunId) || filteredRuns[0];
  const taskTypeLabel = task ? OFFLINE_IMPORT_TYPE_LABELS[task.importType] || task.importType : '-';

  return (
    <Modal
      title={taskDetailsTitle(task?.name)}
      open={open}
      onCancel={onClose}
      destroyOnHidden
      maskClosable={false}
      className="custom-modal task-history-modal"
      style={{ top: 10, height: 'calc(100vh - 20px)' }}
      width="96vw"
      footer={null}
      styles={{
        mask: { background: 'var(--st-color-modal-mask)' },
        content: { display: 'flex', flexDirection: 'column', flex: '1 1 0%', minHeight: 0 },
        body: { display: 'flex', flexDirection: 'column', flex: '1 1 auto', minHeight: 0, overflow: 'hidden' },
      }}
    >
      <div className="flex min-h-0 flex-1 flex-col p-4">
        <div className="min-h-0 flex-1">
          <Splitter style={{ height: '100%' }}>
            <Splitter.Panel defaultSize="22%" min="22%" max="70%">
              <div className="flex h-full min-h-0 flex-col border-r border-slate-200 bg-white">
                <div className="border-b border-slate-200 bg-white px-2.5 pb-2 pt-2.5">
                  <HistoryPanelHeader intl={intl} onRefresh={() => void load()} />
                  <HistoryFilterBar
                    intl={intl}
                    keyword={keyword}
                    onKeywordChange={setKeyword}
                    timeRangeType={timeRangeType}
                    onTimeRangeTypeChange={setTimeRangeType}
                    customTimeRange={customTimeRange}
                    onCustomTimeRangeChange={setCustomTimeRange}
                  />
                  <HistoryStatusFilters
                    intl={intl}
                    statusFilter={statusFilter}
                    statusCountMap={statusCountMap}
                    onStatusFilterChange={setStatusFilter}
                  />
                  {loadError ? (
                    <Alert
                      className="mt-2"
                      type="error"
                      showIcon
                      message="读取运行历史失败"
                      description={loadError}
                      action={<Button size="small" onClick={() => void load()}>重试</Button>}
                    />
                  ) : null}
                </div>
                <HistoryList
                  intl={intl}
                  loading={loading}
                  historyItems={historyItems}
                  instanceItem={selectedHistoryItem}
                  onSelect={(item) => setSelectedRunId(String(item.id))}
                />
              </div>
            </Splitter.Panel>

            <Splitter.Panel>
              <div className="flex h-full min-h-0 flex-col bg-slate-50">
                {selectedRun && task ? (
                  <>
                    <TaskDetailHeader item={{ jobName: task.name }} />
                    <div className="min-h-0 flex-1 overflow-y-auto bg-slate-50">
                      <section className="m-4 rounded bg-white p-4 shadow-[0_2px_6px_#0000000d]">
                        <div className="flex items-center justify-between">
                          <Header
                            title={(
                              <span className="text-sm text-white">
                                {intl.formatMessage({
                                  id: 'pages.job.detail.basicInfo',
                                  defaultMessage: 'Basic Info',
                                })}
                              </span>
                            )}
                          />
                          <div className="w-[150px]" />
                        </div>
                        <Descriptions column={2} labelStyle={{ color: 'rgba(128,128,128,1)' }}>
                          <Descriptions.Item label={intl.formatMessage({ id: 'pages.job.detail.jobCode', defaultMessage: 'Job Instance ID' })}>
                            <span className="pl-3 text-black">{selectedRun.id}</span>
                          </Descriptions.Item>
                          <Descriptions.Item label={intl.formatMessage({ id: 'pages.job.detail.syncPlan', defaultMessage: 'Sync Plan' })}>
                            <div className="flex items-center pl-3 text-black">
                              <FileOutlined style={{ color: 'var(--st-color-accent, #4dd2ff)' }} />
                              <span className="ml-2">平台文件库</span>
                              <DoubleRightOutlined className="mx-3 text-sky-500" />
                              <DatabaseIcons dbType={offlineImportTargetDbType(task.importType)} width="20" height="20" />
                              <span className="ml-2 truncate">
                                {[
                                  task.targetDatasourceName || '-',
                                  task.targetDatabase,
                                  task.targetSchema,
                                ].filter(Boolean).join(' / ')}
                              </span>
                            </div>
                          </Descriptions.Item>
                          <Descriptions.Item label={intl.formatMessage({ id: 'pages.job.detail.startTime', defaultMessage: 'Start Time' })}>
                            <span className="pl-3 text-black">{formatTime(selectedRun.startTime)}</span>
                          </Descriptions.Item>
                          <Descriptions.Item label={intl.formatMessage({ id: 'pages.job.detail.endTime', defaultMessage: 'End Time' })}>
                            <span className="pl-3 text-black">{formatTime(selectedRun.endTime)}</span>
                          </Descriptions.Item>
                          <Descriptions.Item label="任务 ID">
                            <span className="pl-3 text-black">{task.id}</span>
                          </Descriptions.Item>
                          <Descriptions.Item label="导入类型">
                            <span className="pl-3 text-black">{taskTypeLabel}</span>
                          </Descriptions.Item>
                          <Descriptions.Item span={4} label="导入文件">
                            <span className="pl-3 text-black">{task.fileName || '-'}</span>
                          </Descriptions.Item>
                          <Descriptions.Item label="执行进度">
                            <span className="pl-3 text-black">
                              {String(task.importType).endsWith('_SQL')
                                ? `${selectedRun.executedStatements ?? 0}/${selectedRun.totalStatements ?? 0}`
                                : selectedRun.status === 'SUCCESS' ? '完成' : '-'}
                            </span>
                          </Descriptions.Item>
                          <Descriptions.Item label="失败语句">
                            <span className="pl-3 text-black">{selectedRun.failedStatements ?? 0}</span>
                          </Descriptions.Item>
                        </Descriptions>
                      </section>
                      <div className="m-4 rounded-lg bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
                        <Tabs
                          key={String(selectedRun.id)}
                          defaultActiveKey={selectedRun.status === 'FAILED' ? 'errors' : 'logs'}
                          className="flex min-h-0 flex-1 flex-col"
                          items={[
                            { key: 'config', label: '配置与信息', children: <OfflineImportConfiguration task={task} /> },
                            { key: 'logs', label: '运行日志', children:
                              <OfflineImportLogPanel taskId={task.id} run={selectedRun} /> },
                            { key: 'errors', label: '报错日志', children:
                              <OfflineImportErrorLog taskId={task.id} runId={String(selectedRun.id)} /> },
                          ]}
                        />
                      </div>
                    </div>
                  </>
                ) : task ? (
                  <div className="min-h-0 flex-1 overflow-y-auto p-4"><OfflineImportConfiguration task={task} /></div>
                ) : (
                  <div className="m-4">
                    {taskLoadError ? <Alert type="error" showIcon message="无法读取任务配置"
                      action={<Button size="small" onClick={() => void load()}>重试配置</Button>} />
                      : <Spin aria-label="正在读取任务配置" />}
                  </div>
                )}
              </div>
            </Splitter.Panel>
          </Splitter>
        </div>
      </div>
    </Modal>
  );
};

export default OfflineImportHistoryModal;
