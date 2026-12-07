import { LIST_PAGINATION } from '@/config/pagination';
import {
  CloudDownloadOutlined,
  CloudUploadOutlined,
  DeleteOutlined,
  DownOutlined,
  DoubleRightOutlined,
  EditOutlined,
  EyeOutlined,
  FileOutlined,
  PlayCircleOutlined,
  PlusOutlined,
  ReloadOutlined,
} from '@ant-design/icons';
import { history, useIntl } from '@umijs/max';
import { TASK_DETAILS_ACTION } from '@/pages/common/utils/taskDetails';
import { Alert, App, Button, Divider, Dropdown, Popconfirm, Space, Table } from 'antd';
import moment from 'moment';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getTaskTableScrollWidth, TASK_TABLE_COLUMN_WIDTHS } from '@/pages/common/components/taskTableLayout';
import type { TaskSortField, TaskSortOrder } from '@/pages/common/components/TaskSortControls';
import CatalogText from '@/pages/data-source/components/CatalogText';
import TaskListEmpty from '@/pages/batch-link-up/components/SyncTaskList/components/TaskListEmpty';
import TaskNameCell from '@/pages/batch-link-up/components/SyncTaskList/components/TaskNameCell';
import TaskPlanTooltip from '@/pages/batch-link-up/components/SyncTaskList/components/TaskPlanTooltip';
import AdvancedSearchForm from '@/pages/batch-link-up/components/SyncTaskList/components/AdvancedSearchForm';
import ActionColumn from '@/pages/batch-link-up/components/SyncTaskList/components/ActionColumn';
import DataSourceSyncPlan from '@/pages/batch-link-up/components/SyncTaskList/components/DataSourceSyncPlan';
import ExecutionStatus from '@/pages/batch-link-up/components/SyncTaskList/components/ExecutionStatus';
import TaskStatus from '@/pages/batch-link-up/components/SyncTaskList/components/TaskStatus';
import CustomPagination from '@/pages/batch-link-up/CustomPagination';
import DatabaseIcons from '@/pages/data-source/icon/DatabaseIcons';
import { withTimeout } from '@/utils/withTimeout';
import { TASK_LIST_REQUEST_TIMEOUT } from '@/pages/common/hooks/useTaskListAutoRefresh';
import OfflineImportHistoryModal from './import/OfflineImportHistoryModal';
import { fileIngestTaskApi } from './api';
import {
  offlineImportTargetDbType,
  offlineImportTaskApi,
  type OfflineImportTask,
} from './import/api';
import '@/pages/batch-link-up/components/SyncTaskList/index.less';
import './index.less';

const API_PAGE_SIZE = 100;

type UnifiedTask =
  | (Record<string, any> & { taskKind: 'FILE_INGEST' })
  | (OfflineImportTask & { taskKind: 'OFFLINE_IMPORT' });

const OFFLINE_STATUS_TO_JOB_STATUS: Record<string, string> = {
  PENDING: 'UNSTARTED',
  QUEUED: 'RUNNING',
  RUNNING: 'RUNNING',
  SUCCESS: 'FINISHED',
  FAILED: 'FAILED',
};

const OFFLINE_STATUS_FILTERS: Record<string, string[]> = {
  RUNNING: ['RUNNING', 'QUEUED'],
  FINISHED: ['SUCCESS'],
  FAILED: ['FAILED'],
  UNSTARTED: ['PENDING'],
};

// Keep import task actions aligned with the shared task-list action buttons.
const offlineActionBaseClass = 'inline-flex h-8 min-w-[64px] items-center justify-center gap-1.5 border px-2.5 text-base font-medium transition-all duration-150';
const offlinePrimaryActionClass = `${offlineActionBaseClass} sync-action-btn is-primary`;
const offlineSecondaryActionClass = `${offlineActionBaseClass} sync-action-btn is-secondary`;
const offlineDisabledActionClass = `${offlineActionBaseClass} sync-action-btn is-disabled`;
const offlineMoreActionClass = 'inline-flex h-8 min-w-[64px] items-center justify-center gap-1 border px-2 text-base font-medium transition-all duration-150 sync-action-btn is-secondary';

