interface ExplorationStatus {
  label: string;
  color: 'success' | 'error' | 'processing' | 'warning' | 'default';
  detail?: string;
}

const ERROR = { label: '异常', color: 'error' } as const;

// 列名说明状态所属的任务，标签使用短词，具体原因保留在提示中。
const STATUS = {
  READY: { label: '已就绪', color: 'success' },
  UNKNOWN: { label: '未知', color: 'warning' },
  SCANNING: { label: '扫描中', color: 'processing' },
  SCAN_ERROR: { ...ERROR, detail: '元数据扫描失败' },
  FIRST_SCAN_PENDING: { label: '待扫描', color: 'processing' },
  NOT_SCANNED: { label: '未扫描', color: 'default' },
  SYNCING: { label: '同步中', color: 'processing' },
  SYNC_ERROR: { ...ERROR, detail: '元数据同步失败' },
  DELETING: { label: '删除中', color: 'warning' },
  DELETE_PAUSED: { label: '删除待重试', color: 'warning', detail: 'OpenMetadata 未启用，可重新删除本地数据源' },
  NOT_INTEGRATED: { label: '未接入', color: 'default' },
  UNINITIALIZED: { label: '未初始化', color: 'default' },
} satisfies Record<string, ExplorationStatus>;

type MetadataStatusInput = { metadataSyncStatus?: string; scanStatus?: string };

function metadataStatusKey(record: MetadataStatusInput): keyof typeof STATUS {
  // 同步就绪后，才用扫描结果判断元数据是否可用。
  switch (record.metadataSyncStatus?.toUpperCase()) {
    case 'ERROR': return 'SYNC_ERROR';
    case 'UNSUPPORTED': return 'NOT_INTEGRATED';
    case 'DELETING': return 'DELETING';
    case 'DELETE_PAUSED': return 'DELETE_PAUSED';
    case 'PENDING':
    case 'SYNCING':
    case 'WAITING': return 'SYNCING';
    case 'READY':
      switch (record.scanStatus?.toUpperCase()) {
        case 'SUCCESS': return 'READY';
        case 'QUEUED':
        case 'RUNNING': return 'SCANNING';
        case 'FAILED': return 'SCAN_ERROR';
        case 'UNKNOWN': return 'UNKNOWN';
        case undefined:
        case '':
        case 'NEVER': return 'FIRST_SCAN_PENDING';
        default: return 'NOT_SCANNED';
      }
    default: return 'UNINITIALIZED';
  }
}

export function explorationMetadataStatus(record: MetadataStatusInput): ExplorationStatus {
  return STATUS[metadataStatusKey(record)];
}

// 列表区分元数据尚未扫描与状态未知；画像和采样单独按各自的执行记录展示。
const TASK_STATUS = {
  READY: STATUS.READY,
  COMPLETED: { label: '已完成', color: 'success' },
  RUNNING: { label: '运行中', color: 'processing' },
  FAILED: { label: '失败', color: 'error' },
} as const;

export function taskMetadataStatus(record: MetadataStatusInput) {
  const status = metadataStatusKey(record);
  switch (status) {
    case 'READY': return TASK_STATUS.READY;
    case 'SCANNING':
    case 'SYNCING': return TASK_STATUS.RUNNING;
    case 'FIRST_SCAN_PENDING': return { label: '待扫描', color: 'processing', detail: '尚未完成首次元数据扫描' } as const;
    case 'NOT_SCANNED': return { label: '未扫描', color: 'neutral', detail: '未找到已完成的元数据扫描记录' } as const;
    case 'UNKNOWN': return { label: '未知', color: 'warning', detail: '暂未确认元数据扫描状态' } as const;
    case 'SCAN_ERROR':
    case 'SYNC_ERROR': return { ...TASK_STATUS.FAILED, detail: STATUS[status].detail };
    default: return undefined;
  }
}

function taskRunStatus(status: string | undefined, success: typeof TASK_STATUS.READY | typeof TASK_STATUS.COMPLETED) {
  switch (status) {
    case 'SUCCESS': return success;
    case 'QUEUED':
    case 'RUNNING': return TASK_STATUS.RUNNING;
    case 'FAILED': return TASK_STATUS.FAILED;
    default: return undefined;
  }
}

export function profilerStatus(record: { profilerSupported?: boolean; profileStatus?: string }) {
  return record.profilerSupported ? taskRunStatus(record.profileStatus, TASK_STATUS.COMPLETED) : undefined;
}

export function sampleStatus(record: {
  sampleDataSupported?: boolean;
  sampleAgentSupported?: boolean;
  sampleStatus?: string;
}) {
  // 列表只能从采集任务本身确认结果，不能从元数据运行状态推断。
  return record.sampleDataSupported && record.sampleAgentSupported
    ? taskRunStatus(record.sampleStatus, TASK_STATUS.READY)
    : undefined;
}
