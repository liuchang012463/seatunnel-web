import { useIntl } from '@umijs/max';
import {
  Button,
  DatePicker,
  Empty,
  Input,
  Pagination,
  Select,
  Table,
  Tooltip,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import dayjs, { type Dayjs } from 'dayjs';
import {
  BellRing,
  CheckCircle2,
  Clock3,
  MessageSquareText,
  RefreshCw,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { JOB_STATUS_LABELS, SEVERITY_OPTIONS } from '../constants';
import {
  fetchAlarmRecords,
  fetchChannels,
  fetchRules,
} from '../service';
import type {
  AlarmChannelRecord,
  AlarmRecordQuery,
  AlarmRecordRecord,
} from '../types';
import { validAlarmInstanceId } from '../instanceRoute';
import { formatTime } from '../utils';

const DEFAULT_PAGE_SIZE = 10;

type RecordFilters = Omit<AlarmRecordQuery, 'pageNo' | 'pageSize' | 'jobInstanceId'> & { jobInstanceId?: string };

// Operators enter Beijing wall time regardless of the browser's timezone.
const alarmTime = (value?: Dayjs | null) => value ? `${value.format('YYYY-MM-DDTHH:mm:ss')}+08:00` : undefined;
const pickerTime = (value?: string) => value ? dayjs(value.slice(0, 19)) : null;
const statusOptions = Object.entries(JOB_STATUS_LABELS).map(([value, label]) => ({ value, label }));

interface DisplayStyle {
  label: string;
  className: string;
}

/**
 * 严重级别样式。
 */
const SEVERITY_STYLE_MAP: Record<
  string,
  DisplayStyle
> = {
  INFO: {
    label: '信息',
    className: 'alarm-record-badge--info',
  },
  WARN: {
    label: '警告',
    className: 'alarm-record-badge--warning',
  },
  CRITICAL: {
    label: '严重',
    className: 'alarm-record-badge--critical',
  },
};

/**
 * 任务状态样式。
 */
const STATUS_STYLE_MAP: Record<
  string,
  Pick<DisplayStyle, 'className'>
> = {
  CREATED: {
    className: 'alarm-record-badge--neutral',
  },
  SCHEDULED: {
    className: 'alarm-record-badge--info',
  },
  PENDING: {
    className: 'alarm-record-badge--warning',
  },
  INITIALIZING: {
    className: 'alarm-record-badge--info',
  },
  RUNNING: {
    className: 'alarm-record-badge--info',
  },
  FINISHED: {
    className: 'alarm-record-badge--success',
  },
  FAILED: {
    className: 'alarm-record-badge--critical',
  },
  FAILING: {
    className: 'alarm-record-badge--critical',
  },
  CANCELED: {
    className: 'alarm-record-badge--neutral',
  },
  CANCELING: {
    className: 'alarm-record-badge--warning',
  },
  DOING_SAVEPOINT: {
    className: 'alarm-record-badge--warning',
  },
  SAVEPOINT_DONE: {
    className: 'alarm-record-badge--success',
  },
  UNKNOWABLE: {
    className: 'alarm-record-badge--neutral',
  },
  TEST: {
    className: 'alarm-record-badge--info',
  },
};

const DEFAULT_STATUS_STYLE: Pick<DisplayStyle, 'className'> = {
  className: 'alarm-record-badge--neutral',
};

interface RecordTabProps {
  linkedInstanceId?: string;
  onClearLink: () => void;
  active: boolean;
  onSetup: (view: 'channels' | 'rules') => void;
}

const RecordTab: React.FC<RecordTabProps> = ({ linkedInstanceId, onClearLink, active, onSetup }) => {
  const intl = useIntl();

  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [needsSetup, setNeedsSetup] = useState<'channels' | 'rules'>();
  const requestSeq = useRef(0);

  const [records, setRecords] = useState<
    AlarmRecordRecord[]
  >([]);

  const [pageNo, setPageNo] = useState(1);

  const [pageSize, setPageSize] = useState(
    DEFAULT_PAGE_SIZE,
  );

  const [total, setTotal] = useState(0);

  const [channelTypes, setChannelTypes] =
    useState<string[]>([]);
  const [ruleOptions, setRuleOptions] = useState<{ value: string; label: string }[]>([]);
  const [ruleSearch, setRuleSearch] = useState('');

  /**
   * 页面当前选择的筛选条件。
   * 点击“筛选”后才提交给接口。
   */
  const [filterValues, setFilterValues] =
    useState<RecordFilters>({ jobInstanceId: linkedInstanceId });

  /**
   * 已经提交给接口的筛选条件。
   * 翻页和刷新时继续使用该条件。
   */
  const [appliedFilters, setAppliedFilters] =
    useState<RecordFilters>({ jobInstanceId: linkedInstanceId });
  const instanceId = filterValues.jobInstanceId?.trim();
  const invalidInstanceId = Boolean(instanceId && !validAlarmInstanceId(instanceId));

  const ruleFilterOptions = useMemo(() => {
    const options = new Map(ruleOptions.map(({ value, label }) => [value, label]));
    // Rules can be deleted before their delivery history. Keep those IDs searchable.
    const ids = [filterValues.ruleId, ruleSearch.trim(), ...records.map((record) => record.ruleId)];
    ids.forEach((id) => {
      const value = id == null ? '' : String(id);
      if (validAlarmInstanceId(value) && !options.has(value)) options.set(value, `规则 #${value}`);
    });
    return Array.from(options, ([value, label]) => ({ value, label }));
  }, [filterValues.ruleId, records, ruleOptions, ruleSearch]);

  /**
   * 查询告警记录。
   */
  const fetchRecords = useCallback(
    async (
      page: number,
      size: number,
      filters: RecordFilters,
    ) => {
      const seq = ++requestSeq.current;
      setLoading(true);
      setFailed(false);

      try {
        const res = await fetchAlarmRecords({
          pageNo: page,
          pageSize: size,
          ...filters,
        });

        if (seq !== requestSeq.current) return;
        if (res?.code === 0 && res.data) {
          setRecords(
            Array.isArray(res.data.list)
              ? res.data.list
              : [],
          );

          setTotal(res.data.total || 0);
          return;
        }

        throw new Error('告警记录接口返回失败');
      } catch {
        if (seq !== requestSeq.current) return;
        setFailed(true);
        setRecords([]);
        setTotal(0);
        console.warn('读取告警记录失败', { page, hasInstanceFilter: Boolean(filters.jobInstanceId) });
      } finally {
        if (seq === requestSeq.current) setLoading(false);
      }
    },
    [],
  );

  /**
   * 查询告警通道类型和规则，作为筛选选项。
   */
  const fetchFilterOptions =
    useCallback(async () => {
      try {
        // A rules request failure must not hide channel options or imply that nothing was configured.
        const [channelResult, ruleResult] = await Promise.allSettled([fetchChannels(), fetchRules()]);
        const res = channelResult.status === 'fulfilled' ? channelResult.value : undefined;
        const rules = ruleResult.status === 'fulfilled' ? ruleResult.value : undefined;
        if (rules?.code === 0 && Array.isArray(rules.data)) {
          setRuleOptions(rules.data.flatMap((rule) => rule.id == null ? [] : [{
            value: String(rule.id), label: rule.name || `规则 #${rule.id}`,
          }]));
        }
        let setup: 'channels' | 'rules' | undefined;
        if (res?.code === 0 && Array.isArray(res.data)) {
          if (!res.data.some(({ enabled }) => enabled === 1)) setup = 'channels';
          else if (rules?.code === 0 && Array.isArray(rules.data) && !rules.data.some(({ enabled }) => enabled === 1)) setup = 'rules';
        }
        setNeedsSetup(setup);

        if (
          res?.code !== 0 ||
          !Array.isArray(res.data)
        ) {
          setChannelTypes([]);
          return;
        }

        const types = Array.from(
          new Set(
            res.data
              .map(
                (
                  channel: AlarmChannelRecord,
                ) => channel.channelType,
              )
              .filter(
                (
                  channelType,
                ): channelType is string =>
                  Boolean(channelType),
              ),
          ),
        );

        setChannelTypes(types);
      } catch {
        setChannelTypes([]);
      }
    }, []);

  const wasActiveRef = useRef(active);
  useEffect(() => {
    if (active) void fetchFilterOptions();
  }, [active, fetchFilterOptions]);
  useEffect(() => {
    const becameActive = active && !wasActiveRef.current;
    wasActiveRef.current = active;
    if (becameActive) {
      // 切换回告警记录页签时重新拉取列表，及时呈现通道测试或任务失败触发的新记录。
      void fetchRecords(pageNo, pageSize, appliedFilters);
    }
  }, [active, appliedFilters, fetchRecords, pageNo, pageSize]);

  useEffect(() => {
    void fetchRecords(1, DEFAULT_PAGE_SIZE, { jobInstanceId: linkedInstanceId });
    return () => { requestSeq.current += 1; };
  }, [linkedInstanceId, fetchRecords]);

  /**
   * 当前筛选控件是否存在值。
   */
  const hasFilterValues = useMemo(
    () =>
      Object.values(filterValues).some((value) => value != null && value !== ''),
    [filterValues],
  );

  /**
   * 当前接口查询是否应用了筛选条件。
   */
  const hasAppliedFilters = useMemo(
    () =>
      Object.values(appliedFilters).some((value) => value != null && value !== ''),
    [appliedFilters],
  );

  /**
   * 提交筛选。
   */
  const handleFilter = () => {
    if (invalidInstanceId) return;
    const nextFilters: RecordFilters = {
      ...filterValues,
      keyword: filterValues.keyword?.trim() || undefined,
      // 保留原字符串，避免任务实例 Long ID 在浏览器中丢失精度。
      jobInstanceId: instanceId || undefined,
    };

    setAppliedFilters(nextFilters);
    setPageNo(1);

    void fetchRecords(
      1,
      pageSize,
      nextFilters,
    );
  };

  /**
   * 重置筛选条件。
   */
  const handleReset = () => {
    if (linkedInstanceId) {
      onClearLink();
      return;
    }
    setFilterValues({});
    setRuleSearch('');
    setAppliedFilters({});
    setPageNo(1);

    void fetchRecords(1, pageSize, {});
  };

  /**
   * 刷新当前页。
   */
  const handleRefresh = () => {
    void fetchRecords(
      pageNo,
      pageSize,
      appliedFilters,
    );
  };

  /**
   * 处理服务端分页。
   */
  const handlePageChange = (page: number, nextPageSize: number) => {
    const nextPage = nextPageSize !== pageSize ? 1 : page;

    setPageNo(nextPage);
    setPageSize(nextPageSize);

    void fetchRecords(
      nextPage,
      nextPageSize,
      appliedFilters,
    );
  };

  /**
   * 表格列。
   */
  const columns = useMemo<
    ColumnsType<AlarmRecordRecord>
  >(
    () => [
      {
        title: '告警信息',
        key: 'alarmInfo',
        width: 350,
        render: (_, record) => {
          const jobTitle =
            record.jobName ||
            (record.jobInstanceId
              ? `任务实例 #${record.jobInstanceId}`
              : '未知任务');

          return (
            <div className="flex min-w-0 items-center gap-3">
              <div
                className={[
                  'flex h-9 w-9 shrink-0',
                  'items-center justify-center',
                  'rounded-lg',
                  'alarm-record-icon',
                  record.success === 1
                    ? 'alarm-record-icon--success'
                    : 'alarm-record-icon--failure',
                ].join(' ')}
              >
                {record.success === 1 ? (
                  <CheckCircle2 className="h-[18px] w-[18px]" />
                ) : (
                  <XCircle className="h-[18px] w-[18px]" />
                )}
              </div>

              <div className="min-w-0 flex-1">
                <Tooltip
                  title={jobTitle}
                  placement="topLeft"
                >
                  <p className="alarm-record-job-title m-0 truncate text-sm font-semibold">
                    {jobTitle}
                  </p>
                </Tooltip>

                <Tooltip
                  title={
                    record.content || undefined
                  }
                  placement="topLeft"
                >
                  <p className="alarm-record-job-content m-0 mt-1 truncate text-sm leading-5">
                    {record.content ||
                      '暂无告警内容'}
                  </p>
                </Tooltip>
              </div>
            </div>
          );
        },
      },
      {
        title: '任务状态',
        dataIndex: 'newStatus',
        key: 'newStatus',
        width: 130,
        render: (status?: string) => {
          if (!status) {
            return (
              <span className="alarm-record-empty text-sm">
                -
              </span>
            );
          }

          const statusStyle =
            STATUS_STYLE_MAP[status] || DEFAULT_STATUS_STYLE;

          return (
            <span
              className={[
                'inline-flex rounded-md',
                'alarm-record-badge',
                'px-2 py-1',
                'text-[14px] font-medium',
                statusStyle.className,
              ].join(' ')}
            >
              {JOB_STATUS_LABELS[status] || '未知状态'}
            </span>
          );
        },
      },
      {
        title: '严重级别',
        dataIndex: 'severity',
        key: 'severity',
        width: 110,
        render: (severity?: string) => {
          if (!severity) {
            return (
              <span className="alarm-record-empty text-sm">
                -
              </span>
            );
          }

          const severityStyle =
            SEVERITY_STYLE_MAP[severity];

          if (!severityStyle) {
            return (
              <span className="alarm-record-empty text-sm">
                {severity}
              </span>
            );
          }

          return (
            <span
              className={[
                'inline-flex rounded-full',
                'alarm-record-badge',
                'px-2 py-0.5',
                'text-[14px] font-medium',
                severityStyle.className,
              ].join(' ')}
            >
              {severityStyle.label}
            </span>
          );
        },
      },
      {
        title: '告警通道',
        dataIndex: 'channelType',
        key: 'channelType',
        width: 150,
        render: (channelType?: string) => (
          <span className="alarm-record-channel inline-flex max-w-full items-center gap-1.5 text-sm">
            <BellRing className="alarm-record-channel__icon h-3.5 w-3.5 shrink-0" />

            <Tooltip
              title={channelType || undefined}
            >
              <span className="truncate">
                {channelType || '-'}
              </span>
            </Tooltip>
          </span>
        ),
      },
      {
        title: '投递结果',
        key: 'deliveryResult',
        width: 160,
        render: (_, record) => {
          const delivered =
            record.success === 1;

          const tooltipContent = (
            <div
              className="min-w-0 max-w-full overflow-hidden py-1"
              style={{
                width: '100%',
              }}
            >
              <div>
                <p className="m-0 text-sm font-medium text-white/60">
                  告警内容
                </p>

                <p
                  className="m-0 mt-1 max-h-[180px] overflow-x-hidden overflow-y-auto whitespace-pre-wrap break-words text-sm leading-5 text-white"
                  style={{
                    overflowWrap: 'anywhere',
                    wordBreak: 'break-word',
                  }}
                >
                  {record.content ||
                    '暂无告警内容'}
                </p>
              </div>

              {record.errorMessage && (
                <div className="mt-3 border-t border-white/15 pt-3">
                  <p className="m-0 text-sm font-medium text-white/60">
                    错误信息
                  </p>

                  <p
                    className="m-0 mt-1 max-h-[180px] overflow-x-hidden overflow-y-auto whitespace-pre-wrap break-words text-sm leading-5 text-red-200"
                    style={{
                      overflowWrap: 'anywhere',
                      wordBreak: 'break-word',
                    }}
                  >
                    {record.errorMessage}
                  </p>
                </div>
              )}
            </div>
          );

          return (
            <div className="flex items-center gap-2">
              <span
                className={[
                  'inline-flex items-center gap-1.5',
                  'alarm-record-delivery whitespace-nowrap text-sm font-medium',
                  delivered
                    ? 'alarm-record-delivery--success'
                    : 'alarm-record-delivery--failure',
                ].join(' ')}
              >
                <span
                  className={[
                    'h-1.5 w-1.5 rounded-full',
                    'alarm-record-delivery__indicator',
                    delivered
                      ? 'alarm-record-delivery__indicator--success'
                      : 'alarm-record-delivery__indicator--failure',
                  ].join(' ')}
                />

                {delivered
                  ? '投递成功'
                  : '投递失败'}
              </span>

              <Tooltip
                title={tooltipContent}
                placement="topRight"
                color="var(--st-color-bg-panel)"
                styles={{
                  root: {
                    maxWidth: 'calc(100vw - 24px)',
                  },
                  body: {
                    width: 'min(360px, calc(100vw - 48px))',
                    maxWidth: 'calc(100vw - 48px)',
                    boxSizing: 'border-box',
                    overflow: 'hidden',
                    padding: '10px 12px',
                    borderRadius: 10,
                    border: '1px solid rgba(33, 135, 168, 0.72)',
                    boxShadow: '0 12px 28px rgba(0, 25, 34, 0.3)',
                  },
                }}
              >
                <button
                  type="button"
                  aria-label="查看告警详情"
                  className={[
                    'inline-flex h-7 w-7 shrink-0',
                    'items-center justify-center',
                    'alarm-record-detail-button rounded-md',
                    'transition-colors duration-200',
                    'focus-visible:outline-none',
                    'focus-visible:ring-2',
                    'focus-visible:ring-slate-300',
                  ].join(' ')}
                >
                  <MessageSquareText className="h-3.5 w-3.5" />
                </button>
              </Tooltip>
            </div>
          );
        },
      },
      {
        title: '异常发生时间',
        dataIndex: 'occurredTime',
        key: 'occurredTime',
        width: 180,
        render: (occurredTime?: string) => (
          <span className="alarm-record-time inline-flex items-center gap-1.5 whitespace-nowrap text-sm">
            <Clock3 className="alarm-record-time__icon h-3.5 w-3.5 shrink-0" />

            {occurredTime
              ? formatTime(occurredTime)
              : '-'}
          </span>
        ),
      },
      {
        title: '发送时间',
        dataIndex: 'sentTime',
        key: 'sentTime',
        width: 180,
        render: (sentTime?: string) => (
          <span className="alarm-record-time inline-flex items-center gap-1.5 whitespace-nowrap text-sm">
            <Clock3 className="alarm-record-time__icon h-3.5 w-3.5 shrink-0" />

            {sentTime
              ? formatTime(sentTime)
              : '-'}
          </span>
        ),
      },
    ],
    [],
  );

  return (
    <div className="alarm-record-layout">
      <div className="mb-3 flex shrink-0 flex-wrap items-start gap-2">
        <Input
          aria-label="告警记录关键字"
          placeholder="搜索任务名称、告警内容、错误原因或实例 ID"
          className="w-[340px]"
          allowClear
          value={filterValues.keyword ?? ''}
          onChange={(event) => setFilterValues((prev) => ({ ...prev, keyword: event.target.value }))}
          onPressEnter={handleFilter}
        />
        <Select
          aria-label="告警规则"
          placeholder="规则名或 ID"
          allowClear
          showSearch
          filterOption={(search, option) => {
            const term = search.trim().toLowerCase();
            return option?.value === term || Boolean(option?.label.toLowerCase().includes(term));
          }}
          className="w-[164px]"
          value={filterValues.ruleId}
          options={ruleFilterOptions}
          searchValue={ruleSearch}
          onSearch={setRuleSearch}
          onChange={(ruleId) => {
            setRuleSearch('');
            setFilterValues((prev) => ({ ...prev, ruleId }));
          }}
        />
        <Select
          aria-label="任务状态"
          placeholder="任务状态"
          allowClear
          className="w-[130px]"
          value={filterValues.newStatus}
          options={statusOptions}
          onChange={(newStatus) => setFilterValues((prev) => ({ ...prev, newStatus }))}
        />
        <DatePicker.RangePicker
          aria-label="发送时间（北京时间）"
          placeholder={['发送开始时间', '发送结束时间']}
          format="YYYY-MM-DD HH:mm:ss"
          showTime
          allowEmpty={[true, true]}
          className="w-[440px]"
          value={filterValues.startTime || filterValues.endTime
            ? [pickerTime(filterValues.startTime), pickerTime(filterValues.endTime)] : null}
          onChange={(range) => setFilterValues((prev) => ({
            ...prev, startTime: alarmTime(range?.[0]), endTime: alarmTime(range?.[1]),
          }))}
        />
      </div>

      <div className="mb-3 flex shrink-0 flex-wrap items-start gap-2">
        <Select
          aria-label="严重级别"
          placeholder="严重级别"
          allowClear
          className="w-[130px]"
          value={filterValues.severity}
          options={SEVERITY_OPTIONS}
          onChange={(severity) => setFilterValues((prev) => ({ ...prev, severity }))}
        />
        <Select
          aria-label="告警通道"
          placeholder="告警通道"
          allowClear
          className="w-[150px]"
          value={filterValues.channelType}
          options={channelTypes.map((value) => ({ value, label: value }))}
          onChange={(channelType) => setFilterValues((prev) => ({ ...prev, channelType }))}
        />
        <Select
          aria-label="投递状态"
          placeholder="投递状态"
          allowClear
          className="w-[130px]"
          value={filterValues.success}
          options={[{ value: 1, label: '投递成功' }, { value: 0, label: '投递失败' }]}
          onChange={(success) => setFilterValues((prev) => ({ ...prev, success }))}
        />
        <div className="w-[200px]">
          <Input
            aria-label="任务实例 ID"
            aria-invalid={invalidInstanceId}
            aria-describedby={invalidInstanceId ? 'alarm-record-instance-error' : undefined}
            placeholder="任务实例 ID"
            allowClear
            inputMode="numeric"
            value={filterValues.jobInstanceId}
            status={invalidInstanceId ? 'error' : undefined}
            onChange={(event) => setFilterValues((prev) => ({ ...prev, jobInstanceId: event.target.value }))}
            onPressEnter={handleFilter}
          />
          {invalidInstanceId && (
            <span id="alarm-record-instance-error" className="text-[color:var(--st-color-error)]">
              请输入有效的任务实例 ID
            </span>
          )}
        </div>
        <Button aria-label="筛选" type="primary" onClick={handleFilter}
          disabled={invalidInstanceId || loading} loading={loading}>筛选</Button>
        <Button icon={<RotateCcw className="h-4 w-4" />} onClick={handleReset}
          disabled={!hasFilterValues && !hasAppliedFilters}>重置</Button>
      </div>

      <div className="mb-3 flex shrink-0 items-center justify-between gap-3">
        <div>
          <p className="alarm-record-summary-title m-0 text-sm font-medium">
            共 {total} 条告警记录
          </p>

        </div>

        <Button
          icon={
            <RefreshCw className="h-4 w-4" />
          }
          loading={loading}
          onClick={handleRefresh}
          className="rounded-full"
        >
          刷新
        </Button>
      </div>

      {/* 告警记录表格 */}
      <div
        className={[
          'overflow-hidden rounded-xl',
          'alarm-record-table-shell',
        ].join(' ')}
      >
        <Table<AlarmRecordRecord>
          rowKey={(record) =>
            String(
              record.id ??
                `${record.jobInstanceId}-${record.sentTime}`,
            )
          }
          size="middle"
          tableLayout="fixed"
          sticky
          loading={loading}
          columns={columns}
          dataSource={records}
          scroll={{
            x: 1260,
            y: '100%',
          }}
          pagination={false}
          locale={{
            emptyText: (
              <div className="py-12">
                <Empty
                  image={
                    Empty.PRESENTED_IMAGE_SIMPLE
                  }
                  description={
                    loading ? '正在加载告警记录'
                      : failed ? '告警记录加载失败'
                      : needsSetup === 'channels' ? '尚未配置启用的告警通道'
                      : needsSetup === 'rules' ? '尚未配置启用的告警规则'
                      : hasAppliedFilters ? '没有找到符合条件的告警记录'
                      : '暂时还没有告警记录'
                  }
                >
                  {!loading && failed && <Button onClick={handleRefresh}>重试读取告警记录</Button>}
                  {!loading && !failed && needsSetup && (
                    <Button onClick={() => onSetup(needsSetup)}>
                      {needsSetup === 'channels' ? '配置告警通道' : '配置告警规则'}
                    </Button>
                  )}
                </Empty>
              </div>
            ),
          }}
          className={[
            'alarm-record-table',
            '[&_.ant-table]:bg-transparent',
            '[&_.ant-table-container]:border-0',

            '[&_.ant-table-thead>tr>th]:py-3.5',
            '[&_.ant-table-thead>tr>th]:text-sm',
            '[&_.ant-table-thead>tr>th]:font-medium',

            '[&_.ant-table-tbody>tr>td]:py-3.5',
            '[&_.ant-table-tbody>tr>td]:transition-colors',

            '[&_.ant-table-cell]:align-middle',

            '[&_.ant-table-body::-webkit-scrollbar]:h-2',
            '[&_.ant-table-body::-webkit-scrollbar]:w-2',
            '[&_.ant-table-body::-webkit-scrollbar-track]:bg-transparent',
            '[&_.ant-table-body::-webkit-scrollbar-thumb]:rounded-full',
            '[&_.ant-table-body::-webkit-scrollbar-thumb]:bg-[var(--st-color-primary)]',
            '[&_.ant-table-body::-webkit-scrollbar-thumb:hover]:bg-[var(--st-color-accent)]',
          ].join(' ')}
        />
        <Pagination
          className="alarm-record-pagination"
          current={pageNo}
          pageSize={pageSize}
          total={total}
          disabled={loading || total === 0}
          showSizeChanger
          showQuickJumper={total > pageSize * 3}
          pageSizeOptions={[10, 20, 50, 100]}
          showTotal={(value) => intl.formatMessage(
            { id: 'pages.alarm.pagination.total', defaultMessage: '共 {total} 条' },
            { total: value },
          )}
          onChange={handlePageChange}
        />
      </div>
    </div>
  );
};

export default RecordTab;
