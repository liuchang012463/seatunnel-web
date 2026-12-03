import { Alert, Button, Space, Tabs } from 'antd';
import { useCallback, useState } from 'react';
import { listCloudTasks, listEdgeConfigs } from '@/services/cloud-edge';
import { type Id } from '@/services/protocol';
import { useLoad } from '../operations/governance/shared';
import CloudEdgeTasksTab from './CloudEdgeTasksTab';
import EdgeAccessTab from './EdgeAccessTab';
import './style.less';

export default function CloudEdgePage() {
  const [tab, setTab] = useState(new URLSearchParams(window.location.search).get('tab') || 'tasks');
  const [showGuide, setShowGuide] = useState(true); const [taskId, setTaskId] = useState<Id>(); const [creatingTask, setCreatingTask] = useState(false);
  const tasks = useLoad(useCallback(listCloudTasks, [])); const agents = useLoad(useCallback(listEdgeConfigs, []));
  const reload = () => { tasks.reload(); agents.reload(); };
  return <div className="governance-page cloud-edge-page">
    {showGuide ? <Space className="cloud-edge-guide" wrap><span>① 创建云边协同任务，启动中心 EdgeSocket 接收</span><span>→</span><span>② 生成边缘配置，下载部署包并在边缘设备启动</span><Button type="link" onClick={() => setShowGuide(false)}>收起</Button></Space>
      : <Button type="link" className="cloud-edge-guide-toggle" onClick={() => setShowGuide(true)}>展开接入步骤</Button>}
    {(tasks.error || agents.error) && <Alert type="error" showIcon message={tasks.error || agents.error} action={<Button onClick={reload}>重试</Button>} />}
    <Tabs className="governance-tabs" activeKey={tab} onChange={(value) => { setTab(value); setTaskId(undefined); }} items={[
      { key: 'tasks', label: '云边协同任务', children: <CloudEdgeTasksTab tasks={tasks.data || []} configs={agents.data || []} loading={tasks.loading}
        onChanged={reload} createRequested={creatingTask} onCreateHandled={() => setCreatingTask(false)} onConfigure={(id) => { setTaskId(id); setTab('edge-agent'); }} /> },
      { key: 'edge-agent', label: '边缘端低功耗接入', children: <EdgeAccessTab tasks={tasks.data || []} configs={agents.data || []} taskId={taskId} loading={agents.loading} onChanged={reload}
        onCreateTask={() => { setTab('tasks'); setCreatingTask(true); }} /> },
    ]} />
  </div>;
}
