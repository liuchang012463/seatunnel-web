import { Card, Tag } from 'antd';

const plannedCapabilities = [
  { key: 'reporting', name: '数据采报', description: '规划支持结构化表单采集与采集报告管理。' },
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
