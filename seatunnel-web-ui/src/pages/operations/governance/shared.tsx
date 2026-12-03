import StatusChip, { type StatusChipTone } from '@/components/StatusChip';
import { getData, queryPath, type GovernancePage, type Reference } from '@/services/protocol';
import { Alert, Button, Drawer, Modal, Pagination, Space, Table, type TableProps } from 'antd';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import './style.less';

const labelMap: Record<string, [string, StatusChipTone]> = {
  CREATED: ['待启动', 'neutral'], STARTING: ['启动中', 'processing'], RUNNING: ['运行中', 'success'], STOPPING: ['停止中', 'processing'],
  CANCELED: ['已停止', 'neutral'], CANCELLED: ['已停止', 'neutral'], FINISHED: ['已结束', 'neutral'], FAILED: ['失败', 'error'], LOST: ['作业已失效', 'warning'],
  ENABLED: ['启用', 'success'], DISABLED: ['已停用', 'neutral'], EXPIRED: ['已过期', 'warning'],
  AUTHORIZED: ['已授权', 'success'], REVOKED: ['已吊销', 'error'],
  DRAFT: ['草稿', 'processing'], PUBLISHED: ['已发布', 'success'],
  CURRENT: ['当前默认', 'success'], COMPATIBLE: ['兼容运行', 'processing'], DEPRECATED: ['已废弃', 'neutral'],
};

export function GovernanceStatus({ status }: { status: string }) {
  const [label, tone] = labelMap[status] || [status, 'neutral'];
  return <StatusChip label={label} tone={tone} />;
}

export function errorMessage(error: unknown) {
  return error instanceof Error && error.message ? error.message : '操作失败，请重试';
}

export function useLoad<T>(read: () => Promise<T | undefined>) {
  const [data, setData] = useState<T>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let current = true;
    setLoading(true);
    setError('');
    read().then((value) => { if (current) setData(value); })
      .catch((reason) => { if (current) setError(errorMessage(reason)); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [read, refresh]);
  return { data, loading, error, reload: () => setRefresh((previous) => previous + 1) };
}

export function usePaged<T>(path: string) {
  const [filters, setFilters] = useState<Record<string, string | boolean | number | undefined>>({});
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);
  const url = queryPath(path, { ...filters, pageNo: page, pageSize: size });
  const read = useCallback(() => getData<GovernancePage<T>>(url), [url]);
  const result = useLoad(read);
  return {
    ...result, page, size,
    search: (values: typeof filters) => { setFilters(values); setPage(1); },
    change: (next: number, pageSize: number) => { setPage(pageSize === size ? next : 1); setSize(pageSize); },
  };
}

export function GovernanceTable<T extends object>({
  columns, rows, loading, error, toolbar, page, pageSize, total, onPage, onRetry,
}: {
  columns: TableProps<T>['columns']; rows?: T[]; loading?: boolean; error?: string; toolbar?: ReactNode;
  page?: number; pageSize?: number; total?: number; onPage?: (page: number, size: number) => void; onRetry?: () => void;
}) {
  return <section className="governance-panel">
    {toolbar && <div className="governance-tools">{toolbar}</div>}
    {error && <Alert type="error" showIcon message={error} action={onRetry && <Button onClick={onRetry}>重试</Button>} />}
    <div className="governance-table-scroll">
      <Table<T> rowKey={(row) => String((row as { id: unknown }).id)} columns={columns}
        dataSource={rows || []} loading={loading} pagination={false} scroll={{ x: 'max-content' }} />
    </div>
    <div className="governance-pagination">
      <Pagination current={page || 1} pageSize={pageSize || 10} total={total || 0} disabled={!total}
        showSizeChanger={!!onPage} showTotal={(count) => '共 ' + count + ' 条'} onChange={onPage} />
    </div>
  </section>;
}

export function usePanelAction(onChanged: () => void) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (action: () => Promise<unknown>) => {
    setError('');
    setBusy(true);
    try {
      await action();
      onChanged();
      return true;
    } catch (reason) {
      setError(errorMessage(reason));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { error, setError, busy, run };
}

export function ReferenceDrawer({ path, onClose }: { path: string; onClose: () => void }) {
  const read = useCallback(() => getData<Reference[]>(path), [path]);
  const { data, loading, error, reload } = useLoad(read);
  return <Drawer open title="关联任务" onClose={onClose} width={540}>
    <GovernanceTable<Reference & { id: string }> loading={loading} error={error} onRetry={reload}
      rows={(data || []).map((item) => ({ ...item, id: item.jobType + ':' + item.jobId }))}
      total={data?.length} columns={[
        { title: '任务名称', dataIndex: 'jobName', render: (name, row) => name || row.jobId },
        { title: '任务类型', dataIndex: 'jobType', render: (type) => ({ BATCH: '批量引接', STREAMING: '实时引接', CLOUD_EDGE: '云边协同', EDGE_AGENT: '边缘接入' } as Record<string, string>)[type] || type },
      ]} />
  </Drawer>;
}

export function ConfirmDelete({ title, onClose, onConfirm, references }: {
  title: string; onClose: () => void; onConfirm: () => Promise<unknown>; references?: Reference[];
}) {
  const { error, busy, run } = usePanelAction(onClose);
  return <Modal open title={title} okText="确认删除" cancelText="取消" okButtonProps={{ danger: true }}
    confirmLoading={busy} onCancel={onClose} onOk={() => run(onConfirm)}>
    <Space direction="vertical" style={{ width: '100%' }}>
      {references?.length ? <Alert showIcon type="warning" message="此记录被以下任务引用，不能删除"
        description={references.map((task) => task.jobName || String(task.jobId)).join('、')} />
        : '删除后无法恢复，请确认。'}
      {error && <Alert showIcon type="error" message={error} />}
    </Space>
  </Modal>;
}
