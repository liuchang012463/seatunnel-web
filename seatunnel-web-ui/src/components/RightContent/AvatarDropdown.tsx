import { DownOutlined, LogoutOutlined, UserOutlined } from '@ant-design/icons';
import { useModel } from '@umijs/max';
import { App, Button, Dropdown, Space, Tag } from 'antd';
import { useState } from 'react';
import HttpUtils from '@/utils/HttpUtils';

export const AvatarDropdown = () => {
  const { initialState, setInitialState } = useModel('@@initialState');
  const { message } = App.useApp();
  const [signingOut, setSigningOut] = useState(false);
  const currentUser = initialState?.currentUser;
  const isDevBypass = initialState?.authenticationMode === 'DEV_BYPASS';

  if (!currentUser?.userid) return null;

  const signOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      const response = await HttpUtils.post<boolean>('/api/v1/signOut', undefined, {
        skipErrorHandler: true,
      });
      if (response?.code !== 0) throw new Error('服务端未确认退出');
    } catch (error) {
      console.warn('[account] 退出登录请求失败', error instanceof Error ? error.name : 'UnknownError');
      void message.error('退出登录失败，请稍后重试');
      setSigningOut(false);
      return;
    }
    // 会话 Cookie 为 HttpOnly，由服务端失效。清空前端账号状态并重新载入登录页。
    setInitialState((previous) => ({ ...previous, currentUser: undefined, oidcNotice: undefined }));
    window.location.replace('/login');
  };

  const isAdmin = currentUser.access === 'admin';
  const identity = (
    <Space size={8}>
      <span>{currentUser.name || currentUser.userid}</span>
      <Tag color={isAdmin ? 'blue' : 'default'} style={{ marginInlineEnd: 0 }}>
        {isAdmin ? '管理员' : '普通用户'}
      </Tag>
    </Space>
  );

  if (isDevBypass) {
    return <Space size={8}><UserOutlined aria-hidden />{identity}<span>免登录</span></Space>;
  }

  return (
    <Dropdown
      trigger={['click']}
      placement="bottomRight"
      menu={{
        items: [{ key: 'logout', label: '退出登录', icon: <LogoutOutlined />, disabled: signingOut }],
        onClick: () => void signOut(),
      }}
    >
      <Button type="text" icon={<UserOutlined />} loading={signingOut} aria-label="打开账号菜单">
        {identity}
        <DownOutlined aria-hidden />
      </Button>
    </Dropdown>
  );
};
