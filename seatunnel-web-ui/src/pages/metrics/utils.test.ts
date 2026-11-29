import { combineSummaries, combineTrends, endedTaskSuccessRate, recordUnitLabel, toMegabyteSamples, transformChartData } from './utils';

describe('task overview metrics helpers', () => {
  it('calculates success using terminal task outcomes', () => {
    expect(endedTaskSuccessRate(3, 1)).toBe(75);
    expect(endedTaskSuccessRate(2, 1)).toBeCloseTo(66.67);
    expect(endedTaskSuccessRate(0, 0)).toBeNull();
  });

  it('combines raw counts and bytes across differently scaled task types', () => {
    const base = { definitionCount: 2, totalTasks: 5, successTasks: 3, failedTasks: 1, runningTasks: 1, stoppedTasks: 0, avgRecordDelay: 0 };
    expect(combineSummaries([
      { ...base, totalBytes: 1, totalBytesUnit: 'MB', totalRecords: 2, totalRecordsUnit: '万' },
      { ...base, totalBytes: 512, totalBytesUnit: 'KB', totalRecords: 5, totalRecordsUnit: '条' },
    ])).toMatchObject({ totalBytes: 1572864, totalRecords: 20005, totalTasks: 10, successTasks: 6, failedTasks: 2 });
  });

  it('normalizes each trend bucket, sums throughput and preserves missing values', () => {
    const trends = combineTrends([
      {
        recordsTrend: [{ date: '2026-11-26', value: 2, unit: '万 records' }],
        bytesTrend: [{ date: '2026-11-26', value: 1, unit: 'KB' }],
        recordsSpeedTrend: [{ date: '2026-11-26', value: 3 }],
        bytesSpeedTrend: [{ date: '2026-11-26', value: null }],
      },
      {
        recordsTrend: [{ date: '2026-11-26', value: 2, unit: 'records' }, { date: '2026-11-25', value: 0, unit: 'records' }],
        bytesTrend: [{ date: '2026-11-26', value: 32, unit: 'B' }],
        recordsSpeedTrend: [{ date: '2026-11-26', value: 0.5 }],
        bytesSpeedTrend: [{ date: '2026-11-26', value: null }],
      },
    ]);
    expect(trends.recordsTrend).toEqual([
      { date: '2026-11-25', value: 0, unit: '万条' }, { date: '2026-11-26', value: 2, unit: '万条' },
    ]);
    expect(trends.bytesTrend[0]).toMatchObject({ value: 1.03, unit: 'KB' });
    expect(trends.recordsSpeedTrend[0].value).toBe(3.5);
    expect(trends.bytesSpeedTrend[0].value).toBeNull();
  });

  it('chooses a consistent scale from the aggregate series and accepts incomplete responses', () => {
    const date = '2026-11-26';
    const trends = combineTrends([
      { recordsTrend: [{ date, value: 1.234, unit: '100M records' }], bytesTrend: [{ date, value: 2.34, unit: 'GB' }] },
      { recordsTrend: [{ date, value: 600, unit: '万' }], bytesTrend: [{ date, value: 120.5, unit: 'MB' }] },
      { recordsTrend: null, bytesTrend: [{ date: '2026-11-25', value: null, unit: 'B' }] },
      {},
    ]);
    expect(trends.recordsTrend).toEqual([{ date, value: 1.29, unit: '亿条' }]);
    expect(recordUnitLabel(trends.recordsTrend[0].unit)).toBe('亿条');
    expect(trends.bytesTrend).toEqual([
      { date: '2026-11-25', value: null, unit: 'GB' }, { date, value: 2.46, unit: 'GB' },
    ]);
    expect(trends.bytesSpeedTrend).toEqual([]);
    expect(transformChartData(null)).toEqual({ data: [], xAxis: [] });
    expect(transformChartData()).toEqual({ data: [], xAxis: [] });
  });

  it('leaves a gap for missing byte rates without dropping measured zeros', () => {
    expect(toMegabyteSamples([null, 0, 1_250_000])).toEqual([null, 0, 1.25]);
  });
});
