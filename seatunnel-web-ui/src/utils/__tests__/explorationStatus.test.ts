import { explorationMetadataStatus, profilerStatus, sampleStatus, taskMetadataStatus } from '../explorationStatus';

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
    ['READY', 'SUCCESS', { label: '已就绪', color: 'success' }],
    ['READY', 'QUEUED', { label: '运行中', color: 'processing' }],
    ['READY', 'RUNNING', { label: '运行中', color: 'processing' }],
    ['SYNCING', 'SUCCESS', { label: '运行中', color: 'processing' }],
    ['READY', 'FAILED', { label: '失败', color: 'error', detail: '元数据扫描失败' }],
    ['ERROR', 'SUCCESS', { label: '失败', color: 'error', detail: '元数据同步失败' }],
    ['READY', 'UNKNOWN', { label: '未知', color: 'warning', detail: '暂未确认元数据扫描状态' }],
    ['READY', 'NEVER', { label: '待扫描', color: 'processing', detail: '尚未完成首次元数据扫描' }],
    ['READY', undefined, { label: '待扫描', color: 'processing', detail: '尚未完成首次元数据扫描' }],
    ['READY', 'OTHER', { label: '未扫描', color: 'neutral', detail: '未找到已完成的元数据扫描记录' }],
    ['DELETING', 'RUNNING', undefined],
    ['UNSUPPORTED', undefined, undefined],
    [undefined, undefined, undefined],
  ])('projects metadata %s and scan %s into the task list', (metadataSyncStatus, scanStatus, expected) => {
    expect(taskMetadataStatus({ metadataSyncStatus, scanStatus })).toEqual(expected);
  });

  it.each([
    ['SUCCESS', '已完成', '已就绪', 'success'],
    ['QUEUED', '运行中', '运行中', 'processing'],
    ['RUNNING', '运行中', '运行中', 'processing'],
    ['FAILED', '失败', '失败', 'error'],
  ])('maps agent state %s independently for profiling and sampling', (status, profileLabel, sampleLabel, color) => {
    expect(profilerStatus({ profilerSupported: true, profileStatus: status })).toEqual({ label: profileLabel, color });
    expect(sampleStatus({ sampleDataSupported: true, sampleAgentSupported: true, sampleStatus: status }))
      .toEqual({ label: sampleLabel, color });
  });

  it.each(['UNKNOWN', 'NEVER', undefined])('leaves unconfirmed agent state %s blank', (status) => {
    expect(profilerStatus({ profilerSupported: true, profileStatus: status })).toBeUndefined();
    expect(sampleStatus({ sampleDataSupported: true, sampleAgentSupported: true, sampleStatus: status })).toBeUndefined();
  });

  it('does not report statuses for tasks that are not supported', () => {
    expect(profilerStatus({ profilerSupported: false, profileStatus: 'SUCCESS' })).toBeUndefined();
    expect(sampleStatus({ sampleDataSupported: false, sampleStatus: 'SUCCESS' })).toBeUndefined();
    expect(sampleStatus({ sampleDataSupported: true, sampleAgentSupported: false, sampleStatus: 'NEVER' }))
      .toBeUndefined();
  });
});
