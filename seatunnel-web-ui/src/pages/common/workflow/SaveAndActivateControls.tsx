import { Button, Space } from 'antd';
import { Save } from 'lucide-react';
import useSaveAndActivate from '../hooks/useSaveAndActivate';

type ButtonProps = {
  buttonClassName?: string;
  disabled?: boolean;
};

type Props = Parameters<typeof useSaveAndActivate>[0] & ButtonProps;

export default function SaveAndActivateControls({ buttonClassName, disabled, ...actions }: Props) {
  const state = useSaveAndActivate(actions);
  return <SaveAndActivateButtons state={state} buttonClassName={buttonClassName} disabled={disabled} />;
}

export function SaveAndActivateButtons({ state, buttonClassName, disabled }: ButtonProps & {
  state: ReturnType<typeof useSaveAndActivate>;
}) {
  const { submit, busy, saving, canSave, failureText, activateLabel } = state;
  return (
    <Space size={8} wrap>
      <Button
        className={buttonClassName}
        icon={<Save size={15} />}
        onClick={() => void submit(false)}
        disabled={disabled || busy || !canSave}
        loading={saving}
      >
        保存配置
      </Button>
      <Button type="primary" onClick={() => void submit(true)} disabled={disabled || busy} loading={busy && !saving}>
        {activateLabel}
      </Button>
      {failureText && <span role="alert" className="text-sm text-[color:var(--ant-color-error,#ff4d4f)]">{failureText}</span>}
    </Space>
  );
}
