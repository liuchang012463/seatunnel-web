import { history, useLocation } from '@umijs/max';
import { Alert, Button, Tabs } from 'antd';
import { useCallback } from 'react';
import { listCloudTasks, listEdgeConfigs } from '@/services/cloud-edge';
import { queryPath, type Id } from '@/services/protocol';
import { useLoad } from '../operations/governance/shared';
import CloudEdgeTasksTab from './CloudEdgeTasksTab';
import EdgeAccessTab from './EdgeAccessTab';
import './style.less';

export default function CloudEdgePage() {
  const { pathname, search } = useLocation();
  const query = new URLSearchParams(search);
  const tab = query.get('tab') === 'tasks' ? 'tasks' : 'edge-agent';
  const { data: tasks, loading: tasksLoading, error: tasksError, reload: reloadTasks, reloadSilent: pollTasks } = useLoad(listCloudTasks);
  const { data: configs, loading: configsLoading, error: configsError, reload: reloadConfigs } = useLoad(listEdgeConfigs);
  const reload = useCallback(() => { reloadTasks(); reloadConfigs(); }, [reloadTasks, reloadConfigs]);
  const showAgent = (agentId?: Id, legacyTaskId?: Id) => history.push(queryPath(pathname, { deploy: agentId, task: legacyTaskId }));
  return <div className="governance-page cloud-edge-page">
    {(tasksError || configsError) && <Alert type="error" showIcon message={tasksError || configsError} action={<Button onClick={reload}>重试</Button>} />}
    <Tabs className="governance-tabs" activeKey={tab} onChange={(key) => history.push(queryPath(pathname, { tab: key === 'tasks' ? key : undefined }))} items={[
      { key: 'edge-agent', label: '边缘端低功耗接入', children: <EdgeAccessTab tasks={tasks || []} configs={configs || []} taskId={query.get('task') || undefined}
        agentId={query.get('agent') || undefined} deployId={query.get('deploy') || undefined} createRequested={query.get('create') === 'agent'}
        loading={configsLoading} onChanged={reload} onPollTasks={pollTasks} onCloseRoute={() => history.replace(pathname)} /> },
      { key: 'tasks', label: '云边协同任务', children: <CloudEdgeTasksTab tasks={tasks || []} configs={configs || []} loading={tasksLoading}
        active={tab === 'tasks'} focusTask={query.get('focusTask') || undefined}
        onCloseFocus={() => history.replace(queryPath(pathname, { tab: 'tasks' }))}
        onPoll={pollTasks} onChanged={reload} onConfigure={(row) => showAgent(row.edgeAgentConfigId, row.edgeAgentConfigId ? undefined : row.id)} /> },
    ]} />
  </div>;
}
