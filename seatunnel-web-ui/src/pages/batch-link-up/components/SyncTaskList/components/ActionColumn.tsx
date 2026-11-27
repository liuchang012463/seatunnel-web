import {
  CloudDownloadOutlined,
  CloudUploadOutlined,
  DeleteOutlined,
  DownOutlined,
  EditOutlined,
  EyeOutlined,
  FileSearchOutlined,
  PauseCircleOutlined,
  PlayCircleOutlined,
} from "@ant-design/icons";
import { history, useIntl } from "@umijs/max";
import { taskDefinitionPath } from "@/pages/common/workflow/TaskDefinitionView";
import { App, Dropdown, Popconfirm, Space } from "antd";
import { useRef, useState } from "react";
import {
  seatunnelJobDefinitionApi,
  seatunnelJobExecuteApi,
} from "../../../api";
import TaskViewModal from "../../../TaskViewModal";
import RunLogDrawer from "./RunLogDrawer";

interface ActionColumnProps {
  record: any;
  taskKind?: "批量同步" | "文件同步" | "文件导入";
  cbk: () => void;
  goDetail: (value: any, item: any) => void;
}

const actionBaseClass =
  "inline-flex h-8 min-w-[64px] items-center justify-center gap-1.5 border px-2.5 text-base font-medium transition-all duration-150";

/* 动作按钮配色走 SyncTaskList/index.less 的令牌类，深浅主题自适应 */
const primaryActionClass = `${actionBaseClass} sync-action-btn is-primary`;

const dangerActionClass = `${actionBaseClass} sync-action-btn is-danger`;

const secondaryActionClass = `${actionBaseClass} sync-action-btn is-secondary`;

const disabledActionClass = `${actionBaseClass} sync-action-btn is-disabled`;

const moreActionClass =
  "inline-flex h-8 min-w-[64px] items-center justify-center gap-1 border px-2 text-base font-medium transition-all duration-150 sync-action-btn is-secondary";

const isReleaseOnline = (releaseState?: string | number) => {
  return releaseState === "ONLINE" || releaseState === 1;
};

const ENGINE_ACTIVE_STATUS_SET = new Set([
  "INITIALIZING",
  "CREATED",
  "PENDING",
  "SCHEDULED",
  "RUNNING",
  "FAILING",
  "DOING_SAVEPOINT",
  "CANCELING",
]);
const EXECUTION_BLOCKING_STATUS_SET = new Set([
  ...ENGINE_ACTIVE_STATUS_SET,
  "STARTING",
]);

