import {
  CloudDownloadOutlined,
  CloudUploadOutlined,
  DeleteOutlined,
  DashboardOutlined,
  DownOutlined,
  EditOutlined,
  EyeOutlined,
  FileSearchOutlined,
  PauseCircleOutlined,
  PlayCircleOutlined,
  SaveOutlined,
  SyncOutlined,
} from "@ant-design/icons";
import { App, Dropdown, Popconfirm, Space } from "antd";
import { history } from "@umijs/max";
import React, { useState } from "react";

import { isRunningLikeStatus } from "@/pages/common/utils/jobStatus";
import { taskDefinitionPath } from "@/pages/common/workflow/TaskDefinitionView";

export interface StreamingJobDefinitionVO {
  id: string | number;
  jobName?: string;
  jobDesc?: string;
  mode?: string;
  jobType?: string;
  clientId?: string | number;
  jobVersion?: number;
  releaseState?: "ONLINE" | "OFFLINE" | string | number;
  lastJobStatus?: string;
  lastErrorMessage?: string;
  instanceId?: string | number;
  engineJobId?: string | number;
  sourceType?: string;
  sinkType?: string;
  sourceTable?: string;
  sinkTable?: string;
  sourceDatasourceId?: string | number;
  sinkDatasourceId?: string | number;
  sourceDatasourceName?: string;
  sinkDatasourceName?: string;
  createTime?: string;
  updateTime?: string;
  checkpointConfig?: string;
  checkpointPath?: string;
  savepointPath?: string;
}

interface RealtimeTaskActionColumnProps {
  record: StreamingJobDefinitionVO;

  onView?: (record: StreamingJobDefinitionVO) => void;
  onDetail?: (record: StreamingJobDefinitionVO) => void;
  onEdit?: (record: StreamingJobDefinitionVO) => void;
  onRun?: (record: StreamingJobDefinitionVO) => Promise<void> | void;
  onStop?: (record: StreamingJobDefinitionVO) => Promise<void> | void;
  onStopWithSavepoint?: (
    record: StreamingJobDefinitionVO
  ) => Promise<void> | void;
  onResumeFromSavepoint?: (
    record: StreamingJobDefinitionVO
  ) => Promise<void> | void;
  onOnline?: (record: StreamingJobDefinitionVO) => Promise<void> | void;
  onOffline?: (record: StreamingJobDefinitionVO) => Promise<void> | void;
  onDelete?: (record: StreamingJobDefinitionVO) => Promise<void> | void;
  onLog?: (record: StreamingJobDefinitionVO) => void;
  onCheckpoint?: (record: StreamingJobDefinitionVO) => void;
}

const actionBaseClass =
  "inline-flex h-8 min-w-[64px] items-center justify-center whitespace-nowrap border text-base font-medium transition-all duration-150";

/* 动作按钮配色与批量/文件同步共用 SyncTaskList 的令牌类 */
const actionButtonClass = `${actionBaseClass} gap-1.5 px-2.5`;

const primaryActionClass = `${actionButtonClass} sync-action-btn is-primary`;

const dangerActionClass = `${actionButtonClass} sync-action-btn is-danger`;

const secondaryActionClass = `${actionButtonClass} sync-action-btn is-secondary`;

const disabledActionClass = `${actionButtonClass} sync-action-btn is-disabled`;

const moreActionClass = `${actionBaseClass} gap-1 px-2 sync-action-btn is-secondary`;

const isReleaseOnline = (releaseState?: string | number) => {
  return releaseState === "ONLINE" || releaseState === 1;
};

/** 引擎侧仍处于提交/运行/过渡窗口时，启动与下线动作会与运行中的实例竞争。 */
const isRunningStatus = isRunningLikeStatus;

