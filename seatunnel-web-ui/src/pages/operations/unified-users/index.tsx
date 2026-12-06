import StandardPagination from '@/components/StandardPagination';
import { LIST_PAGINATION } from '@/config/pagination';
import CatalogText from '@/pages/data-source/components/CatalogText';
import AdvancedConfig from "@/components/AdvancedConfig";
import { InfoCircleOutlined, LockOutlined, ReloadOutlined, SaveOutlined, SafetyCertificateOutlined } from '@ant-design/icons';
import { PageContainer } from '@ant-design/pro-components';
import { useModel } from '@umijs/max';
import { Alert, Button, Card, Col, Form, Input, message, Modal, Popover, Row, Select, Space, Switch, Table, Tag, Typography } from 'antd';
import type { FormProps } from 'antd';
import React, { useCallback, useEffect, useState } from 'react';
import HelpHint, { fieldHelp } from '@/components/HelpHint';
import './index.less';
import {
  bindUnifiedAuthMapping,
  getUnifiedAuthConfig,
  getUnifiedAuthLocalUsers,
  getUnifiedAuthMappings,
  saveUnifiedAuthConfig,
  testUnifiedAuthConnection,
  unbindUnifiedAuthMapping,
  type UnifiedAuthConfig,
  type UnifiedAuthConfigPayload,
  type UnifiedAuthIdentity,
  type UnifiedAuthLocalUser,
} from '@/services/unified-auth';

type FormValues = Omit<UnifiedAuthConfigPayload, 'enabled' | 'autoProvisionGeneralUser'> & {
  enabled: boolean;
  autoProvisionGeneralUser: boolean;
};

const oidcCredentialFields = ['issuer', 'clientId', 'clientSecret'] satisfies (keyof FormValues)[];

type MappingAction =
  | { type: 'bind'; identity: UnifiedAuthIdentity; user: UnifiedAuthLocalUser }
  | { type: 'unbind'; identity: UnifiedAuthIdentity };

const identityName = (identity: UnifiedAuthIdentity) => identity.displayName || identity.email || identity.subject;
const userRole = (type?: UnifiedAuthLocalUser['userType']) => (
  type === 'ADMIN_USER' ? '管理员' : type === 'GENERAL_USER' ? '普通用户' : '未记录角色'
);

const statusTag = (identity: UnifiedAuthIdentity) => {
  if (!identity.localUserId) {
    return <Tag color="gold">待绑定</Tag>;
  }
  return identity.localUserType === 'ADMIN_USER'
    ? <Tag color="blue">管理员</Tag>
    : <Tag color="green">普通用户</Tag>;
};

