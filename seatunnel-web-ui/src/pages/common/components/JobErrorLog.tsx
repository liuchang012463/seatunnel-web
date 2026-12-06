import { DownloadOutlined, ReloadOutlined } from '@ant-design/icons';
import { Alert, Button, Collapse, Empty, Space, Spin } from 'antd';
import { useCallback, useEffect, useState } from 'react';
import { jobLogApi, type JobLogErrorPage, type JobLogMode } from '@/services/jobLog';

export default function JobErrorLog({ instanceId, jobMode }: { instanceId: string | number; jobMode: JobLogMode }) {
  const load = useCallback(async (page: number) => {
    const response = await jobLogApi.errors(instanceId, jobMode, page);
    if (response?.code !== 0) throw new Error(response?.msg || '读取报错日志失败');
    return response.data as JobLogErrorPage;
  }, [instanceId, jobMode]);
  return <ErrorLogPanel load={load} downloadUrl={jobLogApi.downloadUrl(instanceId, jobMode)} />;
}

export function ErrorLogPanel({ load, downloadUrl }: {
  load: (page: number) => Promise<JobLogErrorPage>;
  downloadUrl?: string;
}) {
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [result, setResult] = useState<JobLogErrorPage>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let current = true;
    let retryTimer: number | undefined;
    setLoading(true);
    setError('');
    setResult(undefined);
    const fetchPage = async (attempt = 0) => {
      try {
        const next = await load(page);
        if (!current) return;
        setResult(next);
        if (next.pending && attempt < 4) {
          retryTimer = window.setTimeout(() => void fetchPage(attempt + 1), 2_000);
        }
      } catch (reason) {
        if (current) setError((reason as Error)?.message || '读取报错日志失败');
      } finally {
        if (current) setLoading(false);
      }
    };
    void fetchPage();
    return () => {
      current = false;
      window.clearTimeout(retryTimer);
    };
  }, [load, page, refresh]);

  return <section className="flex min-h-0 flex-1 flex-col gap-3 p-3" aria-label="报错日志">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span role="status">{result ? `报错日志 · ${result.total} 段` : '报错日志'}{result?.pending && ' · 正在收集归档，可刷新重试'}</span>
      <Space wrap>
        <Button aria-label="刷新报错日志" icon={<ReloadOutlined />} disabled={loading} onClick={() => setRefresh((value) => value + 1)}>刷新</Button>
        {downloadUrl && <Button icon={<DownloadOutlined />} href={downloadUrl}>下载完整日志</Button>}
      </Space>
    </div>
    {loading ? <Spin /> : error ? <Alert type="error" showIcon message={error} /> : result?.events.length ? (
      <>
        <div className="min-h-0 flex-1 overflow-auto">
          <Collapse key={`${page}-${refresh}-${result.events[0].lineNumber}`} defaultActiveKey={[String(result.events[0].lineNumber)]}
            destroyOnHidden items={result.events.map((event) => ({
              key: String(event.lineNumber),
              label: <span className="break-all">{event.summary}</span>,
              children: <pre className="max-h-[360px] overflow-auto whitespace-pre-wrap break-all bg-slate-950 p-3 text-sm text-slate-100">{event.lines.join('\n')}</pre>,
            }))} />
        </div>
        <Space>
          <Button disabled={page === 1} onClick={() => setPage((value) => value - 1)}>上一页</Button>
          <span>第 {page} 页</span>
          <Button disabled={!result.hasMore} onClick={() => setPage((value) => value + 1)}>下一页</Button>
        </Space>
      </>
    ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有找到报错日志">
      {page > 1 && <Button onClick={() => setPage(1)}>返回第一页</Button>}
    </Empty>}
  </section>;
}
