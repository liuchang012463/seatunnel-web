import { onlineIngestionTabs } from '../../../config/onlineIngestion';
import { asNumber, chartBytesToRaw, chartRecordsToRaw, toBytes, toRecords } from '../bi/metricFormat';
import { ApiChartData, ChartDataItem, SummaryData, TaskType, TimeRange } from './types';


export const transformChartData = (trendData: ChartDataItem[], timeRange: TimeRange) => {
  return {
    data: trendData.map((item) => item.value),
    xAxis: trendData.map((item) => item.date),
  };
};

export const calculateSuccessRate = (successTasks: number, completedTasks: number) => {
  if (completedTasks <= 0) return null;
  return Math.round((successTasks / completedTasks) * 100);
};

export const endedTaskSuccessRate = (success: number, failed: number) =>
  success + failed > 0 ? (success / (success + failed)) * 100 : null;

export const successRateScope = '成功 / (成功 + 失败)，不含运行中与手动停止';

export const timeRangeMap = {
  '最近12小时': 'H12' as TimeRange,
  '最近一周': 'D7' as TimeRange,
  '最近24小时': 'H24' as TimeRange,
};

const individualTaskTypeOptions: { label: string; value: TaskType }[] = [
  ...onlineIngestionTabs.map(({ label, taskType }) => ({ label, value: taskType })),
  { label: '离线导入', value: 'FILE_INGEST' },
];

export type TaskFilter = TaskType | 'ALL';
export const taskTypes = individualTaskTypeOptions.map(({ value }) => value);
export const taskTypeOptions = [{ label: '全部任务类型', value: 'ALL' as const }, ...individualTaskTypeOptions];

export const recordUnitLabel = (unit: unknown) =>
  String(unit || '').startsWith('100M') ? '亿条' : String(unit || '').includes('万') ? '万条' : '条';

export const byteUnitLabel = (unit: unknown) => (!unit || unit === '-' || unit === 'B') ? '字节' : String(unit);

export function combineSummaries(summaries: SummaryData[]): SummaryData {
  return summaries.reduce<SummaryData>((total, summary) => ({
    ...total,
    totalRecords: total.totalRecords + toRecords(summary),
    totalBytes: total.totalBytes + toBytes(summary),
    definitionCount: total.definitionCount + asNumber(summary.definitionCount),
    totalTasks: total.totalTasks + asNumber(summary.totalTasks),
    successTasks: total.successTasks + asNumber(summary.successTasks),
    failedTasks: total.failedTasks + asNumber(summary.failedTasks),
    runningTasks: total.runningTasks + asNumber(summary.runningTasks),
    stoppedTasks: total.stoppedTasks + asNumber(summary.stoppedTasks),
  }), {
    totalRecords: 0, totalBytes: 0, definitionCount: 0, totalTasks: 0, successTasks: 0, failedTasks: 0,
    runningTasks: 0, stoppedTasks: 0, avgRecordDelay: 0, totalRecordsUnit: '条', totalBytesUnit: 'B',
  });
}

export function combineTrends(charts: ApiChartData[]): ApiChartData {
  function sum(key: keyof ApiChartData, toRaw: (point: ChartDataItem) => number, unit: string) {
    const buckets = new Map<string, number | null>();
    for (const chart of charts) {
      for (const point of chart[key]) {
        if (!point.date) continue;
        const previous = buckets.get(point.date) ?? null;
        // A missing sample is not zero. Preserve null if no task type has a value at this time.
        buckets.set(point.date, point.value == null ? previous : (previous ?? 0) + toRaw(point));
      }
    }
    return [...buckets].sort(([a], [b]) => a.localeCompare(b)).map(([date, value]) => ({ date, value, unit }));
  }

  return {
    recordsTrend: sum('recordsTrend', chartRecordsToRaw, '条'),
    bytesTrend: sum('bytesTrend', chartBytesToRaw, 'B'),
    recordsSpeedTrend: sum('recordsSpeedTrend', ({ value }) => asNumber(value), ''),
    bytesSpeedTrend: sum('bytesSpeedTrend', ({ value }) => asNumber(value), ''),
  };
}
