import {
  CloudDownloadOutlined,
  CloudUploadOutlined,
  DeleteOutlined,
  CopyOutlined,
  MoreOutlined,
  PauseCircleOutlined,
  PlayCircleOutlined,
  StopOutlined,
  SyncOutlined,
} from "@ant-design/icons";
import { Button, Dropdown } from "antd";
import React from "react";

interface BottomActionBarProps {
  selectedCount: number;
  disabled: boolean;
  onCreate: () => void;
  onOnline: () => void;
  onOffline: () => void;
  onStart: () => void;
  onTerminate: () => void;
  onPause: () => void;
  onResume: () => void;
  onDelete?: () => void;
  onlineDisabled?: boolean;
  offlineDisabled?: boolean;
  startDisabled?: boolean;
  terminateDisabled?: boolean;
  pauseDisabled?: boolean;
  resumeDisabled?: boolean;
  onlineTooltip?: string;
  offlineTooltip?: string;
  startTooltip?: string;
  terminateTooltip?: string;
  pauseTooltip?: string;
  resumeTooltip?: string;
  deleteDisabled?: boolean;
  deleteTooltip?: string;
}

const BottomActionBar: React.FC<BottomActionBarProps> = ({
  selectedCount,
  disabled,
  onCreate,
  onOnline,
  onOffline,
  onStart,
  onTerminate,
  onPause,
  onResume,
  onDelete,
  onlineTooltip,
  onlineDisabled = false,
  offlineTooltip,
  offlineDisabled = false,
  startDisabled = false,
  terminateDisabled = false,
  pauseTooltip,
  pauseDisabled = false,
  resumeTooltip,
  resumeDisabled = false,
  startTooltip,
  terminateTooltip,
  deleteTooltip,
  deleteDisabled = false,
}) => {
  const defaultDisabledTooltip = selectedCount <= 0 ? "请先选择任务" : undefined;
  const withDefault = (value?: string) => value || defaultDisabledTooltip;

  if (selectedCount <= 0) return null;

  const moreItems = [
    { key: "online", title: onlineTooltip, label: "上线", icon: <CloudUploadOutlined />, disabled: disabled || onlineDisabled, onClick: onOnline },
    { key: "offline", title: offlineTooltip, label: "下线", icon: <CloudDownloadOutlined />, disabled: disabled || offlineDisabled, onClick: onOffline },
    { key: "pause", title: pauseTooltip, label: "暂停并保存检查点", icon: <PauseCircleOutlined />, disabled: disabled || pauseDisabled, onClick: onPause },
    { key: "resume", title: resumeTooltip, label: "从检查点恢复", icon: <SyncOutlined />, disabled: disabled || resumeDisabled, onClick: onResume },
    ...(onDelete ? [{ type: "divider" as const }, { key: "delete", title: deleteTooltip, label: "删除", icon: <DeleteOutlined />, danger: true, disabled: disabled || deleteDisabled, onClick: onDelete }] : []),
  ];

  return (
    <div className="stream-link-bottom-bar">
      <div className="stream-link-bottom-bar__content">
        <div className="stream-link-bottom-bar__selection" aria-live="polite">
          已选择 <strong>{selectedCount}</strong> 条
        </div>

        <div className="stream-link-bottom-bar__actions">
        <span title={defaultDisabledTooltip}>
          <Button size="small" disabled={disabled} onClick={onCreate} icon={<CopyOutlined />} className="stream-link-bottom-action-button">
            批量创建
          </Button>
        </span>

        <span title={withDefault(startTooltip)}>
          <Button type="primary" size="small" disabled={disabled || startDisabled} onClick={onStart} icon={<PlayCircleOutlined />} className="stream-link-bottom-action-button stream-link-bottom-action-button--primary">
            启动
          </Button>
        </span>

        <span title={withDefault(terminateTooltip)}>
          <Button danger size="small" disabled={disabled || terminateDisabled} onClick={onTerminate} icon={<StopOutlined />} className="stream-link-bottom-action-button stream-link-bottom-action-button--danger">
            终止
          </Button>
        </span>

        <Dropdown trigger={["click"]} menu={{ items: moreItems }}>
          <Button title="更多批量操作" size="small" icon={<MoreOutlined />} className="stream-link-bottom-action-button">更多操作</Button>
        </Dropdown>
        </div>
      </div>
    </div>
  );
};

export default BottomActionBar;
