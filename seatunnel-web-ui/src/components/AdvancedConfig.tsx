import { RightOutlined } from '@ant-design/icons';
import { Collapse } from 'antd';
import React, { type ReactNode } from 'react';

interface AdvancedConfigProps {
  children: ReactNode;
  label?: string;
  className?: string;
  open?: boolean;
  disabled?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export default function AdvancedConfig({
  children, label = '高级配置', className, open, disabled, onOpenChange,
}: AdvancedConfigProps) {
  return (
    <Collapse
      size="small"
      className={className}
      expandIcon={({ isActive }) => <RightOutlined aria-hidden="true" rotate={isActive ? 90 : 0} />}
      activeKey={open === undefined ? undefined : open ? ['advanced'] : []}
      onChange={onOpenChange ? (keys) => onOpenChange(keys.includes('advanced')) : undefined}
      items={[{
        key: 'advanced',
        label,
        collapsible: disabled ? 'disabled' : undefined,
        // 折叠只改可见性，Form.Item 必须始终注册，保证默认值、校验和提交语义不变。
        forceRender: true,
        children,
      }]}
    />
  );
}
