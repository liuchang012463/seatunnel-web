import { onlineIngestionTabs } from '../../../config/onlineIngestion';
import { toMegabytes } from '../common/utils/throughput';
import { asNumber, chartBytesToRaw, chartRecordsToRaw, toBytes, toRecords } from '../bi/metricFormat';
import { ApiChartData, ChartDataItem, ChartDataSet, SummaryData, TaskType } from './types';


export const transformChartData = (trendData?: ChartDataItem[] | null): ChartDataSet => {
  const points = trendData ?? [];
  return {
    data: points.map((item) => item.value),
    xAxis: points.map((item) => item.date),
  };
};

export const toMegabyteSamples = (values: ChartDataSet['data']) =>
  values.map((value) => value == null ? null : toMegabytes(value));

export const endedTaskSuccessRate = (success: number, failed: number) =>
  success + failed > 0 ? (success / (success + failed)) * 100 : null;

export const successRateScope = '成功 / (成功 + 失败)，不含运行中与手动停止';

const individualTaskTypeOptions: { label: string; value: TaskType }[] = [
  ...onlineIngestionTabs.map(({ label, taskType }) => ({ label, value: taskType })),
  { label: '离线导入', value: 'FILE_INGEST' },
];

export type TaskFilter = TaskType | 'ALL';
export const taskTypes = individualTaskTypeOptions.map(({ value }) => value);
export const taskTypeOptions = [{ label: '全部任务类型', value: 'ALL' as const }, ...individualTaskTypeOptions];

export const recordUnitLabel = (unit: unknown) => {
  const label = String(unit || '');
  if (label.startsWith('100M') || label.includes('亿')) return '亿条';
  return label.includes('万') ? '万条' : '条';
};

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

type TrendScale = readonly (readonly [unit: string, factor: number])[];
const recordTrendScale: TrendScale = [['亿条', 100_000_000], ['万条', 10_000]];
const byteTrendScale: TrendScale = [['TB', 2 ** 40], ['GB', 2 ** 30], ['MB', 2 ** 20], ['KB', 2 ** 10]];

export function combineTrends(charts: ApiChartData[]): Record<keyof ApiChartData, ChartDataItem[]> {
  function sum(key: keyof ApiChartData, toRaw: (point: ChartDataItem) => number, baseUnit: string, scales?: TrendScale) {
    const buckets = new Map<string, number | null>();
    for (const chart of charts) {
      for (const point of chart[key] ?? []) {
        if (!point.date) continue;
        const previous = buckets.get(point.date) ?? null;
        // 一个时段内所有任务类型都缺测时保留断点，区别于实测为零。
        buckets.set(point.date, point.value == null ? previous : (previous ?? 0) + toRaw(point));
      }
    }
    let peak = 0;
    if (scales) for (const value of buckets.values()) peak = Math.max(peak, Math.abs(value ?? 0));
    // 先按原始单位汇总，再用一个统一的量级绘制整条趋势。速率保留原值。
    const [unit, factor] = scales?.find(([, threshold]) => peak >= threshold) ?? [baseUnit, 1];
    return [...buckets].sort(([a], [b]) => a.localeCompare(b)).map(([date, value]) => ({
      date, value: value == null || !scales ? value : Number((value / factor).toFixed(2)), unit,
    }));
  }

  return {
    recordsTrend: sum('recordsTrend', chartRecordsToRaw, '条', recordTrendScale),
    bytesTrend: sum('bytesTrend', chartBytesToRaw, 'B', byteTrendScale),
    recordsSpeedTrend: sum('recordsSpeedTrend', ({ value }) => asNumber(value), ''),
    bytesSpeedTrend: sum('bytesSpeedTrend', ({ value }) => asNumber(value), ''),
  };
}