const RealtimeTaskActionColumn: React.FC<RealtimeTaskActionColumnProps> = ({
  record,
  onView,
  onDetail,
  onEdit,
  onRun,
  onStop,
  onStopWithSavepoint,
  onResumeFromSavepoint,
  onOnline,
  onOffline,
  onDelete,
  onLog,
  onCheckpoint,
}) => {
  const { message } = App.useApp();
  const [runOpen, setRunOpen] = useState(false);
  const [offlineOpen, setOfflineOpen] = useState(false);

  const [runLoading, setRunLoading] = useState(false);
  const [stopLoading, setStopLoading] = useState(false);
  const [onlineLoading, setOnlineLoading] = useState(false);
  const [offlineLoading, setOfflineLoading] = useState(false);

  const isOnline = isReleaseOnline(record.releaseState);
  const isRunning = isRunningStatus(record.lastJobStatus);
  const hasInstance = !!record.instanceId;
  const hasSavepoint = !!record.savepointPath;

  const canRun = isOnline && !isRunning;
  const canOffline = isOnline && !isRunning;
  const canStopWithSavepoint = isRunning && hasInstance;
  const canResumeFromSavepoint =
    isOnline && !isRunning && hasInstance && hasSavepoint;

  const disableEditOrDelete = isOnline || isRunning;

  const stopPropagation = (event: React.MouseEvent<HTMLElement>) => {
    event.stopPropagation();
  };

  const handleRun = async () => {
    if (!canRun) {
      if (!isOnline) {
        message.warning("请先上线任务，再执行启动操作");
      }

      if (isRunning) {
        message.warning("任务正在运行中");
      }

      return;
    }

    try {
      setRunLoading(true);
      await onRun?.(record);
      setRunOpen(false);
    } finally {
      setRunLoading(false);
    }
  };

  const handleStop = async () => {
    try {
      setStopLoading(true);
      await onStop?.(record);
    } finally {
      setStopLoading(false);
    }
  };

  const handleOnline = async () => {
    try {
      setOnlineLoading(true);
      await onOnline?.(record);
    } finally {
      setOnlineLoading(false);
    }
  };

  const handleOffline = async () => {
    if (!canOffline) {
      if (isRunning) {
        message.warning("任务正在运行中，请先终止任务后再下线");
      }

      return;
    }

    try {
      setOfflineLoading(true);
      await onOffline?.(record);
      setOfflineOpen(false);
    } finally {
      setOfflineLoading(false);
    }
  };

  const primaryAction = isRunning ? (
    <Popconfirm
      title="终止实时任务"
      description={
        <div className="mr-3">
          终止后当前运行实例会被停止，
          <br />
          确认终止该任务吗？
        </div>
      }
      okText="确认"
      cancelText="取消"
      okButtonProps={{
        danger: true,
        size: "small",
        loading: stopLoading,
      }}
      cancelButtonProps={{ size: "small" }}
      onConfirm={handleStop}
    >
      <button
        type="button"
        className={dangerActionClass}
        aria-label={`终止实时任务 ${record.jobName || ""}`}
        onClick={stopPropagation}
      >
        <PauseCircleOutlined />
        终止
      </button>
    </Popconfirm>
  ) : (
    <Popconfirm
      title="启动实时任务"
      open={canRun ? runOpen : false}
      onOpenChange={(open) => {
        if (!canRun) {
          message.warning("请先上线任务，再执行启动操作");
          return;
        }

        if (!runLoading) {
          setRunOpen(open);
        }
      }}
      description={
        <div className="mr-3">
          实时任务会持续运行，
          <br />
          确认立即启动此实时任务吗？
          {hasSavepoint ? (
            <>
              <br />
              <span>存在检查点：{record.savepointPath}</span>
            </>
          ) : null}
        </div>
      }
      okText="确认"
      cancelText="取消"
      okButtonProps={{
        size: "small",
        loading: runLoading,
      }}
      cancelButtonProps={{ size: "small" }}
      onConfirm={handleRun}
    >
      <button
        type="button"
        disabled={!canRun}
        className={canRun ? primaryActionClass : disabledActionClass}
        aria-label={`启动实时任务 ${record.jobName || ""}`}
        onClick={(event) => {
          event.stopPropagation();

          if (!canRun) {
            message.warning("请先上线任务，再执行启动操作");
          }
        }}
      >
        <PlayCircleOutlined />
        启动
      </button>
    </Popconfirm>
  );

  const releaseAction = isOnline ? (
    <Popconfirm
      title="任务下线"
      open={canOffline ? offlineOpen : false}
      onOpenChange={(open) => {
        if (!canOffline) {
          if (isRunning) {
            message.warning("任务正在运行中，请先终止任务后再下线");
          }

          return;
        }

        if (!offlineLoading) {
          setOfflineOpen(open);
        }
      }}
      description={
        <div className="mr-3">
          下线后暂不能启动此实时任务。确认下线吗？
        </div>
      }
      okText="确认"
      cancelText="取消"
      okButtonProps={{
        size: "small",
        loading: offlineLoading,
      }}
      cancelButtonProps={{ size: "small" }}
      onConfirm={handleOffline}
    >
      <button
        type="button"
        className={canOffline ? secondaryActionClass : disabledActionClass}
        aria-label={`下线实时任务 ${record.jobName || ""}`}
        aria-disabled={!canOffline}
        onClick={(event) => {
          event.stopPropagation();

          if (!canOffline && isRunning) {
            message.warning("任务正在运行中，请先终止任务后再下线");
          }
        }}
      >
        <CloudDownloadOutlined />
        下线
      </button>
    </Popconfirm>
  ) : (
    <Popconfirm
      title="任务上线"
      description={
        <div className="mr-3">
          上线后可以手动启动此实时任务，不会自动开始运行。确认上线吗？
        </div>
      }
      okText="确认"
      cancelText="取消"
      okButtonProps={{
        size: "small",
        loading: onlineLoading,
      }}
      cancelButtonProps={{ size: "small" }}
      onConfirm={handleOnline}
    >
      <button
        type="button"
        className={secondaryActionClass}
        aria-label={`上线实时任务 ${record.jobName || ""}`}
        onClick={stopPropagation}
      >
        <CloudUploadOutlined />
        上线
      </button>
    </Popconfirm>
  );

  return (
    <Space size={8} className="sync-task-row-actions whitespace-nowrap">
      {primaryAction}
      {releaseAction}

      <Dropdown
        trigger={["click"]}
        menu={{
          items: [
            ...(onView
              ? [
                  {
                    key: "monitor",
                    icon: <DashboardOutlined />,
                    label: hasInstance ? "实时监控" : "实时监控（暂无运行记录）",
                    disabled: !hasInstance,
                  },
                ]
              : []),
            {
              key: "view",
              icon: <EyeOutlined />,
              label: "查看详情",
            },
            ...(isOnline ? [{ key: "definition", icon: <EyeOutlined />, label: "查看配置" }] : []),
            {
              type: "divider" as const,
            },
            {
              key: "stopWithSavepoint",
              icon: <SaveOutlined />,
              label: canStopWithSavepoint
                ? "停止并保存检查点"
                : "停止并保存检查点（需运行中且有实例）",
              disabled: !canStopWithSavepoint,
            },
            {
              key: "resumeFromSavepoint",
              icon: <SyncOutlined />,
              label: canResumeFromSavepoint
                ? "从检查点恢复"
                : "从检查点恢复（需上线且存在检查点）",
              disabled: !canResumeFromSavepoint,
            },
            {
              type: "divider" as const,
            },
            {
              key: "log",
              icon: <FileSearchOutlined />,
              label: "查看日志",
            },
            {
              key: "checkpoint",
              icon: <SaveOutlined />,
              label: "查看检查点",
            },
            {
              type: "divider" as const,
            },
            {
              key: "edit",
              icon: <EditOutlined />,
              label: disableEditOrDelete
                ? `编辑配置（请先${isRunning ? "终止任务" : "下线任务"}）`
                : "编辑配置",
              disabled: disableEditOrDelete,
            },
            {
              key: "delete",
              icon: <DeleteOutlined />,
              label: disableEditOrDelete
                ? `删除任务（请先${isRunning ? "终止并下线任务" : "下线任务"}）`
                : "删除任务",
              danger: true,
              disabled: disableEditOrDelete,
            },
          ],
          onClick: async (info) => {
            info.domEvent.stopPropagation();

            if (info.key === "definition") {
              history.push(taskDefinitionPath("STREAMING", record.id, "stream-link-up"));
              return;
            }

            if (info.key === "monitor") {
              if (!hasInstance) {
                message.warning("暂无运行记录可监控");
                return;
              }
              onView?.(record);
              return;
            }

            if (info.key === "view") {
              onDetail?.(record);
              return;
            }

            if (info.key === "log") {
              onLog?.(record);
              return;
            }

            if (info.key === "checkpoint") {
              onCheckpoint?.(record);
              return;
            }

            if (info.key === "stopWithSavepoint") {
              if (!canStopWithSavepoint) {
                message.warning("只有运行中的任务才能保存检查点停止");
                return;
              }

              await onStopWithSavepoint?.(record);
              return;
            }

            if (info.key === "resumeFromSavepoint") {
              if (!canResumeFromSavepoint) {
                if (!isOnline) {
                  message.warning("请先上线任务，再执行检查点恢复");
                  return;
                }

                if (isRunning) {
                  message.warning("任务正在运行中，不能重复恢复");
                  return;
                }

                if (!hasSavepoint) {
                  message.warning("当前任务没有可恢复的检查点");
                  return;
                }

                return;
              }

              await onResumeFromSavepoint?.(record);
              return;
            }

            if (info.key === "edit") {
              if (disableEditOrDelete) {
                message.warning("任务已上线，请先下线后再编辑");
                return;
              }

              onEdit?.(record);
              return;
            }

            if (info.key === "delete") {
              if (disableEditOrDelete) {
                message.warning("任务已上线，请先下线后再删除");
                return;
              }

              onDelete?.(record);
            }
          },
        }}
        placement="bottomLeft"
      >
        <button
          type="button"
          className={moreActionClass}
          aria-label={`更多实时任务操作 ${record.jobName || ""}`}
          aria-haspopup="menu"
          onClick={stopPropagation}
        >
          更多
          <DownOutlined className="text-[14px]" />
        </button>
      </Dropdown>
    </Space>
  );
}

export default RealtimeTaskActionColumn;
