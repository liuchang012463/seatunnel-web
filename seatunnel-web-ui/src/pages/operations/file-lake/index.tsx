import HttpUtils from '@/utils/HttpUtils';
import { Alert, Button, Card, Collapse, Form, Input, Space, Switch, Tag } from 'antd';
import React, { useEffect, useState } from 'react';

const API = '/api/v1/lake/file-storage';

type FileLakeFields = {
  name: string;
  endpoint?: string;
  runtimeEndpoint?: string;
  bucket?: string;
  basePath: string;
  region: string;
  accessKey?: string;
  secretKey?: string;
  pathStyleAccess: boolean;
  mqNotifyEnabled: boolean;
};

type FileLakeConfig = Omit<FileLakeFields, 'secretKey'> & {
  configured: boolean;
  hasSecretKey: boolean;
  systemDataSourceId?: string;
  connStatus: string;
  lastError?: string;
};

const statusLabels: Record<string, string> = {
  CONNECTED_SUCCESS: '已连接',
  CONNECTED_FAILED: '连接失败',
  CONNECTED_NONE: '未测试',
};

const FileLakePage: React.FC = () => {
  const [form] = Form.useForm<FileLakeFields>();
  const [current, setCurrent] = useState<FileLakeConfig>();
  const [status, setStatus] = useState('CONNECTED_NONE');
  const [pending, setPending] = useState<'test' | 'save'>();
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; message: string }>();
  const [loadVersion, setLoadVersion] = useState(0);

  useEffect(() => {
    let active = true;
    setFeedback(undefined);
    HttpUtils.get<FileLakeConfig>(API).then((response) => {
      if (!active) return;
      if (response.code !== 0 || !response.data) {
        throw new Error(response.msg || '读取文件数据湖配置失败');
      }
      setCurrent(response.data);
      setStatus(response.data.connStatus);
      form.setFieldsValue(response.data);
    }).catch((error: Error) => {
      if (active) setFeedback({ type: 'error', message: error.message || '读取文件数据湖配置失败' });
    });
    return () => { active = false; };
  }, [form, loadVersion]);

  const submit = async (operation: 'test' | 'save') => {
    const values = await form.validateFields().catch(() => undefined);
    if (!values) return;
    setPending(operation);
    setFeedback(undefined);
    try {
      const response = operation === 'test'
        ? await HttpUtils.post<FileLakeConfig>(`${API}/connect-test`, values)
        : await HttpUtils.put<FileLakeConfig>(API, values);
      if (response.code !== 0 || !response.data) {
        throw new Error(response.msg || '文件数据湖操作未成功');
      }
      setStatus(response.data.connStatus);
      if (response.data.connStatus !== 'CONNECTED_SUCCESS') {
        throw new Error(response.data.lastError || '文件数据湖连接失败');
      }
      if (operation === 'save') {
        setCurrent(response.data);
        form.setFieldsValue({ ...response.data, secretKey: '' });
      }
      setFeedback({
        type: 'success',
        message: operation === 'test' ? '测试连接成功' : '配置已保存，系统托管数据源已同步',
      });
    } catch (error) {
      setFeedback({ type: 'error', message: error instanceof Error ? error.message : '文件数据湖操作失败' });
    } finally {
      setPending(undefined);
    }
  };

  return (
    <Card
      title="文件数据湖连接"
      style={{ maxWidth: 800, margin: 24 }}
      loading={!current && !feedback}
      extra={current && (
        <Space>
          <Tag color={status === 'CONNECTED_SUCCESS' ? 'success' : status === 'CONNECTED_FAILED' ? 'error' : 'default'}>
            {statusLabels[status] || '未测试'}
          </Tag>
          <Tag>{current.systemDataSourceId ? '已同步托管数据源' : '未创建托管数据源'}</Tag>
        </Space>
      )}
    >
      {!current ? (
        feedback && <Alert type="error" showIcon message={feedback.message}
          action={<Button onClick={() => setLoadVersion((version) => version + 1)}>重试</Button>} />
      ) : (
        <Form form={form} layout="vertical" disabled={Boolean(pending)}>
          <Form.Item name="name" label="显示名称" rules={[{ required: true, whitespace: true }]}>
            <Input maxLength={128} showCount />
          </Form.Item>
          <Form.Item name="endpoint" label="对象存储地址（Endpoint）" rules={[{ required: true, whitespace: true }]}>
            <Input placeholder="https://s3.example.com" maxLength={512} showCount />
          </Form.Item>
          <Form.Item name="bucket" label="Bucket" rules={[{ required: true, whitespace: true }]}>
            <Input maxLength={255} showCount />
          </Form.Item>
          <Form.Item name="accessKey" label="Access Key" rules={[{ required: true, whitespace: true }]}>
            <Input autoComplete="off" maxLength={255} showCount />
          </Form.Item>
          <Form.Item name="secretKey" label="Secret Key"
            extra={current.hasSecretKey ? '已保存密钥，留空则沿用。' : undefined}
            rules={[{ required: !current.hasSecretKey, whitespace: true }]}>
            <Input.Password autoComplete="new-password" maxLength={255} />
          </Form.Item>
          <Form.Item name="mqNotifyEnabled" label="启用文件入湖消息通知" valuePropName="checked">
            <Switch aria-label="启用文件入湖消息通知" />
          </Form.Item>
          <Collapse style={{ marginBottom: 16 }} items={[{
            key: 'advanced',
            label: '高级设置',
            forceRender: true,
            children: <>
              <Form.Item name="region" label="Region">
                <Input placeholder="us-east-1" maxLength={64} showCount />
              </Form.Item>
              <Form.Item name="basePath" label="基准目录（BasePath）">
                <Input placeholder="/" maxLength={512} showCount />
              </Form.Item>
              <Form.Item name="pathStyleAccess" label="Path-Style 访问" valuePropName="checked">
                <Switch aria-label="Path-Style 访问" />
              </Form.Item>
              <Form.Item name="runtimeEndpoint" label="引擎访问地址（RuntimeEndpoint）">
                <Input placeholder="留空则使用对象存储地址" maxLength={512} showCount />
              </Form.Item>
            </>,
          }]} />
          <Space direction="vertical" size="middle">
            <Space>
              <Button loading={pending === 'test'} onClick={() => submit('test')}>测试连接</Button>
              <Button type="primary" loading={pending === 'save'} onClick={() => submit('save')}>保存配置</Button>
            </Space>
            <div aria-live="polite">
              {pending ? (pending === 'test' ? '正在测试连接…' : '正在保存配置…') :
                feedback && <Alert type={feedback.type} message={feedback.message} showIcon />}
            </div>
          </Space>
        </Form>
      )}
    </Card>
  );
};

export default FileLakePage;
