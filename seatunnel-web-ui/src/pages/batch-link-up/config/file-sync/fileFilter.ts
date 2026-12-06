export type FileFilterMode = 'ALL' | 'RULES' | 'REGEX';

export interface FileRules {
  prefix?: string;
  contains?: string;
  wildcard?: string;
  extensions?: string[];
  excludeExtensions?: string[];
  excludeContains?: string;
  excludeDirectories?: string[];
}

export interface FileFilterConfig {
  fileFilterMode?: FileFilterMode;
  fileFilterRules?: FileRules;
  fileFilterPattern?: string;
  filenameExtension?: string;
  fileFilterModifiedStart?: string;
  fileFilterModifiedEnd?: string;
  recursiveFileScan?: boolean;
  dataSourceId?: string;
  sourceMode?: string;
  path?: string;
}

/** The old UI advertised comma-separated extensions, but the engine matched a literal suffix. */
export function normalizeLegacyFileFilter<T extends FileFilterConfig>(config: T): T {
  const extension = config.filenameExtension || '';
  if (config.fileFilterMode || !extension.includes(',')) return config;
  const keepRegex = Boolean(config.fileFilterPattern?.trim() && config.fileFilterPattern !== '.*');
  return {
    ...config,
    fileFilterMode: keepRegex ? 'REGEX' : 'RULES',
    fileFilterRules: { extensions: extension.split(',').map((item) => item.trim()).filter(Boolean) },
    fileFilterPattern: keepRegex ? config.fileFilterPattern : undefined,
    filenameExtension: undefined,
  };
}

export function getFileFilterMode(config: FileFilterConfig): FileFilterMode {
  if (config.fileFilterMode) return config.fileFilterMode;
  if (config.filenameExtension || (config.fileFilterPattern?.trim() && config.fileFilterPattern !== '.*')) return 'REGEX';
  return config.fileFilterModifiedStart || config.fileFilterModifiedEnd || config.recursiveFileScan === false
    ? 'RULES'
    : 'ALL';
}

export function getFileFilterCheck(config: FileFilterConfig, samples?: string[]) {
  const {
    fileFilterMode, fileFilterRules, fileFilterPattern, filenameExtension, fileFilterModifiedStart,
    fileFilterModifiedEnd, recursiveFileScan, dataSourceId, path, sourceMode,
  } = normalizeLegacyFileFilter(config);
  const remote = sourceMode !== 'WEB_UPLOAD' && sourceMode !== 'FILE_RESOURCE';
  return {
    datasourceId: remote ? dataSourceId : undefined,
    path: remote ? path : undefined,
    config: {
      fileFilterMode, fileFilterRules, fileFilterPattern, filenameExtension,
      fileFilterModifiedStart, fileFilterModifiedEnd, recursiveFileScan,
    },
    samples,
  };
}
