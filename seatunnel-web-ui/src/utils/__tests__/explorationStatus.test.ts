import { explorationMetadataStatus, profilerStatus, sampleStatus } from '../explorationStatus';

describe('exploration task status', () => {
  it.each([
    ['READY', 'SUCCESS', '已就绪', 'success'],
    ['READY', 'QUEUED', '扫描中', 'processing'],
    ['READY', 'RUNNING', '扫描中', 'processing'],
    ['READY', 'FAILED', '异常', 'error'],
    ['READY', 'UNKNOWN', '未知', 'warning'],
    ['READY', 'NEVER', '待扫描', 'processing'],
    ['READY', undefined, '待扫描', 'processing'],
    ['READY', 'OTHER', '未扫描', 'default'],
    ['PENDING', undefined, '同步中', 'processing'],
    ['SYNCING', 'SUCCESS', '同步中', 'processing'],
    ['WAITING', undefined, '同步中', 'processing'],
    ['ERROR', 'SUCCESS', '异常', 'error'],
    ['DELETING', 'RUNNING', '删除中', 'warning'],
    ['UNSUPPORTED', undefined, '未接入', 'default'],
    [undefined, undefined, '未初始化', 'default'],
  ])('maps metadata %s and scan %s to %s', (metadataSyncStatus, scanStatus, label, color) => {
    expect(explorationMetadataStatus({ metadataSyncStatus, scanStatus })).toMatchObject({ label, color });
  });

  it.each([
    ['SUCCESS', '已完成', '已就绪', 'success'],
    ['QUEUED', '进行中', '进行中', 'processing'],
    ['RUNNING', '进行中', '进行中', 'processing'],
    ['FAILED', '异常', '异常', 'error'],
    ['UNKNOWN', '未知', '未知', 'warning'],
    ['NEVER', '未开始', '未开始', 'default'],
  ])('maps agent state %s independently for profiling and sampling', (status, profileLabel, sampleLabel, color) => {
    expect(profilerStatus({ profilerSupported: true, profileStatus: status })).toEqual({ label: profileLabel, color });
    expect(sampleStatus({ sampleDataSupported: true, sampleAgentSupported: true, sampleStatus: status }))
      .toEqual({ label: sampleLabel, color });
  });

  it('keeps sync and scan failure explanations distinct under the same label', () => {
    expect(explorationMetadataStatus({ metadataSyncStatus: 'ERROR' }).detail).toBe('元数据同步失败');
    expect(explorationMetadataStatus({ metadataSyncStatus: 'READY', scanStatus: 'FAILED' }).detail).toBe('元数据扫描失败');
  });

  it('distinguishes an unsupported capability from sampling within the scan', () => {
    const unsupported = { label: '不支持', color: 'default' };
    expect(profilerStatus({ profilerSupported: false, profileStatus: 'SUCCESS' })).toEqual(unsupported);
    expect(sampleStatus({ sampleDataSupported: false, sampleStatus: 'SUCCESS' })).toEqual(unsupported);
    expect(sampleStatus({ sampleDataSupported: true, sampleAgentSupported: false, sampleStatus: 'NEVER' }))
      .toEqual({ label: '随扫描', color: 'default', detail: '样例随元数据扫描采集' });
  });
});
