import type { ReactNode } from 'react';

export type FileResourceId = string | number;

export type FileResourceKind = 'FILE' | 'DIRECTORY';

export type FileResourceFormat = 'csv' | 'excel' | 'json' | 'text' | 'duckdb' | 'sqlite' | 'datapack';

export interface DuckDbColumn {
  name: string;
  type: string;
  nullable: boolean;
}

export interface DuckDbTable {
  name: string;
  type: string;
  columns: DuckDbColumn[];
}

export interface DuckDbSchema {
  name: string;
  tables: DuckDbTable[];
}

export interface DuckDbCatalog {
  databaseName: string;
  schemas: DuckDbSchema[];
}

export interface DuckDbPreviewRequest {
  readMode: 'table' | 'sql';
  schemaName: string;
  tableName?: string;
  query?: string;
  limit?: number;
}

export interface DuckDbPreviewResult {
  columns: Array<{
    name: string;
    key: string;
    type: string;
    nullable: boolean;
  }>;
  data: Array<Record<string, unknown>>;
  total: number;
}

// SQLite resources use the same catalog and preview response shape as DuckDB files.
export type DatabaseFileCatalog = DuckDbCatalog;
export type DatabaseFilePreviewRequest = DuckDbPreviewRequest;
export type DatabaseFilePreviewResult = DuckDbPreviewResult;

export type FileResourceStatus = 'READY' | 'UPLOADING' | 'FAILED' | 'DELETED' | string;

export interface FileResourceEntry {
  id?: FileResourceId;
  name?: string;
  path?: string;
  logicalPath?: string;
  objectKey?: string;
  resourceType?: FileResourceKind | string;
  kind?: FileResourceKind | string;
  type?: FileResourceKind | string;
  isDirectory?: boolean;
  directory?: boolean;
  size?: number | string;
  contentType?: string;
  mimeType?: string;
  etag?: string;
  status?: FileResourceStatus;
  modifiedTime?: string | number;
  createTime?: string | number;
  updateTime?: string | number;
  [key: string]: unknown;
}

export interface FileResourcePagination {
  pageNo: number;
  pageSize: number;
  total: number;
}

export interface FileResourcePage {
  /** The original directory API returns the complete list rather than a page. */
  unpaged?: true;
  bizData: FileResourceEntry[];
  pagination: FileResourcePagination;
}

export interface FileResourceListParams {
  path?: string;
  keyword?: string;
  pageNo?: number;
  pageSize?: number;
}

export interface FileResourceUploadItem {
  file: File;
  /** The path relative to the selected folder. Directory uploads use webkitRelativePath. */
  relativePath?: string;
}

export interface FileResourceUploadResponse {
  resources?: FileResourceEntry[];
  uploaded?: number;
  total?: number;
  uploadRecordId?: FileResourceId;
  [key: string]: unknown;
}

export interface FileResourceMultipartUploadSession {
  uploadRecordId: string;
  partSizeBytes: number;
  totalParts: number;
}

export interface FileResourceMultipartPartUrl {
  partNumber: number;
  url: string;
}

export interface FileResourceUploadProgress {
  loaded: number;
  total: number;
  percent: number;
}

export type FileResourceUploadRecordStatus = 'PENDING' | 'UPLOADING' | 'SUCCESS' | 'PARTIAL' | 'FAILED' | string;

export interface FileResourceUploadRecord {
  id?: FileResourceId;
  fileName?: string;
  path?: string;
  targetPath?: string;
  logicalPath?: string;
  fileCount?: number;
  totalFiles?: number;
  totalSize?: number | string;
  status?: FileResourceUploadRecordStatus;
  errorMessage?: string;
  startedAt?: string | number;
  finishedAt?: string | number;
  durationMs?: number | string;
  createTime?: string | number;
  /** Legacy aliases retained in responses created before the timing migration. */
  startTime?: string | number;
  finishTime?: string | number;
  [key: string]: unknown;
}

export interface FileResourceUploadRecordPage {
  bizData: FileResourceUploadRecord[];
  pagination: FileResourcePagination;
}

export type FileResourceSelectionContext = Record<string, unknown>;

export interface FileResourcePickerProps {
  open: boolean;
  onCancel: () => void;
  onSelect: (resource: FileResourceEntry) => void;
  value?: FileResourceEntry | null;
  allowedFormats?: FileResourceFormat[];
  selectionMode?: 'file' | 'file-or-directory';
  initialPath?: string;
  title?: ReactNode;
}

export interface FileResourceManagerQuery {
  returnTo?: string;
  selection?: string;
  selectionMode?: 'single';
}
