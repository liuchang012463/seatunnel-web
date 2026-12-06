import { ArrowUpOutlined, FolderOpenOutlined, HomeOutlined, ReloadOutlined } from '@ant-design/icons';
import { Alert, Breadcrumb, Button, List, Modal, Space } from 'antd';
import { useEffect, useRef, useState } from 'react';
import { dataSourceCatalogApi, type FileBrowseResult } from '@/pages/data-source/service';

interface DirectoryPickerModalProps {
  open: boolean;
  datasourceId?: string;
  initialPath?: string;
  title?: string;
  onCancel: () => void;
  onSelect: (path: string) => void;
}

const DirectoryPickerModal: React.FC<DirectoryPickerModalProps> = ({
  open, datasourceId, initialPath, title = '选择目录', onCancel, onSelect,
}) => {
  const [directory, setDirectory] = useState<FileBrowseResult>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const requestedPath = useRef<string>();
  const request = useRef<AbortController>();

  const browse = async (path?: string) => {
    if (!datasourceId) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    requestedPath.current = path;
    setLoading(true);
    setError('');
    try {
      const response = await dataSourceCatalogApi.browseFiles(datasourceId, path, controller.signal);
      if (!response?.data) throw new Error('未能读取目录，请刷新重试。');
      if (!controller.signal.aborted) setDirectory(response.data);
    } catch (failure: any) {
      if (!controller.signal.aborted) setError(failure?.message || '无法读取目录，请刷新重试。');
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  };

  useEffect(() => {
    setDirectory(undefined);
    setError('');
    if (open) void browse(initialPath);
    return () => request.current?.abort();
    // Navigation does not reopen the picker or change the form until a directory is chosen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, datasourceId, initialPath]);

  const root = directory?.rootPath;
  const path = directory?.currentPath;
  const crumbs = root && path && path !== root ? path.slice(root.length).split('/').filter(Boolean) : [];
  const pick = (value: string) => {
    onSelect(value);
    onCancel();
  };

  return (
    <Modal open={open} title={title} onCancel={onCancel} width={620} footer={(
      <Button type="primary" disabled={!path || loading || Boolean(error)} onClick={() => path && pick(path)}>
        选择当前目录
      </Button>
    )}>
      <Space wrap className="mb-3">
        <Button
          icon={<ArrowUpOutlined />}
          disabled={loading || !directory?.parentPath}
          onClick={() => browse(directory?.parentPath)}
        >返回上一级</Button>
        <Button icon={<HomeOutlined />} disabled={loading || Boolean(root && root === path && !error)} onClick={() => browse()}>
          根目录
        </Button>
        <Button icon={<ReloadOutlined />} disabled={loading} onClick={() => browse(requestedPath.current)}>
          刷新
        </Button>
      </Space>
      {root && (
        <Breadcrumb className="mb-3" aria-label="目录路径" items={[
          { title: crumbs.length
            ? <Button type="link" size="small" disabled={loading} onClick={() => browse(root)}>{root}</Button>
            : root },
          ...crumbs.map((name, index) => ({
            title: index === crumbs.length - 1 ? name : (
              <Button type="link" size="small" disabled={loading}
                onClick={() => browse(`${root === '/' ? '' : root}/${crumbs.slice(0, index + 1).join('/')}`)}>
                {name}
              </Button>
            ),
          })),
        ]} />
      )}
      {error ? <Alert type="error" showIcon message="读取目录失败" description={error} /> : (
        <List
          className="max-h-[46vh] overflow-y-auto"
          loading={loading}
          dataSource={directory?.entries || []}
          locale={{ emptyText: loading ? '正在读取目录…' : '目录为空' }}
          renderItem={(entry) => (
            <List.Item actions={entry.type === 'DIRECTORY' ? [
              <Button key="enter" type="link" disabled={loading} onClick={() => browse(entry.path)}>进入</Button>,
              <Button key="select" type="link" disabled={loading} onClick={() => pick(entry.path)}>选择</Button>,
            ] : []}>
              <List.Item.Meta avatar={<FolderOpenOutlined />} title={entry.name} description={entry.path} />
            </List.Item>
          )}
        />
      )}
    </Modal>
  );
};

export default DirectoryPickerModal;
