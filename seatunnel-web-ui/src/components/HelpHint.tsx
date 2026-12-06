import { QuestionCircleOutlined } from '@ant-design/icons';
import { Popover, Tooltip, theme } from 'antd';
import type { FormItemProps, TooltipProps } from 'antd';
import React, { forwardRef, useState } from 'react';
import type { HTMLAttributes, ReactNode } from 'react';

const trigger: TooltipProps['trigger'] = ['hover', 'focus'];
const contentStyle = { fontSize: 14, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } as const;
const tooltipStyles: TooltipProps['styles'] = { root: { maxWidth: 360 }, body: contentStyle };

interface HintIconProps extends HTMLAttributes<HTMLSpanElement> {
  topic: string;
}

const HintIcon = forwardRef<HTMLSpanElement, HintIconProps>(({ topic, style, ...props }, ref) => {
  const { token } = theme.useToken();
  // Ant Design clones Form.Item's tooltip icon with tabIndex=null. Keep the
  // actual trigger in the tab order without nesting a second labelable control.
  return (
    <span {...props} ref={ref} tabIndex={0} role="img" aria-label={`查看${topic}说明`}
      style={{ display: 'inline-flex', marginInlineStart: 6, color: token.colorTextSecondary,
        cursor: 'help', fontSize: 14, verticalAlign: 'middle', borderRadius: 2, ...style }}>
      <QuestionCircleOutlined aria-hidden="true" />
    </span>
  );
});
HintIcon.displayName = 'HintIcon';

const dismissNativeFieldHelp: React.KeyboardEventHandler<HTMLSpanElement> = (event) => {
  if (event.key !== 'Escape' || !event.currentTarget.hasAttribute('aria-describedby')) return;
  // Native Form.Item responds to the trigger's blur event. Notify it without
  // moving focus or letting Escape dismiss the enclosing form and discard input.
  event.preventDefault();
  event.stopPropagation();
  event.currentTarget.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
};

/** Native Ant Design field tooltip, with the same focusable icon as section help. */
export function fieldHelp(title: ReactNode, topic: string): FormItemProps['tooltip'] {
  if (!title) return undefined;
  return { title, icon: <HintIcon topic={topic} onKeyDown={dismissNativeFieldHelp} />, trigger, styles: tooltipStyles, destroyOnHidden: true };
}

export default function HelpHint({ topic, children }: { topic: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  if (!children) return null;

  const anchor = <HintIcon topic={topic} onKeyDown={(event) => {
    if (event.key === 'Escape' && open) {
      event.stopPropagation();
      setOpen(false);
    }
  }} />;
  const props = { trigger, open, onOpenChange: setOpen, destroyOnHidden: true };
  return typeof children === 'string' && Array.from(children).length <= 60 ? (
    <Tooltip {...props} title={children} styles={tooltipStyles}>{anchor}</Tooltip>
  ) : (
    <Popover {...props} content={<div style={contentStyle}>{children}</div>} styles={{ root: { maxWidth: 360 } }}>
      {anchor}
    </Popover>
  );
}