const UnifiedUsersPage: React.FC = () => {
  const { initialState } = useModel('@@initialState');
  const [form] = Form.useForm<FormValues>();
  const oidcEnabled = Form.useWatch('enabled', form);
  const ticketEnabled = Form.useWatch('ticketEnabled', form);
  const [oidcExpanded, setOidcExpanded] = useState(true);
  const [ticketExpanded, setTicketExpanded] = useState(true);
  const [config, setConfig] = useState<UnifiedAuthConfig>({});
  const [identities, setIdentities] = useState<UnifiedAuthIdentity[]>([]);
  const [identityPage, setIdentityPage] = useState(1);
  const [identityPageSize, setIdentityPageSize] = useState<number>(LIST_PAGINATION.single.pageSize);
  const visibleIdentityPage = Math.min(identityPage, Math.max(1, Math.ceil(identities.length / identityPageSize)));
  const [users, setUsers] = useState<UnifiedAuthLocalUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [binding, setBinding] = useState<number>();
  const [mappingOpen, setMappingOpen] = useState(false);
  const [mappingAction, setMappingAction] = useState<MappingAction>();
  const [mappingError, setMappingError] = useState('');
  const [mappingRefreshing, setMappingRefreshing] = useState(false);
  const [mappingRefreshError, setMappingRefreshError] = useState(false);

  const refreshMappings = useCallback(async () => {
    setMappingRefreshing(true);
    try {
      setIdentities(await getUnifiedAuthMappings());
      setMappingRefreshError(false);
    } catch {
      // Keep the last successful list visible if a refresh fails.
      setMappingRefreshError(true);
    } finally {
      setMappingRefreshing(false);
    }
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [configResult, userResult] = await Promise.all([
        getUnifiedAuthConfig(),
        getUnifiedAuthLocalUsers(),
        refreshMappings(),
      ]);
      const nextConfig = configResult.data || {};
      setConfig(nextConfig);
      setUsers(userResult.data || []);
      form.setFieldsValue({
        issuer: nextConfig.issuer || '',
        clientId: nextConfig.clientId || '',
        redirectUri: nextConfig.redirectUri || '',
        clientSecret: '',
        enabled: Boolean(nextConfig.enabled),
        autoProvisionGeneralUser: Boolean(nextConfig.autoProvisionGeneralUser),
        ticketEnabled: Boolean(nextConfig.ticketEnabled),
        ticketValidationEndpoint: nextConfig.ticketValidationEndpoint || '',
        ticketValidationMethod: nextConfig.ticketValidationMethod || 'GET',
        ticketLoginEntryUrl: nextConfig.ticketLoginEntryUrl || '',
        ticketIssuer: nextConfig.ticketIssuer || '',
        ticketParameterName: nextConfig.ticketParameterName || 'ticket',
        ticketSuccessField: nextConfig.ticketSuccessField || 'success',
        ticketSuccessValue: nextConfig.ticketSuccessValue || 'true',
        ticketUsernameField: nextConfig.ticketUsernameField || 'username',
        ticketResultEmailPointer: nextConfig.ticketResultEmailPointer || '/email',
        ticketResultDisplayNamePointer: nextConfig.ticketResultDisplayNamePointer || '/name',
      });
    } catch (_error) {
      message.error('统一用户配置读取失败');
    } finally {
      setLoading(false);
    }
  }, [form, refreshMappings]);

  useEffect(() => {
    if (initialState?.currentUser?.access === 'admin') {
      void load();
    }
  }, [initialState?.currentUser?.access, load]);

  const save = async (values: FormValues) => {
    setSaving(true);
    try {
      const payload: UnifiedAuthConfigPayload = {
        issuer: values.issuer,
        clientId: values.clientId,
        redirectUri: values.redirectUri,
        enabled: values.enabled,
        autoProvisionGeneralUser: values.autoProvisionGeneralUser,
        ticketEnabled: values.ticketEnabled,
        ticketValidationEndpoint: values.ticketValidationEndpoint,
        ticketValidationMethod: values.ticketValidationMethod,
        ticketLoginEntryUrl: values.ticketLoginEntryUrl,
        ticketIssuer: values.ticketIssuer,
        ticketParameterName: values.ticketParameterName,
        ticketSuccessField: values.ticketSuccessField,
        ticketSuccessValue: values.ticketSuccessValue,
        ticketUsernameField: values.ticketUsernameField,
        ticketResultEmailPointer: values.ticketResultEmailPointer,
        ticketResultDisplayNamePointer: values.ticketResultDisplayNamePointer,
        ...(values.clientSecret ? { clientSecret: values.clientSecret } : {}),
      };
      const result = await saveUnifiedAuthConfig(payload);
      const nextConfig = result.data || {};
      setConfig(nextConfig);
      form.setFieldValue('clientSecret', '');
      message.success('统一用户配置已保存');
      await load();
    } catch (_error) {
      message.error('统一用户配置保存失败，请检查 Issuer、Client Secret 和加密密钥配置');
    } finally {
      setSaving(false);
    }
  };

  const revealInvalidSections: FormProps<FormValues>['onFinishFailed'] = ({ errorFields }) => {
    // Collapsed inputs are still validated. Reveal only sections with errors.
    const names = errorFields.map(({ name }) => String(name[0]));
    if (names.some((name) => oidcCredentialFields.some((field) => field === name))) setOidcExpanded(true);
    if (names.some((name) => name.startsWith('ticket'))) setTicketExpanded(true);
  };

  const testConnection = async () => {
    const values = await form.validateFields(['issuer', 'clientId']).catch(() => {
      setOidcExpanded(true);
      return null;
    });
    if (!values) return;
    setTesting(true);
    try {
      const result = await testUnifiedAuthConnection({
        ...form.getFieldsValue(),
        issuer: values.issuer,
        clientId: values.clientId,
      } as UnifiedAuthConfigPayload);
      if (result.data?.connected) {
        message.success(result.data.message || '单点登录连接正常');
      } else {
        message.error(result.data?.message || '单点登录连接失败');
      }
    } catch (_error) {
      message.error('单点登录连接失败');
    } finally {
      setTesting(false);
    }
  };

  const requestMapping = (action: MappingAction) => {
    setMappingError('');
    setMappingAction(action);
    setMappingOpen(true);
  };

  const confirmMapping = async () => {
    if (!mappingOpen || !mappingAction || binding != null) return;
    const { identity, type } = mappingAction;
    setBinding(identity.identityId);
    setMappingError('');
    try {
      if (type === 'bind') await bindUnifiedAuthMapping(identity.identityId, mappingAction.user.id);
      else await unbindUnifiedAuthMapping(identity.identityId);
    } catch {
      setMappingError(type === 'bind' ? '绑定失败，请重试。' : '解除绑定失败，请重试。');
      return;
    } finally {
      setBinding(undefined);
    }
    setMappingOpen(false);
    message.success(type === 'bind' ? '外部身份已绑定' : '外部身份已解除绑定');
    // 绑定只刷新映射，不覆盖管理员正在填写的 OIDC 或 Ticket 配置。
    await refreshMappings();
  };

  if (initialState?.currentUser?.access !== 'admin') {
    return <PageContainer title={false}><Alert type="error" showIcon message="此页面仅供管理员使用" /></PageContainer>;
  }

  const mappingConfirmText = mappingAction?.type === 'unbind' ? '确认解除绑定' : '确认绑定';
  const targetAccount = mappingAction?.type === 'bind'
    ? mappingAction.user.userName
    : mappingAction?.identity.localUserName || `用户 ${mappingAction?.identity.localUserId}`;

  return (
    <PageContainer className="st-list-page" title={false}>
      <Row className="unified-users-page__layout" gutter={16} wrap={false}>
        <Col className="unified-users-page__column" span={11}>
        <Card
          className="unified-users-page__card unified-users-page__card--config"
          title={<Space><SafetyCertificateOutlined /><span>登录方式配置</span></Space>}
          extra={<Button icon={<ReloadOutlined />} onClick={() => void load()} loading={loading}>刷新</Button>}
        >
          <Form<FormValues> form={form} layout="vertical" onFinish={save} onFinishFailed={revealInvalidSections}>
            <section aria-label="OIDC 单点登录配置" className="mb-4">
              <h3>OIDC 单点登录配置</h3>
                <Form.Item name="enabled" valuePropName="checked" label="启用统一用户">
                  <Switch onChange={setOidcExpanded} checkedChildren="启用" unCheckedChildren="停用" />
                </Form.Item>
              <AdvancedConfig
                label="单点登录参数"
                open={Boolean(oidcEnabled) && oidcExpanded}
                disabled={!oidcEnabled}
                onOpenChange={setOidcExpanded}
              >
                <Form.Item
                  label="签发方地址（Issuer）"
                  name="issuer"
                  tooltip={fieldHelp('Discovery 与 ID Token 的 Issuer 按字符串精确匹配；修改末尾斜杠不会迁移既有身份映射。', '签发方地址')}
                  rules={oidcEnabled ? [{ required: true, message: '请输入 OIDC Issuer' }] : []}
                >
                  <Input placeholder="https://identity.example.com" autoComplete="off" />
                </Form.Item>
                <Form.Item
                  label="应用标识"
                  name="clientId"
                  rules={oidcEnabled ? [{ required: true, message: '请输入 Client ID' }] : []}
                >
                  <Input autoComplete="off" />
                </Form.Item>
                <Form.Item
                  label="应用密钥"
                  name="clientSecret"
                  tooltip={fieldHelp(config.clientSecretConfigured ? '已配置，留空可保留当前密钥' : '启用 OIDC 时需要 Client Secret；使用服务端数据源主密钥加密保存', '应用密钥')}
                  rules={config.clientSecretConfigured || !oidcEnabled ? [] : [{ required: true, message: '请输入 Client Secret' }]}
                >
                  <Input.Password autoComplete="new-password" placeholder={config.clientSecretConfigured ? '已配置' : '请输入 Client Secret'} />
                </Form.Item>
                <Form.Item label="登录回调地址" name="redirectUri" tooltip={fieldHelp('请将此固定回调地址登记到单点登录服务的回调地址配置中', '登录回调地址')}>
                  <Input readOnly />
                </Form.Item>
              </AdvancedConfig>
            </section>
            <section aria-label="外部单次 Ticket 配置" className="mb-4">
              <h3>外部单次 Ticket 配置</h3>
                <Form.Item
                  name="ticketEnabled"
                  valuePropName="checked"
                  label="启用外部单次票据"
                  tooltip={fieldHelp('外部 ticket 可独立使用；关闭 OIDC 时无需填写 OIDC Issuer、Client ID 或 Client Secret。', '外部单次票据')}
                >
                  <Switch onChange={setTicketExpanded} checkedChildren="启用" unCheckedChildren="停用" />
                </Form.Item>
              <AdvancedConfig
                label="票据验证参数"
                open={Boolean(ticketEnabled) && ticketExpanded}
                disabled={!ticketEnabled}
                onOpenChange={setTicketExpanded}
              >
                <Form.Item
                  label="ticket 验证地址"
                  name="ticketValidationEndpoint"
                  rules={ticketEnabled ? [{ required: true, message: '请输入外部 ticket 验证地址' }] : []}
                  tooltip={fieldHelp('验证请求会在服务端发送，ticket 不会写入日志或转发给浏览器。', 'ticket 验证地址')}
                >
                  <Input placeholder="https://identity.example.com/api/ticket/validate" autoComplete="off" />
                </Form.Item>
                <Form.Item label="验证方法" name="ticketValidationMethod">
                  <Select options={[{ value: 'GET', label: 'GET' }, { value: 'POST', label: 'POST' }]} />
                </Form.Item>
                <Form.Item
                  label="外部登录入口地址（可选）"
                  name="ticketLoginEntryUrl"
                  tooltip={fieldHelp('由管理员维护的可信门户 URL；生产使用 HTTPS，本机回环地址可用 HTTP 测试。门户回跳仍使用 /api/v1/unified-auth/sso/entry?ticket=...。留空时仍可接受外部门户主动发起的 ticket 回调。', '外部登录入口地址')}
                >
                  <Input placeholder="https://login.example.com/" autoComplete="off" />
                </Form.Item>
                <Form.Item
                  label="票据签发方地址"
                  name="ticketIssuer"
                  rules={ticketEnabled ? [{ required: true, message: '请输入稳定的外部 Issuer' }] : []}
                  tooltip={fieldHelp('用于隔离外部身份命名空间，必须是稳定的 HTTPS Issuer 地址。', '票据签发方地址')}
                >
                  <Input placeholder="https://identity.example.com" autoComplete="off" />
                </Form.Item>
                <Form.Item
                  label="验证请求参数名"
                  name="ticketParameterName"
                  rules={ticketEnabled ? [{ required: true, message: '请输入 ticket 参数名' }] : []}
                >
                  <Input placeholder="ticket" autoComplete="off" />
                </Form.Item>
                <Form.Item
                  label="验证成功字段"
                  name="ticketSuccessField"
                  rules={ticketEnabled ? [{ required: true, message: '请输入成功标记字段路径' }] : []}
                  tooltip={fieldHelp('使用点分隔 JSON 路径，例如 success 或 data.valid。', '验证成功字段')}
                >
                  <Input placeholder="success" autoComplete="off" />
                </Form.Item>
                <Form.Item
                  label="验证成功值"
                  name="ticketSuccessValue"
                  rules={ticketEnabled ? [{ required: true, message: '请输入成功标记值' }] : []}
                >
                  <Input placeholder="true" autoComplete="off" />
                </Form.Item>
                <Form.Item
                  label="用户名字段路径"
                  name="ticketUsernameField"
                  rules={ticketEnabled ? [{ required: true, message: '请输入用户字段路径' }] : []}
                  tooltip={fieldHelp('该值作为外部 subject；同一 Issuer 下必须稳定且唯一，例如 data.username。', '用户名字段路径')}
                >
                  <Input placeholder="username" autoComplete="off" />
                </Form.Item>
                <Form.Item label="邮箱字段位置" name="ticketResultEmailPointer">
                  <Input placeholder="/email" />
                </Form.Item>
                <Form.Item label="显示名称字段位置" name="ticketResultDisplayNamePointer">
                  <Input placeholder="/name" />
                </Form.Item>
              </AdvancedConfig>
            </section>
            <Form.Item
              name="autoProvisionGeneralUser"
              valuePropName="checked"
              label="自动创建普通用户"
              tooltip={fieldHelp('单点登录和外部单次票据共用此设置。', '自动创建普通用户')}
            >
              <Switch checkedChildren="自动创建" unCheckedChildren="仅待绑定" />
            </Form.Item>
            <Space wrap>
              <Button
                icon={<LockOutlined />}
                loading={testing}
                disabled={!oidcEnabled}
                onClick={() => void testConnection()}
              >
                测试单点登录
              </Button>
              <Button type="primary" htmlType="submit" icon={<SaveOutlined />} loading={saving}>保存配置</Button>
              {config.enabled && <a href="/api/v1/unified-auth/oidc/start">使用统一用户登录</a>}
            </Space>
          </Form>
        </Card>
        </Col>

        <Col className="unified-users-page__column" span={13}>
        <Card
          className="unified-users-page__card unified-users-page__card--mapping"
          title={<>外部身份绑定<HelpHint topic="绑定角色">角色取自绑定的本地用户。</HelpHint></>}
          loading={loading}
        >
          {mappingRefreshError && (
            <Alert
              className="mb-3"
              type="error"
              showIcon
              message="外部身份列表刷新失败，已保留上次的列表。"
              action={<Button size="small" loading={mappingRefreshing || loading}
                onClick={() => void refreshMappings()}>重试</Button>}
            />
          )}
          <Table<UnifiedAuthIdentity>
            rowKey="identityId"
            className="st-list-table"
            dataSource={identities.slice((visibleIdentityPage - 1) * identityPageSize, visibleIdentityPage * identityPageSize)}
            pagination={false}
            scroll={{ x: '100%', y: '100%' }}
            size="middle"
            tableLayout="fixed"
            columns={[
              {
                title: '外部身份',
                width: '28%',
                dataIndex: 'displayName',
                render: (_value, identity) => (
                  <div className="unified-users-page__identity">
                    <CatalogText text={identityName(identity)} />
                    <Popover trigger="click" title="外部身份资料" content={<Space direction="vertical" size={4}>
                      <Typography.Text>签发方 {identity.issuer}</Typography.Text>
                      {identity.email && <Typography.Text>邮箱 {identity.email}</Typography.Text>}
                      <Typography.Text copyable={{ text: identity.subject }}>sub: {identity.subject}</Typography.Text>
                    </Space>}>
                      <Button type="text" icon={<InfoCircleOutlined />} aria-label={`查看 ${identityName(identity)} 的外部身份资料`} />
                    </Popover>
                  </div>
                ),
              },
              {
                title: '角色', width: 96, className: 'unified-users-page__role-cell',
                render: (_value, identity) => statusTag(identity),
              },
              {
                title: '本地用户',
                width: '34%',
                render: (_value, identity) => identity.localUserId ? (
                  <div className="unified-users-page__identity">
                    <CatalogText text={identity.localUserName || `用户 ${identity.localUserId}`} />
                    <Button size="small" danger disabled={mappingRefreshing || mappingRefreshError}
                      loading={binding === identity.identityId}
                      onClick={() => requestMapping({ type: 'unbind', identity })}>解除绑定</Button>
                  </div>
                ) : (
                  <Select
                    aria-label={`绑定 ${identityName(identity)}`}
                    style={{ width: '100%' }}
                    value={null}
                    placeholder="选择本地用户"
                    showSearch
                    optionFilterProp="label"
                    disabled={mappingRefreshing || mappingRefreshError}
                    loading={binding === identity.identityId}
                    onChange={(value: number) => {
                      const user = users.find((candidate) => candidate.id === value);
                      if (user) requestMapping({ type: 'bind', identity, user });
                    }}
                    options={users.map((user) => ({
                      value: user.id,
                      label: `${user.userName}（${userRole(user.userType)}）`,
                    }))}
                  />
                ),
              },
              { title: '最近验证', dataIndex: 'lastObservedAt',
                render: (value) => <CatalogText text={value || '-'} /> },
            ]}
          />
          <StandardPagination current={visibleIdentityPage} pageSize={identityPageSize} total={identities.length}
            onChange={(page, size) => { setIdentityPage(page); setIdentityPageSize(size); }} />
        </Card>
        </Col>
      </Row>
      <Modal
        title={mappingAction?.type === 'unbind' ? '确认解除绑定' : '确认绑定外部身份'}
        open={mappingOpen}
        onCancel={() => { if (binding == null) setMappingOpen(false); }}
        afterClose={() => { if (!mappingOpen) setMappingAction(undefined); }}
        onOk={() => void confirmMapping()}
        okText={mappingConfirmText}
        cancelText="取消"
        maskClosable={false}
        okButtonProps={{
          'aria-label': mappingConfirmText,
          danger: mappingAction?.type === 'unbind',
          disabled: binding != null,
          loading: binding == null ? false : { delay: 150 },
        }}
        cancelButtonProps={{ disabled: binding != null }}
      >
        {mappingAction && (
          <Space direction="vertical" size={8}>
            <Typography.Text>外部身份：{identityName(mappingAction.identity)}（{mappingAction.identity.subject}）</Typography.Text>
            <Typography.Text>
              本地账号：{targetAccount}（{userRole(mappingAction.type === 'bind' ? mappingAction.user.userType : mappingAction.identity.localUserType)}）
            </Typography.Text>
            <Typography.Text type="secondary">
              {mappingAction.type === 'bind'
                ? '绑定后，该外部身份将使用此本地账号登录，并获得该账号的角色权限。'
                : '解除后，该外部身份不能再使用当前本地账号登录。'}
            </Typography.Text>
            {mappingError && <Alert type="error" showIcon message={mappingError} />}
          </Space>
        )}
      </Modal>
    </PageContainer>
  );
};

export default UnifiedUsersPage;
