import { Card, Tag } from 'antd';

const plannedCapabilities = [
  { key: 'reporting', name: '数据采报', description: '规划支持结构化表单采集与采集报告管理。' },
  { key: 'cloud-edge', name: '云边协同任务', description: '规划支持中心与边缘节点间的协同引接任务。' },
  { key: 'edge-access', name: '边缘接入任务', description: '规划支持边缘侧数据接入与任务管理。' },
];

export default function RoadmapPage() {
  return (
    <section aria-label="扩展能力规划" className="grid content-start gap-4 p-4">
      {plannedCapabilities.map(({ key, name, description }) => (
        <Card key={key} id={key} title={name} extra={<Tag color="processing">规划中</Tag>}>
          {description}
        </Card>
      ))}
    </section>
  );
}
