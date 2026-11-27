import { calculateSuccessRate, combineSummaries, combineTrends, endedTaskSuccessRate } from './utils';

describe('task overview metrics helpers', () => {
  it('leaves the rate unavailable when no task has reached a terminal state', () => {
    expect(calculateSuccessRate(0, 0)).toBeNull();
  });

  it('calculates success using terminal task outcomes', () => {
    expect(calculateSuccessRate(2, 3)).toBe(67);
    expect(endedTaskSuccessRate(3, 1)).toBe(75);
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
      { date: '2026-11-25', value: 0, unit: '条' }, { date: '2026-11-26', value: 20002, unit: '条' },
    ]);
    expect(trends.bytesTrend[0].value).toBe(1056);
    expect(trends.recordsSpeedTrend[0].value).toBe(3.5);
    expect(trends.bytesSpeedTrend[0].value).toBeNull();
  });
});
