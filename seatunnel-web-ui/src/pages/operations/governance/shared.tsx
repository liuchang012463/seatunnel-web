import StandardPagination from '@/components/StandardPagination';
import { LIST_PAGINATION } from '@/config/pagination';
import StatusChip, { type StatusChipTone } from '@/components/StatusChip';
import { getData, queryPath, type GovernancePage, type Reference } from '@/services/protocol';
import { Alert, Button, Drawer, Dropdown, Modal, Space, Table, Typography, type MenuProps, type TableProps } from 'antd';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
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
  const request = useRef(0);
  const pending = useRef(false);
  useEffect(() => {
    const id = ++request.current;
    pending.current = true;
    setLoading(true);
    setError('');
    read().then((value) => { if (request.current === id) setData(value); })
      .catch((reason) => { if (request.current === id) setError(errorMessage(reason)); })
      .finally(() => { if (request.current === id) { pending.current = false; setLoading(false); } });
    return () => { request.current++; pending.current = false; };
  }, [read, refresh]);
  const reload = useCallback(() => setRefresh((previous) => previous + 1), []);
  const reloadSilent = useCallback(async () => {
    if (pending.current) return;
    const id = ++request.current;
    pending.current = true;
    try {
      const value = await read();
      if (request.current === id) { setData(value); setError(''); }
    } catch {
      // 后台轮询失败时保留上次列表，下个周期重试；手动刷新仍显示错误。
    } finally {
      if (request.current === id) pending.current = false;
    }
  }, [read]);
  return { data, loading, error, reload, reloadSilent };
}

export function usePaged<T>(path: string) {
  const [filters, setFilters] = useState<Record<string, string | boolean | number | undefined>>({});
  const [page, setPage] = useState(1);
  const [size, setSize] = useState<number>(LIST_PAGINATION.single.pageSize);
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
  columns, rows, loading, error, toolbar, afterToolbar, page, pageSize, total, onPage, onRetry, minTableWidth,
}: {
  columns: TableProps<T>['columns']; rows?: T[]; loading?: boolean; error?: string; toolbar?: ReactNode; afterToolbar?: ReactNode;
  page?: number; pageSize?: number; total?: number; onPage?: (page: number, size: number) => void; onRetry?: () => void;
  minTableWidth?: number;
}) {
  const tableScroll = useRef<HTMLDivElement>(null);
  const [available, setAvailable] = useState(0);
  const proportional = !!minTableWidth && !!columns?.some((column) => String(column.width).endsWith('%'));
  useLayoutEffect(() => {
    if (!proportional || !tableScroll.current) return;
    const element = tableScroll.current;
    const measure = () => setAvailable(element.clientWidth);
    const observer = new ResizeObserver(measure);
    measure();
    observer.observe(element);
    return () => observer.disconnect();
  }, [proportional]);
  // 文本列按剩余空间分配，短列不参与比例计算。避免固定表格把多余宽度集中给首列。
  const fixed = proportional ? columns!.reduce((sum, column) => sum + (typeof column.width === 'number' ? column.width : 0), 0) : 0;
  const textWidth = Math.max(available, minTableWidth ?? 0) - fixed;
  const measuredColumns = proportional ? columns!.map((column) =>
    String(column.width).endsWith('%') ? { ...column, width: textWidth * parseFloat(String(column.width)) / 100 } : column) : columns;
  return <section className="governance-panel">
    {toolbar && <div className="governance-tools">{toolbar}</div>}
    {afterToolbar}
    {error && <Alert type="error" showIcon message={error} action={onRetry && <Button onClick={onRetry}>重试</Button>} />}
    <div className={onPage ? "governance-table-scroll governance-table-scroll--list" : "governance-table-scroll"} ref={tableScroll}>
      <Table<T> rowKey={(row) => String((row as { id: unknown }).id)} columns={measuredColumns}
        className={[minTableWidth && 'governance-compact-table', onPage && 'st-list-table'].filter(Boolean).join(' ')}
        size={minTableWidth ? 'small' : undefined} tableLayout={minTableWidth ? 'fixed' : undefined}
        dataSource={rows || []} loading={loading} pagination={false} scroll={{ x: minTableWidth ?? 'max-content', y: onPage ? '100%' : undefined }} />
    </div>
    {onPage && <StandardPagination current={page} pageSize={pageSize} total={total} onChange={onPage} />}
  </section>;
}

export function GovernanceCellText({ children }: { children: string }) {
  return <Typography.Text className="governance-cell-text" tabIndex={0}
    ellipsis={{ tooltip: { title: children, trigger: ['hover', 'focus'] } }}>{children}</Typography.Text>;
}

export function GovernanceMoreActions({ items }: { items: MenuProps['items'] }) {
  return <Dropdown menu={{ items }} trigger={['click']} autoFocus>
    <Button type="link">更多</Button>
  </Dropdown>;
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
