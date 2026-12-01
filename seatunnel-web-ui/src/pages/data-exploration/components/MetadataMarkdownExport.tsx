import { DownloadOutlined } from '@ant-design/icons';
import { Alert, Button, Modal, Progress, Space, Spin } from 'antd';
import React, { useEffect, useState } from 'react';

const EXPORT_URL = '/api/v1/data-exploration/markdown-exports';
const STAGES = {
  QUEUED: '等待导出',
  DISCOVERING: '正在枚举数据源下的 Schema',
  EXPORTING: '正在导出表结构',
  PACKAGING: '正在打包 Markdown 文档',
  SUCCEEDED: '导出完成',
  FAILED: '导出失败',
} as const;

interface ExportJob {
  jobId: string;
  state: keyof typeof STAGES;
  completedSchemas: number;
  totalSchemas: number;
  exportedTables: number;
  error?: string;
}

function failureText(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

async function readJob(path: string, fallback: string, options?: RequestInit): Promise<ExportJob> {
  const response = await fetch(`${EXPORT_URL}${path}`, { cache: 'no-store', ...options });
  const result = await response.json().catch(() => undefined);
  if (!response.ok || result?.code !== 0 || !result.data) {
    throw new Error(result?.msg || result?.message || fallback);
  }
  return result.data;
}

export default function MetadataMarkdownExport({ dataSourceId }: { dataSourceId: string }) {
  const [open, setOpen] = useState(false);
  const [job, setJob] = useState<ExportJob>();
  const [submitting, setSubmitting] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string>();
  const activeJobId = job && job.state !== 'SUCCEEDED' && job.state !== 'FAILED' ? job.jobId : undefined;

  async function start() {
    setSubmitting(true);
    setError(undefined);
    setJob(undefined);
    try {
      setJob(await readJob(`/sources/${encodeURIComponent(dataSourceId)}`, '提交导出失败，请重试。', { method: 'POST' }));
    } catch (cause) {
      setError(failureText(cause, '提交导出失败，请重试。'));
    } finally {
      setSubmitting(false);
    }
  }

  useEffect(() => {
    if (!activeJobId || error) return undefined;
    const request = new AbortController();
    let timer: number;
    const poll = async () => {
      try {
        const next = await readJob(`/${activeJobId}`, '暂无导出进度，请重试查询。', { signal: request.signal });
        if (request.signal.aborted) return;
        setJob(next);
        if (next.state !== 'SUCCEEDED' && next.state !== 'FAILED') {
          timer = window.setTimeout(poll, 800);
        }
      } catch (cause) {
        if (!request.signal.aborted) setError(failureText(cause, '暂无导出进度，请重试查询。'));
      }
    };
    void poll();
    return () => {
      request.abort();
      window.clearTimeout(timer);
    };
  }, [activeJobId, error]);

  async function download(jobId: string) {
    setDownloading(true);
    setError(undefined);
    try {
      const response = await fetch(`${EXPORT_URL}/${jobId}/download`);
      if (!response.ok || !response.headers.get('Content-Type')?.includes('application/zip')) {
        const result = await response.json().catch(() => undefined);
        throw new Error(result?.msg || result?.message || '未能下载文档，请重试。');
      }
      const disposition = response.headers.get('Content-Disposition') || '';
      const encodedName = /filename\*=UTF-8''([^;]+)/i.exec(disposition)?.[1];
      const name = encodedName ? decodeURIComponent(encodedName) : 'metadata.zip';
      const url = URL.createObjectURL(await response.blob());
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = name;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (cause) {
      setError(failureText(cause, '未能下载文档，请重试。'));
    } finally {
      setDownloading(false);
    }
  }

  return (
    <>
      <Button icon={<DownloadOutlined />} onClick={() => {
        setOpen(true);
        if (!job && !submitting && !error) void start();
      }}>
        {submitting || activeJobId ? '查看导出进度' : '导出 Markdown'}
      </Button>
      <Modal open={open} title="导出 Markdown" centered onCancel={() => setOpen(false)} footer={[
        <Button key="close" onClick={() => setOpen(false)}>关闭</Button>,
        activeJobId && error && <Button key="poll" onClick={() => setError(undefined)}>重试查询</Button>,
        !submitting && (error || job?.state === 'FAILED' || job?.state === 'SUCCEEDED') && (
          <Button key="restart" disabled={downloading} onClick={() => void start()}>重新导出</Button>
        ),
        job?.state === 'SUCCEEDED' && (
          <Button key="download" type="primary" loading={downloading} onClick={() => void download(job.jobId)}>
            下载 ZIP
          </Button>
        ),
      ]}>
        <Space direction="vertical" size="small" style={{ width: '100%' }}>
          <div>导出整个数据源的表和字段结构，每个数据库生成一份 Markdown 文档。</div>
          <div role="status">
            {submitting ? <><Spin size="small" /> 正在提交</> : job && STAGES[job.state]}
          </div>
          {job?.state === 'EXPORTING' && job.totalSchemas > 0 && (
            <Progress percent={Math.min(99, Math.floor(100 * job.completedSchemas / job.totalSchemas))} />
          )}
          {job && (job.state === 'EXPORTING' || job.state === 'PACKAGING' || job.state === 'SUCCEEDED') && (
            <div>已完成 {job.completedSchemas} / {job.totalSchemas} 个 Schema，已导出 {job.exportedTables} 张表</div>
          )}
          {job?.state === 'SUCCEEDED' && <div>请在 30 分钟内下载。</div>}
          {(error || job?.error) && <Alert type="error" showIcon message={error || job?.error} />}
        </Space>
      </Modal>
    </>
  );
}
