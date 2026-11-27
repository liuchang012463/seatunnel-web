import { Collapse, Tabs } from 'antd';
import React, { type ReactNode } from 'react';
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
  const entry = (view: 'logs' | 'diagnosis' | (typeof auditViews)[number]['key']) => (
    <TaskLogObservability instanceItem={instanceItem} jobMode={jobMode} view={view} />
  );

  return (
    <Tabs
      defaultActiveKey="logs"
      items={[
        { key: 'logs', label: '运行日志', children: entry('logs') },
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
      ]}
    />
  );
}
