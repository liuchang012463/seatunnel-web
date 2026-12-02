// 探查状态文案和语义色统一在这里定义，不由数据源类型或表格列单独决定。
const STATUS = {
  METADATA_READY: { label: '元数据已就绪', color: 'success' },
  SCANNING: { label: '扫描中', color: 'processing' },
  SCAN_ERROR: { label: '扫描异常', color: 'error' },
  SCAN_UNKNOWN: { label: '扫描状态未知', color: 'warning' },
  FIRST_SCAN_PENDING: { label: '等待首次扫描', color: 'processing' },
  NOT_SCANNED: { label: '未扫描', color: 'default' },
  SYNCING: { label: '同步中', color: 'processing' },
  SYNC_ERROR: { label: '同步异常', color: 'error' },
  DELETING: { label: '删除中', color: 'warning' },
  NOT_INTEGRATED: { label: '未接入', color: 'default' },
  UNINITIALIZED: { label: '未初始化', color: 'default' },
  UNSUPPORTED: { label: '不支持', color: 'default' },
  PROFILE_COMPLETE: { label: '统计已完成', color: 'success' },
  PROFILING: { label: '统计中', color: 'processing' },
  PROFILE_ERROR: { label: '统计异常', color: 'error' },
  PROFILE_UNKNOWN: { label: '统计状态未知', color: 'warning' },
  NOT_PROFILED: { label: '未统计', color: 'default' },
  SAMPLE_READY: { label: '样例已就绪', color: 'success' },
  SAMPLING: { label: '采集中', color: 'processing' },
  SAMPLE_ERROR: { label: '采集异常', color: 'error' },
  SAMPLE_UNKNOWN: { label: '采集状态未知', color: 'warning' },
  SAMPLE_WITH_SCAN: { label: '随扫描采集', color: 'default' },
  NOT_SAMPLED: { label: '未采集', color: 'default' },
} as const;

export function explorationMetadataStatus(record: { metadataSyncStatus?: string; scanStatus?: string }) {
  // 同步就绪后，才用扫描结果判断元数据是否可用。
  switch (record.metadataSyncStatus?.toUpperCase()) {
    case 'ERROR': return STATUS.SYNC_ERROR;
    case 'UNSUPPORTED': return STATUS.NOT_INTEGRATED;
    case 'DELETING': return STATUS.DELETING;
    case 'PENDING':
    case 'SYNCING':
    case 'WAITING': return STATUS.SYNCING;
    case 'READY':
      switch (record.scanStatus?.toUpperCase()) {
        case 'SUCCESS': return STATUS.METADATA_READY;
        case 'QUEUED':
        case 'RUNNING': return STATUS.SCANNING;
        case 'FAILED': return STATUS.SCAN_ERROR;
        case 'UNKNOWN': return STATUS.SCAN_UNKNOWN;
        case undefined:
        case '':
        case 'NEVER': return STATUS.FIRST_SCAN_PENDING;
        default: return STATUS.NOT_SCANNED;
      }
    default: return STATUS.UNINITIALIZED;
  }
}

export function profilerStatus(record: { profilerSupported?: boolean; profileStatus?: string }) {
  if (!record.profilerSupported) return STATUS.UNSUPPORTED;
  switch (record.profileStatus) {
    case 'SUCCESS': return STATUS.PROFILE_COMPLETE;
    case 'QUEUED':
    case 'RUNNING': return STATUS.PROFILING;
    case 'FAILED': return STATUS.PROFILE_ERROR;
    case 'UNKNOWN': return STATUS.PROFILE_UNKNOWN;
    default: return STATUS.NOT_PROFILED;
  }
}

export function sampleStatus(record: {
  sampleDataSupported?: boolean;
  sampleAgentSupported?: boolean;
  sampleStatus?: string;
}) {
  if (!record.sampleDataSupported) return STATUS.UNSUPPORTED;
  // 支持样例但没有独立采集任务的连接器，由元数据扫描负责采集。
  if (!record.sampleAgentSupported) return STATUS.SAMPLE_WITH_SCAN;
  switch (record.sampleStatus) {
    case 'SUCCESS': return STATUS.SAMPLE_READY;
    case 'QUEUED':
    case 'RUNNING': return STATUS.SAMPLING;
    case 'FAILED': return STATUS.SAMPLE_ERROR;
    case 'UNKNOWN': return STATUS.SAMPLE_UNKNOWN;
    default: return STATUS.NOT_SAMPLED;
  }
}