const parsePage = (response: any) => {
  if (response?.code !== undefined && response.code !== 0) {
    throw new Error(response.message || response.msg || '查询任务列表失败');
  }
  const data = response?.data || {};
  const rows = Array.isArray(data?.bizData) ? data.bizData : Array.isArray(data) ? data : [];
  return {
    rows,
    total: Number(data?.pagination?.total ?? data?.total ?? rows.length),
  };
};

const fetchMatchingPages = async (
  requestPage: (pageNo: number, pageSize: number) => Promise<any>,
  requiredCount: number,
) => {
  const first = parsePage(await requestPage(1, API_PAGE_SIZE));
  const pageCount = Math.ceil(Math.min(requiredCount, first.total) / API_PAGE_SIZE);
  const following = [];
  for (let start = 2; start <= pageCount; start += 4) {
    const group = await Promise.all(
      Array.from({ length: Math.min(4, pageCount - start + 1) }, (_, index) => requestPage(start + index, API_PAGE_SIZE)),
    );
    following.push(...group);
  }
  return {
    rows: [first, ...following.map(parsePage)].flatMap((page) => page.rows),
    total: first.total,
  };
};

const formatTime = (value?: string) => (value ? String(value).replace('T', ' ').slice(0, 19) : '-');

const ImportTaskList: React.FC<{
  taskKind: UnifiedTask['taskKind'];
  onCreate: () => void;
  goDetail: (id: string, item?: any) => void;
}> = ({ taskKind, onCreate, goDetail }) => {
  const { message, modal } = App.useApp();
  const intl = useIntl();
  const [loading, setLoading] = useState(false);
  const [tasks, setTasks] = useState<UnifiedTask[]>([]);
  const [total, setTotal] = useState(0);
  const [loadError, setLoadError] = useState<string>();
  const [filters, setFilters] = useState<Record<string, any>>(() => {
    // 从数据拓扑等页面带 ?id= 跳转进入时，自动填入任务 ID 筛选条件并展开高级搜索栏
    const id = new URLSearchParams(window.location.search).get('id')?.trim();
    return id ? { id } : {};
  });
  const [sort, setSort] = useState<{ field: TaskSortField; order: TaskSortOrder }>({ field: 'createTime', order: 'desc' });
  const [pagination, setPagination] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    const current = Number(params.get('current'));
    const pageSize = Number(params.get('pageSize'));
    return {
      current: Number.isSafeInteger(current) && current > 0 ? current : 1,
      pageSize: LIST_PAGINATION.task.pageSizeOptions.some((option) => option === pageSize) ? pageSize : LIST_PAGINATION.task.pageSize,
    };
  });
  const [executingId, setExecutingId] = useState<string>();
  const [historyTaskId, setHistoryTaskId] = useState<string>();
  const [historyOpen, setHistoryOpen] = useState(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const inFlightRef = useRef(false);
  const requestSeqRef = useRef(0);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    params.set('current', String(pagination.current));
    params.set('pageSize', String(pagination.pageSize));
    if (filters.id) {
      params.set('id', String(filters.id));
    } else {
      params.delete('id');
    }
    const search = `?${params.toString()}`;
    if (window.location.search !== search) {
      history.replace({ pathname: window.location.pathname, search });
    }
  }, [filters.id, pagination.current, pagination.pageSize]);

  const load = useCallback(async (silent = false) => {
    if (silent && inFlightRef.current) return;
    const seq = ++requestSeqRef.current;
    inFlightRef.current = true;
    if (!silent) setLoading(true);
    const requiredCount = pagination.current * pagination.pageSize;
    const fileParams = {
      jobName: filters.jobName || undefined,
      id: filters.id || undefined,
      status: filters.status || undefined,
      createTimeStart: filters.createTimeStart || undefined,
      createTimeEnd: filters.createTimeEnd || undefined,
      sortField: sort.field,
      sortOrder: sort.order,
    };
    try {
      let matchingTasks: UnifiedTask[];
      let matchingTotal: number;

      if (taskKind === 'FILE_INGEST') {
        const fileResult = parsePage(await withTimeout(
          fileIngestTaskApi.page({ ...fileParams, pageNo: pagination.current, pageSize: pagination.pageSize }, { timeout: TASK_LIST_REQUEST_TIMEOUT }),
          TASK_LIST_REQUEST_TIMEOUT, '任务列表请求超时，请稍后重试',
        ));
        matchingTasks = fileResult.rows.map((item: any) => ({ ...item, taskKind: 'FILE_INGEST' as const }));
        matchingTotal = fileResult.total;
      } else {
        const offlineStatusValues = filters.status
          ? (OFFLINE_STATUS_FILTERS[filters.status] || [])
          : [undefined];
        const offlineResults = await Promise.all(offlineStatusValues.map((status) => fetchMatchingPages(
          (pageNo, pageSize) => withTimeout(
            offlineImportTaskApi.page({
              name: filters.jobName || undefined,
              status,
              createTimeStart: filters.createTimeStart || undefined,
              createTimeEnd: filters.createTimeEnd || undefined,
              pageNo,
              pageSize,
            }, { timeout: TASK_LIST_REQUEST_TIMEOUT }),
            TASK_LIST_REQUEST_TIMEOUT,
            '任务列表请求超时，请稍后重试',
          ),
          // The existing DMP/SQL endpoint only sorts by descending creation date.
          filters.id || sort.field === 'name' || sort.order === 'asc' ? Infinity : requiredCount,
        )));
        matchingTasks = offlineResults
          .flatMap((result) => result.rows)
          .map((item: OfflineImportTask) => ({ ...item, taskKind: 'OFFLINE_IMPORT' as const }));
        matchingTotal = offlineResults.reduce((sum, result) => sum + result.total, 0);
        if (filters.id) {
          matchingTasks = matchingTasks.filter((task) => String(task.id) === filters.id);
          matchingTotal = matchingTasks.length;
        }
        const direction = sort.order === 'asc' ? 1 : -1;
        matchingTasks.sort((left, right) => {
          const compare = sort.field === 'name'
            ? String(left.name || '').localeCompare(String(right.name || ''), 'zh-CN', { numeric: true })
            : String(left.createTime || '').localeCompare(String(right.createTime || ''));
          return direction * compare;
        });
        const start = (pagination.current - 1) * pagination.pageSize;
        matchingTasks = matchingTasks.slice(start, start + pagination.pageSize);
      }

      if (seq !== requestSeqRef.current) return;
      setTasks(matchingTasks);
      setTotal(matchingTotal);
      setLoadError(undefined);
    } catch (error: any) {
      if (seq !== requestSeqRef.current) return;
      if (!silent) {
        setLoadError(error?.message || error?.msg || '查询任务列表失败，请稍后重试');
      }
    } finally {
      if (seq === requestSeqRef.current) {
        inFlightRef.current = false;
        if (!silent) setLoading(false);
      }
    }
  }, [filters, pagination.current, pagination.pageSize, taskKind, sort.field, sort.order]);

  useEffect(() => {
    void load();
  }, [load]);

  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  }, [load]);

  useEffect(() => {
    const hasActiveTask = tasks.some((task) => task.taskKind === 'OFFLINE_IMPORT'
      ? task.status === 'RUNNING' || task.status === 'QUEUED'
      : ['RUNNING', 'STARTING', 'INITIALIZING', 'CREATED', 'PENDING'].includes(String(task.lastJobStatus || '').toUpperCase()));
    if (!hasActiveTask) {
      if (pollRef.current) clearInterval(pollRef.current);
      pollRef.current = null;
      return;
    }
    if (!pollRef.current) {
      pollRef.current = setInterval(() => void loadRef.current(true), 3000);
    }
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
      pollRef.current = null;
    };
  }, [tasks]);

  useEffect(() => () => {
    if (pollRef.current) clearInterval(pollRef.current);
  }, []);

  const search = (values: any) => {
    const range = values.createTime;
    setPagination((previous) => ({ ...previous, current: 1 }));
    setFilters({
      jobName: values.jobName?.trim() || undefined,
      id: values.id?.trim() || undefined,
      status: values.status || undefined,
      createTimeStart: range?.[0] ? moment(range[0]).startOf('day').format('YYYY-MM-DD HH:mm:ss') : undefined,
      createTimeEnd: range?.[1] ? moment(range[1]).endOf('day').format('YYYY-MM-DD HH:mm:ss') : undefined,
      createTime: range,
    });
  };

  const reset = () => {
    setPagination((previous) => ({ ...previous, current: 1 }));
    setFilters({});
    setSort({ field: 'createTime', order: 'desc' });
  };

  const executeOfflineImport = async (task: OfflineImportTask) => {
    setExecutingId(String(task.id));
    try {
      const response = await offlineImportTaskApi.execute(task.id, { skipErrorHandler: true });
      if (response?.code !== 0) throw new Error(response?.message || response?.msg || '执行失败');
      message.success(`任务「${task.name}」已开始执行`);
      void load(true);
    } catch (error: any) {
      message.error(error?.message || '执行失败');
    } finally {
      setExecutingId(undefined);
    }
  };

  const removeOfflineImport = async (task: OfflineImportTask) => {
    try {
      const response = await offlineImportTaskApi.remove(task.id, { skipErrorHandler: true });
      if (response?.code !== 0) throw new Error(response?.message || response?.msg || '删除失败');
      message.success('任务已删除');
      if (tasks.length === 1 && pagination.current > 1) {
        setPagination((previous) => ({ ...previous, current: previous.current - 1 }));
      } else {
        void load();
      }
    } catch (error: any) {
      message.error(error?.message || '删除失败');
    }
  };

  const updateOfflineImportReleaseState = async (task: OfflineImportTask, online: boolean) => {
    try {
      const response = await (online
        ? offlineImportTaskApi.online(task.id)
        : offlineImportTaskApi.offline(task.id));
      if (response?.code !== 0) {
        throw new Error(response?.message || response?.msg || (online ? '上线失败' : '下线失败'));
      }
      message.success(online ? '任务已上线' : '任务已下线');
      void load();
    } catch (error: any) {
      message.error(error?.message || (online ? '上线失败' : '下线失败'));
    }
  };

  const openOfflineImportHistory = (taskId: string | number) => {
    setHistoryTaskId(String(taskId));
    setHistoryOpen(true);
  };

  const openOfflineImportMenu = (key: string, task: OfflineImportTask) => {
    if (key === 'view') {
      openOfflineImportHistory(task.id);
      return;
    }
    if (key === 'edit') {
      history.push(`/sync/file-ingest/import/config/${task.id}`);
      return;
    }
    if (key === 'delete') {
      modal.confirm({
        title: '确认删除该导入任务？',
        content: `任务「${task.name}」删除后不可恢复。`,
        okText: '删除',
        okButtonProps: { danger: true },
        cancelText: '取消',
        onOk: () => removeOfflineImport(task),
      });
    }
  };

  const columns = useMemo(() => [
    {
      title: '任务名称',
      key: 'name',
      sorter: true,
      sortOrder: sort.field === 'name' ? sort.order === 'asc' ? 'ascend' : 'descend' : undefined,
      dataIndex: 'jobName',
      width: TASK_TABLE_COLUMN_WIDTHS.name,
      fixed: 'left' as const,
      ellipsis: { showTitle: false },
      render: (_: unknown, record: UnifiedTask) => (
        <TaskNameCell
          name={(record.taskKind === 'OFFLINE_IMPORT' ? record.name : record.jobName) || '-'}
          id={record.id}
          onOpen={record.taskKind === 'OFFLINE_IMPORT' ? () => openOfflineImportHistory(record.id) : undefined}
          onCopy={() => {
            navigator.clipboard.writeText(String(record.id ?? ''))
              .then(() => message.success('任务定义 ID 已复制'))
              .catch(() => message.error('复制失败，请手动复制'));
          }}
        />
      ),
    },
    {
      title: '运行状态',
      dataIndex: 'lastJobStatus',
      width: TASK_TABLE_COLUMN_WIDTHS.status,
      fixed: 'left' as const,
      render: (_: unknown, record: UnifiedTask) => (
        <div className="sync-task-status-cell flex w-full justify-center">
          <TaskStatus
            status={record.taskKind === 'OFFLINE_IMPORT'
              ? OFFLINE_STATUS_TO_JOB_STATUS[record.status] || record.status
              : record.lastJobStatus}
            errorMessage={record.taskKind === 'OFFLINE_IMPORT' ? record.errorMessage
              : record.mode === 'GUIDE_MULTI' && record.lastJobStatus === 'FAILED'
                ? [record.lastErrorMessage, '部分目标表可能已写入数据，重跑前请核对。'].filter(Boolean).join(' ')
                : record.lastErrorMessage}
          />
        </div>
      ),
    },
    {
      title: '数据源同步方案',
      key: 'syncPlan',
      width: TASK_TABLE_COLUMN_WIDTHS.plan,
      render: (_: unknown, record: UnifiedTask) => record.taskKind === 'OFFLINE_IMPORT' ? (
        <TaskPlanTooltip
          className="offline-import-sync-plan"
          title={`来源：${record.fileName || '平台文件库'}；目标：${record.targetDatasourceName || '-'}${record.targetSchema ? ` / ${record.targetSchema}` : ''}`}
        >
          <div className="offline-import-sync-plan__type">
            <span className="sync-plan-compact__badge">
              {String(record.importType).endsWith('_SQL') ? 'SQL' : 'DMP'}
            </span>
            <span>{String(record.importType).startsWith('KINGBASE') ? '人大金仓' : '达梦'}</span>
          </div>
          <div className="offline-import-sync-plan__flow">
            <FileOutlined />
            <span className="offline-import-sync-plan__source">平台文件库</span>
            <DoubleRightOutlined className="sync-plan-compact__arrow" />
            <DatabaseIcons dbType={offlineImportTargetDbType(record.importType)} width="16" height="16" />
            <span className="offline-import-sync-plan__target" data-plan-label>
              {record.targetDatasourceName || '-'}{record.targetSchema ? ` / ${record.targetSchema}` : ''}
            </span>
          </div>
        </TaskPlanTooltip>
      ) : <DataSourceSyncPlan record={record} />,
    },
    {
      title: '执行概况',
      key: 'execution',
      width: TASK_TABLE_COLUMN_WIDTHS.execution,
      render: (_: unknown, record: UnifiedTask) => record.taskKind === 'OFFLINE_IMPORT' ? (
        <div className="task-metric-group">
          <div className="task-metric-group__line">
            <span className="task-metric-group__badge is-manual">手动</span>
            <span className="task-metric"><span className="task-metric__label">进度</span><span className="task-metric__value">
              {String(record.importType || '').endsWith('_SQL')
                ? `${record.executedStatements ?? 0}/${record.totalStatements ?? 0}`
                : record.status === 'SUCCESS' ? '完成' : '-'}
            </span></span>
          </div>
          <div className="task-metric-group__line"><span className="task-metric"><span className="task-metric__label">失败语句</span><span className="task-metric__value">{record.failedStatements ?? 0}</span></span></div>
          <div className="task-metric-group__line"><span className="task-metric"><span className="task-metric__label">耗时</span><span className="task-metric__value">{record.startTime && record.endTime ? `${Math.max(0, Math.round((new Date(record.endTime).getTime() - new Date(record.startTime).getTime()) / 1000))} 秒` : '-'}</span></span></div>
        </div>
      ) : <ExecutionStatus record={record} />,
    },
    {
      title: '创建时间',
      key: 'createTime',
      sorter: true,
      sortOrder: sort.field === 'createTime' ? sort.order === 'asc' ? 'ascend' : 'descend' : undefined,
      dataIndex: 'createTime',
      width: TASK_TABLE_COLUMN_WIDTHS.createTime,
      ellipsis: { showTitle: false },
      render: (value: string) => <CatalogText className="sync-task-time" text={formatTime(value)} />,
    },
    {
      title: '最近更新时间',
      dataIndex: 'updateTime',
      width: TASK_TABLE_COLUMN_WIDTHS.updateTime,
      ellipsis: { showTitle: false },
      render: (value: string) => <CatalogText className="sync-task-time" text={formatTime(value)} />,
    },
    {
      title: '操作',
      key: 'action',
      width: TASK_TABLE_COLUMN_WIDTHS.action,
      fixed: 'right' as const,
      render: (_: unknown, record: UnifiedTask) => {
        if (record.taskKind !== 'OFFLINE_IMPORT') {
          return <ActionColumn taskKind="文件导入" record={record} cbk={() => void load()} goDetail={goDetail} />;
        }

        // 导入任务的确认层和更多菜单提示保持与常规任务一致。
        const taskKindLabel = String(record.importType).endsWith('_SQL') ? 'SQL 导入' : 'DMP 导入';
        const isOnline = record.releaseState === 'ONLINE';
        const isBusy = record.status === 'RUNNING' || record.status === 'QUEUED';
        const canRun = isOnline && !isBusy && executingId !== String(record.id);
        const canManage = !isOnline && !isBusy;
        const blockedActionMessage = isBusy ? '任务正在运行中，请稍后再操作' : '请先下线任务';

        return (
          <Space size={8} className="sync-task-row-actions">
            <Popconfirm
              title={intl.formatMessage({
                id: 'pages.job.action.run.title',
                defaultMessage: 'Run Task',
              })}
              description={(
                <div style={{ marginRight: 12 }}>
                  确认立即启动一次此{taskKindLabel}任务吗？
                </div>
              )}
              okText={intl.formatMessage({ id: 'pages.common.yes', defaultMessage: 'Yes' })}
              cancelText={intl.formatMessage({ id: 'pages.common.no', defaultMessage: 'No' })}
              okButtonProps={{ loading: executingId === String(record.id) }}
              onConfirm={() => executeOfflineImport(record)}
            >
              <button
                type="button"
                disabled={!canRun}
                className={canRun ? offlinePrimaryActionClass : offlineDisabledActionClass}
                aria-label={`启动任务 ${record.name}`}
                onClick={(event) => event.stopPropagation()}
              >
                <PlayCircleOutlined />{executingId === String(record.id) ? '启动中' : '启动'}
              </button>
            </Popconfirm>
            <Popconfirm
              title={isOnline ? '任务下线' : '任务上线'}
              description={(
                <div style={{ marginRight: 12 }}>
                  {isOnline ? (
                    <>
                      此{taskKindLabel}任务下线后暂不能手动运行。确认下线吗？
                    </>
                  ) : (
                    <>
                      此{taskKindLabel}任务上线后可手动运行，不会自动开始导入。确认上线吗？
                    </>
                  )}
                </div>
              )}
              okText="确认"
              cancelText="取消"
              onConfirm={() => updateOfflineImportReleaseState(record, !isOnline)}
            >
              <button
                type="button"
                disabled={isBusy}
                className={isBusy ? offlineDisabledActionClass : offlineSecondaryActionClass}
                aria-label={`${isOnline ? '下线' : '上线'}任务 ${record.name}`}
                onClick={(event) => event.stopPropagation()}
              >
                {isOnline ? <CloudDownloadOutlined /> : <CloudUploadOutlined />}
                {isOnline ? '下线' : '上线'}
              </button>
            </Popconfirm>
            <Dropdown
              trigger={['click']}
              menu={{
                items: [
                  { key: 'view', icon: <EyeOutlined />, label: <span style={{ fontWeight: 500 }}>{TASK_DETAILS_ACTION}</span> },
                  {
                    key: 'edit',
                    icon: <EditOutlined />,
                    label: <span style={{ fontWeight: 500 }}>编辑配置{canManage ? '' : `（${blockedActionMessage}）`}</span>,
                    disabled: !canManage,
                  },
                  { type: 'divider' },
                  {
                    key: 'delete',
                    icon: <DeleteOutlined />,
                    label: <span style={{ fontWeight: 500 }}>删除任务{canManage ? '' : `（${blockedActionMessage}）`}</span>,
                    danger: true,
                    disabled: !canManage,
                  },
                ] as any,
                onClick: ({ key, domEvent }) => {
                  domEvent.stopPropagation();
                  openOfflineImportMenu(String(key), record);
                },
              }}
              placement="bottomLeft"
            >
              <button
                type="button"
                className={offlineMoreActionClass}
                aria-haspopup="menu"
                aria-label={`更多任务操作 ${record.name}`}
                onClick={(event) => event.stopPropagation()}
              >
                更多<DownOutlined style={{ fontSize: 14 }} />
              </button>
            </Dropdown>
          </Space>
        );
      },
    },
  ], [executingId, goDetail, intl, load, message, modal, sort.field, sort.order]);

  return (
    <div className="batch-link-up-page sync-task-list">
      <div className="config-manage-page">
        <div className="operate-bar task-search-wrap">
          <div className="left">
            <AdvancedSearchForm
              initialValues={filters}
              onSearch={search}
              onReset={reset}
              fileMode
              showConnectionFilters={false}
              forceChineseLabels
              showTableFilters={false}
              createAction={(
                <Button type="primary" icon={<PlusOutlined />} onClick={onCreate} className="task-search-create">
                  创建任务
                </Button>
              )}
            />
          </div>
        </div>
        <Divider style={{ margin: '12px 0' }} />
        {loadError ? (
          <Alert
            type="error"
            showIcon
            className="task-list-error"
            message="任务列表加载失败"
            description={loadError}
            action={<Button size="small" icon={<ReloadOutlined />} onClick={() => void load()}>重试</Button>}
          />
        ) : null}
        <div className="task-table-shell">
          <Table
            rowKey={(record) => `${record.taskKind}-${record.id}`}
            columns={columns as any}
            dataSource={tasks}
            loading={loading}
            onChange={(_page, _filters, sorter) => {
              const active = Array.isArray(sorter) ? sorter[0] : sorter;
              setSort(active?.order ? {
                field: active.columnKey === 'name' ? 'name' : 'createTime',
                order: active.order === 'ascend' ? 'asc' : 'desc',
              } : { field: 'createTime', order: 'desc' });
              setPagination((previous) => ({ ...previous, current: 1 }));
            }}
            pagination={false}
            tableLayout="fixed"
            scroll={{ x: getTaskTableScrollWidth(columns), y: '100%' }}
            className="task-table st-list-table st-list-table--task"
            locale={{
              emptyText: (
                <TaskListEmpty
                  filters={filters}
                  description={taskKind === 'OFFLINE_IMPORT' ? '暂无 DMP/SQL 导入任务' : '暂无文件导入任务'}
                  error={loadError}
                  onClear={reset}
                />
              ),
            }}
          />
          <div className="task-list-footer">
            <div className="task-pagination">
              <CustomPagination
                total={total}
                current={pagination.current}
                pageSize={pagination.pageSize}
                onChange={(current, pageSize) => setPagination({ current, pageSize })}
              />
            </div>
          </div>
        </div>
      </div>
      <OfflineImportHistoryModal
        open={historyOpen}
        taskId={historyTaskId}
        onClose={() => setHistoryOpen(false)}
      />
    </div>
  );
};

export default ImportTaskList;
