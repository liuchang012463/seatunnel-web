import { explorationMetadataStatus, profilerStatus, sampleStatus } from '../explorationStatus';

describe('exploration task status', () => {
  it.each([
    ['READY', 'SUCCESS', '元数据已就绪', 'success'],
    ['READY', 'QUEUED', '扫描中', 'processing'],
    ['READY', 'RUNNING', '扫描中', 'processing'],
    ['READY', 'FAILED', '扫描异常', 'error'],
    ['READY', 'UNKNOWN', '扫描状态未知', 'warning'],
    ['READY', 'NEVER', '等待首次扫描', 'processing'],
    ['READY', undefined, '等待首次扫描', 'processing'],
    ['READY', 'OTHER', '未扫描', 'default'],
    ['PENDING', undefined, '同步中', 'processing'],
    ['SYNCING', 'SUCCESS', '同步中', 'processing'],
    ['WAITING', undefined, '同步中', 'processing'],
    ['ERROR', 'SUCCESS', '同步异常', 'error'],
    ['DELETING', 'RUNNING', '删除中', 'warning'],
    ['UNSUPPORTED', undefined, '未接入', 'default'],
    [undefined, undefined, '未初始化', 'default'],
  ])('maps metadata %s and scan %s to %s', (metadataSyncStatus, scanStatus, label, color) => {
    expect(explorationMetadataStatus({ metadataSyncStatus, scanStatus })).toEqual({ label, color });
  });

  it.each([
    ['SUCCESS', '统计已完成', '样例已就绪', 'success'],
    ['QUEUED', '统计中', '采集中', 'processing'],
    ['RUNNING', '统计中', '采集中', 'processing'],
    ['FAILED', '统计异常', '采集异常', 'error'],
    ['UNKNOWN', '统计状态未知', '采集状态未知', 'warning'],
    ['NEVER', '未统计', '未采集', 'default'],
  ])('maps agent state %s independently for profiling and sampling', (status, profileLabel, sampleLabel, color) => {
    expect(profilerStatus({ profilerSupported: true, profileStatus: status })).toEqual({ label: profileLabel, color });
    expect(sampleStatus({ sampleDataSupported: true, sampleAgentSupported: true, sampleStatus: status }))
      .toEqual({ label: sampleLabel, color });
  });

  it('distinguishes an unsupported capability from sampling within the scan', () => {
    const unsupported = { label: '不支持', color: 'default' };
    expect(profilerStatus({ profilerSupported: false, profileStatus: 'SUCCESS' })).toEqual(unsupported);
    expect(sampleStatus({ sampleDataSupported: false, sampleStatus: 'SUCCESS' })).toEqual(unsupported);
    expect(sampleStatus({ sampleDataSupported: true, sampleAgentSupported: false, sampleStatus: 'NEVER' }))
      .toEqual({ label: '随扫描采集', color: 'default' });
  });
});
