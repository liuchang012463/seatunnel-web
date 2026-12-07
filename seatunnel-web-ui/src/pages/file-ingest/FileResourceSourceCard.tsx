import HelpHint from '@/components/HelpHint';
import {
  CheckCircleFilled,
  FileOutlined,
  FolderOpenOutlined,
} from '@ant-design/icons';
import { Button, Tag } from 'antd';
import { useEffect, useState } from 'react';
import { fileResourceApi } from './api';
import FileResourcePicker from './FileResourcePicker';
import type { FileFormat, FileResource, FileResourcePickerProps } from './types';

interface FileResourceSourceCardProps {
  sourceConfig: Record<string, any>;
  onChange: (patch: Record<string, any>) => void;
  selectionMode?: FileResourcePickerProps['selectionMode'];
  allowedFormats?: FileFormat[];
  title?: string;
  description?: string;
  binary?: boolean;
  resourceAction?: { label: string; onClick: () => void };
  resourceCaption?: string;
}

const FileResourceSourceCard: React.FC<FileResourceSourceCardProps> = ({
  sourceConfig,
  onChange,
  selectionMode = 'file',
  allowedFormats,
  title = '平台文件库',
  description = '从平台文件库读取对象，执行节点直接访问对象存储。',
  binary = false,
  resourceAction,
  resourceCaption,
}) => {
  const [pickerOpen, setPickerOpen] = useState(false);
  const isResourceSource = String(sourceConfig?.sourceMode || '').toUpperCase() === 'FILE_RESOURCE';
  const isDuckDbSource = String(sourceConfig?.fileFormatType || '').toLowerCase() === 'duckdb';
  const isSqliteSource = String(sourceConfig?.fileFormatType || '').toLowerCase() === 'sqlite';
  const databaseTypeLabel = isSqliteSource ? 'SQLite' : 'DuckDB';
  const resource = (sourceConfig?.fileResource || sourceConfig?.resource) as FileResource | undefined;
  const sourceBehavior = resource && resource.kind !== 'DIRECTORY'
    ? binary
      ? '将二进制对象同步到目标端，不解析文件内容。'
      : isDuckDbSource || isSqliteSource
        ? `SeaTunnel Engine 将以只读方式挂载该 ${databaseTypeLabel} 对象，并查询指定表。`
        : '任务会从所选文件读取结构化数据，并按解析配置写入目标表。'
    : undefined;

  useEffect(() => {
    const resourceId = sourceConfig?.fileResourceId;
    if (!isResourceSource || !resourceId || resource?.id) return;

    let active = true;
    fileResourceApi
      .get(resourceId)
      .then((response) => {
        if (!active || response?.code !== 0 || !response?.data) return;
        const nextResource = response.data;
        onChange({
          fileResource: nextResource,
          objectKey: nextResource.objectKey || nextResource.path,
          path: nextResource.path || nextResource.logicalPath || nextResource.objectKey,
        });
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, [isResourceSource, onChange, resource?.id, sourceConfig?.fileResourceId]);

  const selectResource = (nextResource: FileResource) => {
    onChange({
      sourceMode: 'FILE_RESOURCE',
      fileResourceId: nextResource.id,
      fileResource: nextResource,
      objectKey: nextResource.objectKey || nextResource.path,
      path: nextResource.path || nextResource.objectKey,
      dbType: 'MINIO',
      connectorType: 'S3File',
      pluginName: 'S3File',
      readMode: binary ? 'resource' : 'file',
      syncType: 'FULL',
      ...(binary
        ? {
            fileFormatType: 'binary',
            binaryChunkSize: sourceConfig?.binaryChunkSize || 1048576,
            binaryCompleteFileMode: sourceConfig?.binaryCompleteFileMode ?? false,
          }
        : {}),
    });
    setPickerOpen(false);
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
            {resource?.kind === 'DIRECTORY' ? <FolderOpenOutlined /> : <FileOutlined />}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1">
              <div className="text-sm font-semibold text-slate-900">{title}</div>
              <HelpHint topic="文件资源">{[
                description,
                sourceBehavior,
                !isResourceSource && '如果要使用平台上传的文件，请在来源类型中选择文件资源；远端 FTP/SFTP/S3/MinIO 目录仍在画布来源节点中配置。',
              ].filter(Boolean).join('\n')}</HelpHint>
            </div>
          </div>
        </div>
        {binary || isDuckDbSource || isSqliteSource ? (
          <Tag color="blue">{binary ? '二进制对象' : `${databaseTypeLabel} 文件`}</Tag>
        ) : null}
      </div>

      {!isResourceSource ? (
        <div className="mt-3 text-sm text-slate-500">当前来源为远端数据源</div>
      ) : (
        <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-dashed border-slate-200 bg-slate-50 px-3 py-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <div className={resource ? 'text-emerald-500' : 'text-slate-400'}>
              {resource ? <CheckCircleFilled /> : <FileOutlined />}
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-medium text-slate-800">
                {resource?.name || resource?.path || '尚未选择平台文件库'}
              </div>
              {resourceCaption || resource ? (
                <div className="truncate text-sm text-slate-500">
                  {resourceCaption || resource?.path || resource?.objectKey}
                </div>
              ) : null}
            </div>
          </div>
          <Button type="primary" ghost onClick={resourceAction?.onClick || (() => setPickerOpen(true))}>
            {resourceAction?.label || (resource ? '更换资源' : '选择资源')}
          </Button>
        </div>
      )}

      <FileResourcePicker
        open={pickerOpen}
        value={resource}
        allowedFormats={allowedFormats}
        selectionMode={selectionMode}
        title={binary ? '选择二进制文件资源' : isDuckDbSource || isSqliteSource ? `选择 ${databaseTypeLabel} 文件` : '选择结构化文件资源'}
        onCancel={() => setPickerOpen(false)}
        onSelect={selectResource}
      />
    </section>
  );
};

export default FileResourceSourceCard;
