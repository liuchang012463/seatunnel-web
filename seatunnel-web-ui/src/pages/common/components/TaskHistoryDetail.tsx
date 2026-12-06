import { BellOutlined } from '@ant-design/icons';
import JobErrorLog from './JobErrorLog';
import { Button, Collapse, Tabs } from 'antd';
import { history } from '@umijs/max';
import { alarmInstancePath } from '@/pages/alarm/instanceRoute';
import React, { useState, type ReactNode } from 'react';
import './TaskHistoryDetail.less';
import TaskLogObservability from '@/pages/batch-link-up/components/TaskLogObservability';

const auditViews = [
  { key: 'execution', label: '执行流程日志' },
  { key: 'operation', label: '操作行为记录' },
  { key: 'snapshot', label: '数据读取快照' },
  { key: 'timeline', label: '操作时序记录' },
  { key: 'replay', label: '操作可视化回放' },
] as const;

interface TaskHistoryDetailProps {
  instanceItem: any;
  jobMode: 'BATCH' | 'STREAMING';
  basic: ReactNode;
  metrics: ReactNode;
  script: ReactNode;
  schedule?: ReactNode;
  tables?: ReactNode;
}

export default function TaskHistoryDetail({
  instanceItem, jobMode, basic, metrics, script, schedule, tables,
}: TaskHistoryDetailProps) {
  const [tabSelection, setTabSelection] = useState<{ id: string; tab: string }>();
  const id = String(instanceItem?.id ?? '');
  const setActiveTab = (tab: string) => setTabSelection({ id, tab });
  const entry = (view: 'logs' | 'diagnosis' | (typeof auditViews)[number]['key']) => (
    <TaskLogObservability instanceItem={instanceItem} jobMode={jobMode} view={view} fillHeight={view === 'logs'}
      onMetrics={() => setActiveTab('metrics')} onDiagnosis={() => setActiveTab('diagnosis')} />
  );

  const isFailedInstance = Boolean(
    instanceItem?.id && String(instanceItem.jobStatus).toUpperCase() === 'FAILED',
  );

  return (
    <Tabs
      className="st-task-history-tabs"
      activeKey={tabSelection?.id === id ? tabSelection.tab : isFailedInstance ? 'errors' : 'logs'}
      onChange={setActiveTab}
      tabBarExtraContent={isFailedInstance ? {
        right: (
          <Button
            size="small"
            icon={<BellOutlined />}
            onClick={() => history.push(alarmInstancePath(instanceItem.id))}
          >
            查看告警
          </Button>
        ),
      } : undefined}
      items={[
        {
          key: 'config',
          label: '配置与信息',
          children: (
            <div className="space-y-3">
              {basic}
              {tables}
              {schedule}
              <Collapse items={[{ key: 'script', label: '脚本预览（高级）', children: script }]} />
            </div>
          ),
        },
        { key: 'logs', label: '运行日志', className: 'st-task-history-log-tab', children: entry('logs') },
        { key: 'errors', label: '报错日志', children: id
          ? <JobErrorLog key={id} instanceId={id} jobMode={jobMode} /> : null },
        { key: 'metrics', label: '监控指标', children: metrics },
        { key: 'diagnosis', label: '智能排错', children: entry('diagnosis') },
        {
          key: 'audit',
          label: '过程审计与回放',
          children: (
            <Tabs size="small" items={auditViews.map(({ key, label }) => ({
              key, label, children: entry(key),
            }))} />
          ),
        },
      ]}
    />
  );
}