const ActionColumn: React.FC<ActionColumnProps> = ({
  record,
  taskKind = "批量同步",
  cbk,
  goDetail,
}) => {
  const intl = useIntl();
  const { message, modal } = App.useApp();

  const ref = useRef<any>(null);

  const [runOpen, setRunOpen] = useState(false);
  const [runLoading, setRunLoading] = useState(false);

  const isOnline = isReleaseOnline(record?.releaseState);
  const [logOpen, setLogOpen] = useState(false);
  const jobStatus = String(record?.lastJobStatus || "").toUpperCase();
  const isEngineActive = ENGINE_ACTIVE_STATUS_SET.has(jobStatus);
  const isBusy = EXECUTION_BLOCKING_STATUS_SET.has(jobStatus);
  const hasSchedule = taskKind !== "文件导入"
    && (record?.executionMode ?? (record?.cronExpression ? "AUTO" : "MANUAL")) === "AUTO";
  const canRun = isOnline && !isBusy;

  const getBusyMessage = () => "任务正在运行中，请稍后再操作";
  const getRunBlockedMessage = () =>
    isOnline ? getBusyMessage() : "请先上线任务，再执行启动操作";

  /**
   * 上线后不能编辑和删除。
   * 运行中一般也不允许编辑和删除。
   */
  const canEdit = !isOnline && !isBusy;
  const canDelete = !isOnline && !isBusy;

  const stopPropagation = (event: React.MouseEvent<HTMLElement>) => {
    event.stopPropagation();
  };

  const handleStop = () => {
    const instanceId = record?.instanceId;

    if (instanceId === undefined || instanceId === null) {
      message.error("任务实例 ID 不存在");
      return;
    }

    seatunnelJobExecuteApi.pause(instanceId).then((data) => {
      if (data?.code === 0) {
        message.success("终止请求已提交，正在确认 Engine 状态");
        cbk();
      } else {
        message.error(data?.msg || "终止失败");
        cbk();
      }
    });
  };

  const handleOnline = async () => {
    if (!record?.id) {
      message.error("任务定义ID 不存在");
      return;
    }

    const response = await seatunnelJobDefinitionApi.online(record.id);

    if (response?.code === 0) {
      message.success("上线成功");
      cbk();
      return;
    }

    message.error(response?.msg || response?.message || "上线失败");
  };

  const handleOffline = async () => {
    if (isBusy) {
      message.warning(getBusyMessage());
      return;
    }

    if (!record?.id) {
      message.error("任务定义ID 不存在");
      return;
    }

    const response = await seatunnelJobDefinitionApi.offline(record.id);

    if (response?.code === 0) {
      message.success("下线成功");
      cbk();
      return;
    }

    message.error(response?.msg || response?.message || "下线失败");
  };

  const doDeleteTask = async (id: string | number) => {
    const response: any = await seatunnelJobDefinitionApi.delete(String(id));

    if (response?.code === 0) {
      message.success(response?.msg || "删除成功");
      cbk();
    } else {
      message.error(response?.msg || response?.message || "删除失败");
    }
  };

  const handleDeleteTask = async () => {
    if (!canDelete) {
      if (isOnline) {
        message.warning("任务已上线，请先下线后再删除");
        return;
      }

      if (isBusy) {
        message.warning(getBusyMessage());
        return;
      }
    }

    modal.confirm({
      title: intl.formatMessage({
        id: "pages.job.action.delete.confirmTitle",
        defaultMessage: "Confirm delete?",
      }),
      centered: true,
      content: (
        <span>
          {intl.formatMessage(
            {
              id: "pages.job.action.delete.confirmContent",
              defaultMessage:
                "Are you sure you want to delete the task [{name}]?",
            },
            {
              name: <span style={{ color: "orange" }}>{record?.jobName}</span>,
            }
          )}
          <br />
        </span>
      ),
      okText: intl.formatMessage({
        id: "pages.job.action.delete.okText",
        defaultMessage: "Delete",
      }),
      okType: "primary",
      okButtonProps: {
        size: "small",
        danger: true,
      },
      cancelButtonProps: {
        size: "small",
      },
      maskClosable: true,
      onOk() {
        if (record?.id) {
          doDeleteTask(record.id);
        } else {
          message.error(
            intl.formatMessage({
              id: "pages.job.message.idNotExist",
              defaultMessage: "id is not exist",
            })
          );
        }
      },
    });
  };

  const handleEdit = () => {
    if (!canEdit) {
      if (isOnline) {
        message.warning("任务已上线，请先下线后再编辑");
        return;
      }

      if (isBusy) {
        message.warning(getBusyMessage());
        return;
      }
    }

    if (!record?.id) {
      message.error("任务定义ID 不存在");
      return;
    }

    // 配置页负责读取并呈现权限、状态变化或可重试的加载错误。
    goDetail(record.id, record);
  };

  const handleMenuClick = (info: any) => {
    info.domEvent.stopPropagation();

    if (info.key === "definition" && record?.id) {
      const list = taskKind === "文件同步" ? "file-transfer" : taskKind === "文件导入" ? "file-ingest" : "batch-link-up";
      history.push(taskDefinitionPath("BATCH", record.id, list));
      return;
    }

    if (info?.key === "view") {
      ref.current?.onOpen(true, record, cbk);
      return;
    }

    if (info?.key === "edit") {
      handleEdit();
      return;
    }

    if (info?.key === "log") {
      setLogOpen(true);
      return;
    }

    if (info?.key === "delete") {
      handleDeleteTask();
    }
  };

  const yesText = intl.formatMessage({
    id: "pages.common.yes",
    defaultMessage: "Yes",
  });

  const noText = intl.formatMessage({
    id: "pages.common.no",
    defaultMessage: "No",
  });

  const menuItems = [
    {
      key: "view",
      icon: <EyeOutlined />,
      label: <span style={{ fontWeight: 500 }}>运行历史</span>,
    },
    ...(isOnline && record?.id ? [{ key: "definition", icon: <EyeOutlined />, label: "查看配置" }] : []),
    {
      key: "edit",
      icon: <EditOutlined />,
      label: (
        <span style={{ fontWeight: 500 }}>
          编辑配置{canEdit ? "" : `（${isBusy ? getBusyMessage() : "请先下线任务"}）`}
        </span>
      ),
      disabled: !canEdit,
    },
    {
      key: "log",
      icon: <FileSearchOutlined />,
      label: <span style={{ fontWeight: 500 }}>查看日志</span>,
      // disabled: !canEdit,
    },
    {
      type: "divider" as const,
    },
    {
      key: "delete",
      icon: <DeleteOutlined />,
      label: (
        <span style={{ fontWeight: 500 }}>
          删除任务
          {!canDelete
            ? `（${isBusy ? getBusyMessage() : "请先下线任务"}）`
            : ""}
        </span>
      ),
      danger: true,
      disabled: !canDelete,
    },
  ];

  const primaryAction = isEngineActive ? (
    <Popconfirm
      title={intl.formatMessage({
        id: "pages.job.action.stop.title",
        defaultMessage: "Terminate Task",
      })}
      description={
        <div style={{ marginRight: 12 }}>
          {intl.formatMessage({
            id: "pages.job.action.stop.desc",
            defaultMessage: "Are you sure to terminate this job?",
          })}
        </div>
      }
      okText={yesText}
      cancelText={noText}
      onConfirm={handleStop}
    >
      <button
        type="button"
        className={dangerActionClass}
        aria-label={`终止任务 ${record?.jobName || ""}`}
        onClick={stopPropagation}
      >
        <PauseCircleOutlined />
        终止
      </button>
    </Popconfirm>
  ) : isBusy ? (
    <button
      type="button"
      disabled
      className={disabledActionClass}
      aria-label={`任务运行中 ${record?.jobName || ""}`}
      title={getBusyMessage()}
    >
      运行中
    </button>
  ) : (
    <Popconfirm
      title={intl.formatMessage({
        id: "pages.job.action.run.title",
        defaultMessage: "Run Task",
      })}
      open={canRun ? runOpen : false}
      onOpenChange={(open) => {
        if (!canRun) {
          message.warning(getRunBlockedMessage());
          return;
        }

        if (!runLoading) {
          setRunOpen(open);
        }
      }}
      okButtonProps={{ loading: runLoading }}
      description={
        <div style={{ marginRight: 12 }}>
          确认立即运行一次此{taskKind}任务吗？
        </div>
      }
      okText={yesText}
      cancelText={noText}
      onConfirm={async () => {
        if (!canRun) {
          message.warning(getRunBlockedMessage());
          return;
        }

        try {
          setRunLoading(true);

          const data = await seatunnelJobExecuteApi.execute(record?.id);

          if (data?.code === 0) {
            message.success("任务已进入提交队列");
            cbk();
            setRunOpen(false);
          } else {
            message.error(data?.msg || "启动失败");
          }
        } finally {
          setRunLoading(false);
        }
      }}
    >
      <button
        type="button"
        disabled={!canRun}
        className={canRun ? primaryActionClass : disabledActionClass}
        aria-label={`启动任务 ${record?.jobName || ""}`}
        onClick={(event) => {
          event.stopPropagation();

          if (!canRun) {
            message.warning(getRunBlockedMessage());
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
      description={
        <div style={{ marginRight: 12 }}>
          {hasSchedule
            ? `此${taskKind}任务下线后将暂停调度。确认下线吗？`
            : `此${taskKind}任务下线后暂不能手动运行。确认下线吗？`}
        </div>
      }
      okText="确认"
      cancelText="取消"
      onConfirm={handleOffline}
    >
      <button
        type="button"
        disabled={isBusy}
        className={secondaryActionClass}
        aria-label={`下线任务 ${record?.jobName || ""}`}
        onClick={stopPropagation}
      >
        <CloudDownloadOutlined />
        下线
      </button>
    </Popconfirm>
  ) : (
    <Popconfirm
      title="任务上线"
      description={
        <div style={{ marginRight: 12 }}>
          {hasSchedule
            ? `此${taskKind}任务上线后将按已配置的计划运行。确认上线吗？`
            : `此${taskKind}任务上线后可以手动运行，不会自动启动。确认上线吗？`}
        </div>
      }
      okText="确认"
      cancelText="取消"
      onConfirm={handleOnline}
    >
      <button
        type="button"
        className={secondaryActionClass}
        aria-label={`上线任务 ${record?.jobName || ""}`}
        onClick={stopPropagation}
      >
        <CloudUploadOutlined />
        上线
      </button>
    </Popconfirm>
  );

  return (
    <>
      <Space size={8} className="sync-task-row-actions">
        {primaryAction}
        {releaseAction}
        <Dropdown
          trigger={["click"]}
          menu={{
            items: menuItems,
            onClick: handleMenuClick,
          }}
          placement="bottomLeft"
        >
          <button
            type="button"
            className={moreActionClass}
            aria-haspopup="menu"
            aria-label={`更多任务操作 ${record?.jobName || ""}`}
            onClick={stopPropagation}
          >
            更多
            <DownOutlined style={{ fontSize: 14 }} />
          </button>
        </Dropdown>
      </Space>

      <TaskViewModal ref={ref} />
      <RunLogDrawer
        open={logOpen}
        jobMode="BATCH"
        instanceId={record?.instanceId}
        instanceStatus={record?.jobStatus || record?.lastJobStatus}
        onClose={() => setLogOpen(false)}
        jobName={record?.jobName}
      />
    </>
  );
};

export default ActionColumn;
