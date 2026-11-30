import { readTaskDefinition } from '@/pages/common/workflow/TaskDefinitionView';
import { withLayoutPrefix } from '@/utils/iframeLayout';
import { history, useParams } from '@umijs/max';
import { Alert, Button, Card, Descriptions, Spin } from 'antd';
import { useEffect, useState } from 'react';

type Definition = Awaited<ReturnType<typeof readTaskDefinition>>;

export default function FileSyncTaskDefinitionView() {
  const { id } = useParams<{ id: string }>();
  const [result, setResult] = useState<{ id: string; data?: Definition; failed?: boolean }>();
  useEffect(() => {
    if (!id) return;
    let active = true;
    readTaskDefinition('BATCH', id).then(
      (data) => { if (active) setResult({ id, data }); },
      () => { if (active) setResult({ id, failed: true }); },
    );
    return () => { active = false; };
  }, [id]);

  const current = result?.id === id ? result : undefined;
  const data = current?.data;
  const state = data?.releaseState === 'ONLINE' ? '已上线' : data?.releaseState === 'OFFLINE' ? '已下线' : data?.releaseState;
  return (
    <div style={{ padding: 24 }}>
      <Card title="文件同步任务定义" extra={
        <Button onClick={() => history.push(withLayoutPrefix('/sync/file-transfer'))}>返回任务列表</Button>
      }>
        {!id || current?.failed ? <Alert showIcon type="error" message="无法读取任务定义" />
          : data === undefined ? <Spin aria-label="正在读取任务定义" />
            : data === null ? <Alert showIcon type="warning" message="任务已删除" />
              : <Descriptions bordered column={2} items={[
                { key: 'name', label: '任务名称', children: data.jobName || '—' },
                { key: 'id', label: '定义 ID', children: id },
                { key: 'mode', label: '任务模式', children: '文件同步' },
                { key: 'state', label: '发布状态', children: state || '—' },
                { key: 'source', label: '来源数据源', children: data.sourceDatasourceName || data.sourceType || '—' },
                { key: 'sink', label: '目标数据源', children: data.sinkDatasourceName || data.sinkType || '—' },
                { key: 'sourcePath', label: '来源目录', children: data.sourceTable || '—' },
                { key: 'sinkPath', label: '目标目录', children: data.sinkTable || '—' },
                { key: 'description', label: '任务说明', children: data.jobDesc || '—', span: 2 },
              ]} />}
      </Card>
    </div>
  );
}
