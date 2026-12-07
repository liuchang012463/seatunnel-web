import StandardPagination from '@/components/StandardPagination';
import { LIST_PAGINATION } from '@/config/pagination';
import {
  ClockCircleOutlined,
  DownloadOutlined,
  FolderAddOutlined,
  FolderOpenOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import { PageContainer } from '@ant-design/pro-components';
import HelpHint from '@/components/HelpHint';
import type { GetRef, UploadProps } from 'antd';
import {
  Alert,
  Button,
  Card,
  Empty,
  Form,
  Input,
  Modal,
  Space,
  Progress,
  Table,
  Tag,
  Tabs,
  Typography,
  Upload,
  message,
} from 'antd';
import type { TableColumnsType } from 'antd';
import { history, useLocation } from '@umijs/max';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import FileResourceBrowser from './components/FileResourceBrowser';
import FileResourcePreviewModal from './components/FileResourcePreviewModal';
import ResourceBreadcrumb from './components/ResourceBreadcrumb';
import UploadFailureDetails from './components/UploadFailureDetails';
import {
  appendResourceSelection,
  buildResourceManagerUrl,
  formatBytes,
  formatResourceTime,
  getUploadRelativePath,
  isDirectoryResource,
  joinResourcePath,
  normalizeResourcePath,
  resourceId,
  resourceName,
  resourcePath,
} from './utils';
import {
  createFileResourceDirectory,
  deleteFileResource,
  downloadFileResource,
  fetchFileResourceUploadRecords,
  FileResourceUploadError,
  isFileResourceUploadCancelled,
  uploadFileResources,
} from './service';
import type {
  FileResourceEntry,
  FileResourceUploadProgress,
  FileResourceUploadRecord,
  FileResourceUploadRecordPage,
} from './types';
import './index.less';

const { Text } = Typography;

const uploadRecordStatusLabel: Record<string, string> = {
  PENDING: '等待上传',
  UPLOADING: '上传中',
  SUCCESS: '已完成',
  PARTIAL: '部分完成',
  FAILED: '失败',
  CANCELLED: '已取消',
};

const uploadRecordStatusColor: Record<string, string> = {
  PENDING: 'default',
  UPLOADING: 'processing',
  SUCCESS: 'success',
  PARTIAL: 'warning',
  FAILED: 'error',
};

const defaultUploadRecordsPageSize: number = LIST_PAGINATION.single.pageSize;

const emptyUploadRecords: FileResourceUploadRecordPage = {
  bizData: [],
  pagination: { pageNo: 1, pageSize: defaultUploadRecordsPageSize, total: 0 },
};

function downloadBlob(result: unknown): Blob | undefined {
  if (result instanceof Blob) return result;
  if (!result || typeof result !== 'object') return undefined;
  const data = (result as { data?: unknown }).data;
  return data instanceof Blob ? data : undefined;
}

function formatUploadDuration(record: FileResourceUploadRecord): string {
  const persisted = record.durationMs === undefined || record.durationMs === null
    ? undefined
    : Number(record.durationMs);
  let durationMs = persisted !== undefined && Number.isFinite(persisted) && persisted >= 0
    ? persisted
    : undefined;

  if (durationMs === undefined) {
    const parseTimestamp = (value: string | number | undefined) => {
      if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
      if (typeof value !== 'string' || !value.trim()) return undefined;
      const timestamp = Date.parse(value);
      return Number.isFinite(timestamp) ? timestamp : undefined;
    };
    const startedAt = parseTimestamp(record.startedAt ?? record.createTime ?? record.startTime);
    const finishedAt = parseTimestamp(record.finishedAt ?? record.finishTime);
    if (startedAt !== undefined && finishedAt !== undefined) {
      durationMs = Math.max(0, finishedAt - startedAt);
    }
  }

  if (durationMs === undefined) return '-';
  if (durationMs < 1000) return `${Math.round(durationMs)} 毫秒`;
  const seconds = durationMs / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)} 秒`;
  return `${Math.floor(seconds / 60)} 分 ${String(Math.floor(seconds % 60)).padStart(2, '0')} 秒`;
}

const FileResourcesPage: React.FC = () => {
  const location = useLocation();
  const query = useMemo(() => new URLSearchParams(location.search || ''), [location.search]);
  const returnTo = query.get('returnTo') || undefined;
  const selection = query.get('selection') || undefined;
  const selectionMode =
    (query.get('selectionMode') === 'single' || query.get('select') === '1') && Boolean(returnTo);
  const initialPath = normalizeResourcePath(query.get('path') || '/');

  const [messageApi, contextHolder] = message.useMessage();
  const [path, setPath] = useState(initialPath);
  const [refreshToken, setRefreshToken] = useState(0);
  const [directoryModalOpen, setDirectoryModalOpen] = useState(false);
  const [directoryLoading, setDirectoryLoading] = useState(false);
  const [recordsLoading, setRecordsLoading] = useState(false);
  const [records, setRecords] = useState<FileResourceUploadRecordPage>(emptyUploadRecords);
  const historyTableRef = useRef<GetRef<typeof Table>>(null);
  const [activeView, setActiveView] = useState<'browse' | 'history'>('browse');
  const activeViewRef = useRef(activeView);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewResource, setPreviewResource] = useState<FileResourceEntry | null>(null);
  const [uploadingCount, setUploadingCount] = useState(0);
  const [uploadProgress, setUploadProgress] = useState<Record<string, {
    name: string;
    loaded: number;
    total: number;
    percent: number;
    status: 'active' | 'success' | 'exception';
    failure?: FileResourceUploadError;
  }>>({});
  const [directoryForm] = Form.useForm<{ name: string }>();

  useEffect(() => {
    setPath(initialPath);
  }, [initialPath]);

  const reload = () => setRefreshToken((value) => value + 1);

  const loadUploadRecords = useCallback(async (pageNo = 1, pageSize = defaultUploadRecordsPageSize) => {
    setRecordsLoading(true);
    try {
      setRecords(await fetchFileResourceUploadRecords({ pageNo, pageSize }));
    } catch (error) {
      setRecords(emptyUploadRecords);
      messageApi.error(error instanceof Error ? error.message : '上传记录加载失败');
    } finally {
      setRecordsLoading(false);
    }
  }, [messageApi]);

  const uploadProps = useMemo<UploadProps>(
    () => ({
      name: 'file',
      multiple: true,
      action: '',
      showUploadList: false,
      beforeUpload: (file) => {
        return getUploadRelativePath(file) ? true : Upload.LIST_IGNORE;
      },
      customRequest: async (options) => {
        const file = options.file as File;
        if (!file || typeof file.name !== 'string') {
          options.onError?.(new Error('无法读取待上传文件'));
          return;
        }

        setUploadingCount((count) => count + 1);
        const uploadKey = String((options.file as any).uid || `${file.name}-${Date.now()}`);
        const updateProgress = (progress: FileResourceUploadProgress) => {
          setUploadProgress((current) => ({
            ...current,
            [uploadKey]: {
              name: file.name,
              loaded: progress.loaded,
              total: progress.total,
              percent: progress.percent,
              status: 'active',
            },
          }));
          options.onProgress?.({ percent: progress.percent }, file);
        };
        updateProgress({ loaded: 0, total: file.size, percent: 0 });
        try {
          const response = await uploadFileResources(path, [
            {
              file,
              relativePath: getUploadRelativePath(file),
            },
          ], updateProgress);
          updateProgress({ loaded: file.size, total: file.size, percent: 100 });
          setUploadProgress((current) => ({
            ...current,
            [uploadKey]: { ...current[uploadKey], status: 'success' },
          }));
          options.onSuccess?.((response || {}) as Record<string, unknown>, file);
          reload();
          if (activeViewRef.current === 'history') void loadUploadRecords();
          window.setTimeout(() => {
            setUploadProgress((current) => {
              const next = { ...current };
              delete next[uploadKey];
              return next;
            });
          }, 1800);
        } catch (error) {
          const reason = error instanceof FileResourceUploadError ? error : new FileResourceUploadError(error);
          setUploadProgress((current) => ({
            ...current,
            [uploadKey]: { ...current[uploadKey], status: 'exception', failure: reason },
          }));
          options.onError?.(reason);
          if (activeViewRef.current === 'history') void loadUploadRecords();
        } finally {
          setUploadingCount((count) => Math.max(0, count - 1));
        }
      },
    }),
    [loadUploadRecords, path],
  );

  const handleCreateDirectory = async (values: { name: string }) => {
    const name = values.name.trim();
    if (!name) return;
    setDirectoryLoading(true);
    try {
      await createFileResourceDirectory(joinResourcePath(path, name), name);
      messageApi.success('目录已创建');
      setDirectoryModalOpen(false);
      directoryForm.resetFields();
      reload();
    } catch (error) {
      messageApi.error(error instanceof Error ? error.message : '新建目录失败');
    } finally {
      setDirectoryLoading(false);
    }
  };

  const handleDelete = async (resource: FileResourceEntry) => {
    try {
      await deleteFileResource(resource);
      messageApi.success(`${resourceName(resource)} 已删除`);
      reload();
    } catch (error) {
      messageApi.error(error instanceof Error ? error.message : '删除文件资源失败');
    }
  };

  const handleDownload = async (resource: FileResourceEntry) => {
    try {
      const result = await downloadFileResource(resource);
      const blob = downloadBlob(result);
      if (!blob) throw new Error('下载响应不是文件内容');
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = resourceName(resource);
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      messageApi.error(error instanceof Error ? error.message : '文件下载失败');
    }
  };

  const handlePreview = (resource: FileResourceEntry) => {
    setPreviewResource(resource);
    setPreviewOpen(true);
  };

  const handleSelectForReturn = (resource: FileResourceEntry) => {
    if (!returnTo || !returnTo.startsWith('/') || returnTo.startsWith('//')) {
      messageApi.error('返回地址无效，请从任务配置页重新打开资源选择器');
      return;
    }
    const selectedResource = {
      ...resource,
      path: resourcePath(resource, path),
    };
    history.push(appendResourceSelection(returnTo, selectedResource, selection));
  };

  const recordColumns: TableColumnsType<FileResourceUploadRecord> = [
    {
      title: '文件名',
      key: 'fileName',
      width: 180,
      ellipsis: true,
      render: (_, record) => {
        const fileName = record.fileName || record.logicalPath?.split('/').filter(Boolean).pop();
        const fallback = Number(record.totalFiles ?? record.fileCount ?? 0) > 1
          ? `${record.totalFiles ?? record.fileCount} 个文件`
          : '-';
        const label = fileName || fallback;
        return <Text ellipsis title={fileName || label}>{label}</Text>;
      },
    },
    {
      title: '目标目录',
      key: 'path',
      width: 180,
      ellipsis: true,
      render: (_, record) => {
        const target = record.targetPath || record.path || '/';
        return <Text ellipsis title={target}>{target}</Text>;
      },
    },
    {
      title: '大小',
      key: 'totalSize',
      width: 84,
      render: (_, record) => formatBytes(record.totalSize),
    },
    {
      title: '状态',
      key: 'status',
      width: 84,
      render: (_, record) => {
        // Existing records store cancellations under the failed status.
        const status = isFileResourceUploadCancelled(record.errorMessage)
          ? 'CANCELLED' : String(record.status || 'UNKNOWN').toUpperCase();
        return <Tag color={uploadRecordStatusColor[status]}>{uploadRecordStatusLabel[status] || status}</Tag>;
      },
    },
    {
      title: '开始时间',
      key: 'startedAt',
      width: 170,
      render: (_, record) => <span className="file-resource-browser__timestamp">
        {formatResourceTime(record.startedAt, record.createTime, record.startTime)}
      </span>,
    },
    {
      title: '结束时间',
      key: 'finishedAt',
      width: 170,
      render: (_, record) => <span className="file-resource-browser__timestamp">
        {formatResourceTime(record.finishedAt, record.finishTime)}
      </span>,
    },
    {
      title: '耗时',
      key: 'durationMs',
      width: 80,
      render: (_, record) => formatUploadDuration(record),
    },
    {
      title: '说明',
      key: 'errorMessage',
      width: 150,
      ellipsis: true,
      render: (_, record) => record.errorMessage
        ? <UploadFailureDetails failure={new FileResourceUploadError(record.errorMessage)} /> : '-',
    },
  ];

  return (
    <PageContainer className="file-resources-page st-list-page" title={false}>
      {contextHolder}
      {selectionMode ? (
        <Alert
          className="file-resources-page__selection-alert"
          type="info"
          showIcon
          message={<>正在为任务选择文件资源<HelpHint topic="任务文件选择">选择文件后会返回任务配置页，并保留当前配置。</HelpHint></>}
          action={<Button onClick={() => returnTo && history.push(returnTo)}>返回任务</Button>}
        />
      ) : (
        <Alert
          className="file-resources-page__selection-alert"
          type="info"
          showIcon
          message="平台自用文件存储，用于离线导入、附件托管与同步素材。原文件入湖请使用文件同步。"
        />
      )}

      <Card className="file-resources-page__workspace" variant="borderless">
        {Object.entries(uploadProgress).length > 0 ? (
          <div className="file-resources-page__upload-progress" aria-live="polite">
            {Object.entries(uploadProgress).map(([key, progress]) => (
              <div className="file-resources-page__upload-progress-item" key={key}>
                <div className="file-resources-page__upload-progress-heading">
                  <Text ellipsis title={progress.name}>{progress.name}</Text>
                  <Text type="secondary">
                    {formatBytes(progress.loaded)} / {formatBytes(progress.total)}
                  </Text>
                </div>
                <Progress
                  percent={progress.percent}
                  status={progress.status}
                  size="small"
                />
                {progress.failure && <UploadFailureDetails failure={progress.failure} onDismiss={() =>
                  setUploadProgress(({ [key]: discarded, ...remaining }) => remaining)} />}
              </div>
            ))}
          </div>
        ) : null}

        <Tabs
          className="file-resources-page__tabs"
          activeKey={activeView}
          onChange={(key) => {
            const nextView = key as 'browse' | 'history';
            activeViewRef.current = nextView;
            setActiveView(nextView);
            if (nextView === 'history') void loadUploadRecords();
          }}
          items={[
            {
              key: 'browse',
              label: '文件浏览',
              children: (
                <div className="file-resources-page__view">
                  <FileResourceBrowser
                    standardList
                    path={path}
                    onPathChange={setPath}
                    refreshToken={refreshToken}
                    selectable={selectionMode}
                    onSelect={selectionMode ? handleSelectForReturn : undefined}
                    onPreview={handlePreview}
                    onDownload={handleDownload}
                    onDelete={handleDelete}
                    location={(
                      <div className="file-resources-page__location">
                        <FolderOpenOutlined />
                        <ResourceBreadcrumb path={path} onNavigate={setPath} rootLabel="当前目录" />
                      </div>
                    )}
                    actions={(
                      <Space wrap>
                        <Upload {...uploadProps}>
                          <Button icon={<UploadOutlined />} loading={uploadingCount > 0}>
                            上传文件
                          </Button>
                        </Upload>
                        <Upload {...uploadProps} directory>
                          <Button icon={<FolderOpenOutlined />} loading={uploadingCount > 0}>
                            上传文件夹
                          </Button>
                        </Upload>
                        <Button icon={<FolderAddOutlined />} onClick={() => setDirectoryModalOpen(true)}>
                          新建目录
                        </Button>
                      </Space>
                    )}
                  />
                </div>
              ),
            },
            {
              key: 'history',
              label: '上传记录',
              children: (
                <div className="file-resources-page__history">
                  <div className="file-resources-page__history-toolbar">
                    <Text type="secondary">按上传时间倒序显示当前账号的文件记录</Text>
                    <Button onClick={() => void loadUploadRecords(
                      records.pagination.pageNo,
                      records.pagination.pageSize,
                    )}>
                      刷新
                    </Button>
                  </div>
                  <div className="file-resources-page__history-table">
                    <Table<FileResourceUploadRecord>
                      className="st-list-table"
                      ref={historyTableRef}
                      rowKey={(record) => String(record.id || `${record.path}-${record.createTime}`)}
                      columns={recordColumns}
                      dataSource={records.bizData}
                      loading={recordsLoading}
                      locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无上传记录" /> }}
                      scroll={{ x: 1098, y: '100%' }}
                      pagination={false}
                    />
                  </div>
                  <StandardPagination
                    current={records.pagination.pageNo}
                    pageSize={records.pagination.pageSize}
                    total={records.pagination.total}
                    disabled={recordsLoading || records.pagination.total === 0}
                    showTotal={(total) => `共 ${total} 条`}
                    onChange={(page, pageSize) => {
                      historyTableRef.current?.scrollTo({ top: 0 });
                      void loadUploadRecords(page, pageSize);
                    }}
                  />
                </div>
              ),
            },
          ]}
        />
      </Card>

      <FileResourcePreviewModal
        open={previewOpen}
        resource={previewResource}
        onCancel={() => {
          setPreviewOpen(false);
          setPreviewResource(null);
        }}
      />

      <Modal
        title="新建目录"
        open={directoryModalOpen}
        confirmLoading={directoryLoading}
        destroyOnHidden
        onCancel={() => {
          setDirectoryModalOpen(false);
          directoryForm.resetFields();
        }}
        onOk={() => directoryForm.submit()}
      >
        <Form form={directoryForm} layout="vertical" onFinish={handleCreateDirectory}>
          <Form.Item
            name="name"
            label="目录名称"
            rules={[
              { required: true, message: '请输入目录名称' },
              { max: 128, message: '目录名称不能超过 128 个字符' },
              { pattern: /^[^\\/]+$/, message: '目录名称不能包含斜杠' },
            ]}
          >
            <Input prefix={<FolderAddOutlined />} placeholder="例如：2026-年度数据" autoFocus />
          </Form.Item>
          <Text type="secondary">目录将创建在当前路径：{path}</Text>
        </Form>
      </Modal>

    </PageContainer>
  );
};

export { buildResourceManagerUrl };
export { default as FileResourceBrowser } from './components/FileResourceBrowser';
export { default as FileResourcePicker } from './components/FileResourcePicker';
export default FileResourcesPage;
