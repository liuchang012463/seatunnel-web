interface ExplorationStatus {
  label: string;
  color: 'success' | 'error' | 'processing' | 'warning' | 'default';
  detail?: string;
}

const ERROR = { label: '异常', color: 'error' } as const;

// 列名说明状态所属的任务，标签使用短词，具体原因保留在提示中。
const STATUS = {
  READY: { label: '已就绪', color: 'success' },
  COMPLETED: { label: '已完成', color: 'success' },
  IN_PROGRESS: { label: '进行中', color: 'processing' },
  NOT_STARTED: { label: '未开始', color: 'default' },
  ERROR,
  UNKNOWN: { label: '未知', color: 'warning' },
  SCANNING: { label: '扫描中', color: 'processing' },
  SCAN_ERROR: { ...ERROR, detail: '元数据扫描失败' },
  FIRST_SCAN_PENDING: { label: '待扫描', color: 'processing' },
  NOT_SCANNED: { label: '未扫描', color: 'default' },
  SYNCING: { label: '同步中', color: 'processing' },
  SYNC_ERROR: { ...ERROR, detail: '元数据同步失败' },
  DELETING: { label: '删除中', color: 'warning' },
  NOT_INTEGRATED: { label: '未接入', color: 'default' },
  UNINITIALIZED: { label: '未初始化', color: 'default' },
  UNSUPPORTED: { label: '不支持', color: 'default' },
  SAMPLE_WITH_SCAN: { label: '随扫描', color: 'default', detail: '样例随元数据扫描采集' },
} satisfies Record<string, ExplorationStatus>;

export function explorationMetadataStatus(record: { metadataSyncStatus?: string; scanStatus?: string }): ExplorationStatus {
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
        case 'SUCCESS': return STATUS.READY;
        case 'QUEUED':
        case 'RUNNING': return STATUS.SCANNING;
        case 'FAILED': return STATUS.SCAN_ERROR;
        case 'UNKNOWN': return STATUS.UNKNOWN;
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
    case 'SUCCESS': return STATUS.COMPLETED;
    case 'QUEUED':
    case 'RUNNING': return STATUS.IN_PROGRESS;
    case 'FAILED': return STATUS.ERROR;
    case 'UNKNOWN': return STATUS.UNKNOWN;
    default: return STATUS.NOT_STARTED;
  }
}

export function sampleStatus(record: {
  sampleDataSupported?: boolean;
  sampleAgentSupported?: boolean;
  sampleStatus?: string;
}): ExplorationStatus {
  if (!record.sampleDataSupported) return STATUS.UNSUPPORTED;
  // 支持样例但没有独立采集任务的连接器，由元数据扫描负责采集。
  if (!record.sampleAgentSupported) return STATUS.SAMPLE_WITH_SCAN;
  switch (record.sampleStatus) {
    case 'SUCCESS': return STATUS.READY;
    case 'QUEUED':
    case 'RUNNING': return STATUS.IN_PROGRESS;
    case 'FAILED': return STATUS.ERROR;
    case 'UNKNOWN': return STATUS.UNKNOWN;
    default: return STATUS.NOT_STARTED;
  }
}
