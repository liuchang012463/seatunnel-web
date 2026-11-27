import { CopyOutlined } from '@ant-design/icons';
import { App, Button, Descriptions, Drawer, Empty, Space, Table, Tag } from 'antd';
import type { ApiItem, OpenApiSpec } from './openapi-parser';
import { getOperationDetails } from './operation-details';

const locationLabels = { path: '路径', query: '查询', header: '请求头', cookie: 'Cookie' };

export default function ApiDetailsDrawer({ api, spec, open, onClose }: {
  api: ApiItem;
  spec: OpenApiSpec;
  open: boolean;
  onClose: () => void;
}) {
  const { message } = App.useApp();
  const detail = getOperationDetails(api, spec);
  const copyPath = async () => {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(api.path);
      } else {
        const previous = document.activeElement;
        const input = document.createElement('textarea');
        input.value = api.path;
        input.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
        document.body.appendChild(input);
        try {
          input.select();
          if (!document.execCommand('copy')) throw new Error('Copy unavailable');
        } finally {
          input.remove();
          if (previous instanceof HTMLElement) previous.focus();
        }
      }
      message.success('接口路径已复制');
    } catch {
      message.error('复制失败，请手动选择接口路径复制');
    }
  };

  return (
    <Drawer title={api.name} open={open} width={760} onClose={onClose} destroyOnHidden>
      <div className="open-api-detail">
        <Descriptions column={1} size="small" items={[
          { key: 'method', label: '请求方式', children: <Tag>{api.method}</Tag> },
          { key: 'path', label: '接口路径', children: (
            <Space wrap>
              <code>{api.path}</code>
              <Button type="text" icon={<CopyOutlined />} onClick={copyPath}>复制路径</Button>
            </Space>
          ) },
          { key: 'desc', label: '接口说明', children: <span className="open-api-detail__description">{api.desc}</span> },
        ]} />
        <section aria-label="请求参数">
          <h2>请求参数</h2>
          <Table
            size="small"
            rowKey="key"
            dataSource={detail.parameters}
            pagination={false}
            locale={{ emptyText: '此接口没有请求参数' }}
            columns={[
              { title: '名称', dataIndex: 'name' },
              { title: '位置', dataIndex: 'in', render: (value: keyof typeof locationLabels) => locationLabels[value] || value },
              { title: '类型', dataIndex: 'type', render: (value: string) => value || '—' },
              { title: '必填', dataIndex: 'required', render: (value: boolean) => value ? '是' : '否' },
              { title: '说明', dataIndex: 'description', render: (value?: string) => value || '—' },
            ]}
          />
        </section>
        {detail.body && (
          <section aria-label="请求体">
            <h2>请求体</h2>
            <p>{detail.body.required ? '必填' : '选填'}{detail.body.description ? ` · ${detail.body.description}` : ''}</p>
            {detail.body.examples.length ? detail.body.examples.map(({ media, example }) => (
              <div key={media}>
                <Tag>{media}</Tag>
                <pre className="open-api-detail__example">{example ?? '暂无示例'}</pre>
              </div>
            )) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无请求体示例" />}
          </section>
        )}
        <section aria-label="响应说明">
          <h2>响应说明</h2>
          <Table
            size="small"
            rowKey="code"
            dataSource={detail.responses}
            pagination={false}
            locale={{ emptyText: '暂无响应说明' }}
            columns={[
              { title: '响应码', dataIndex: 'code', width: 112 },
              { title: '说明', dataIndex: 'description' },
            ]}
          />
        </section>
      </div>
    </Drawer>
  );
}
