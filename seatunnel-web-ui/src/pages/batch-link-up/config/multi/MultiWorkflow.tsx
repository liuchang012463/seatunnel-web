import { seatunnelJobDefinitionApi } from '../../api';
import SaveAndActivateControls from '@/pages/common/workflow/SaveAndActivateControls';
import { ArrowLeftOutlined } from "@ant-design/icons";
import { Button, Form, Popover, Space, Tooltip } from "antd";
import { Blocks, Eye } from "lucide-react";
import React from "react";

import { WORKFLOW_BACK_BUTTON_CLASS } from "@/pages/common/workflow/backButtonClass";
import {
  EnvConfig,
} from "../../workflow/components/ScheduleConfigContent/types";
import CodeBlockWithCopy from "../../workflow/operator/CodeBlockWithCopy";
import RightConfigPanel from "../../workflow/RightConfigPanel";
import WholeSyncForm from "./components/MultiSyncForm";
import MultiWorkflowParamConfig, { advancedParameterNames } from "./components/MultiWorkflowParamConfig";
import ReferenceTablePanel from "./components/ReferenceTablePanel";
import TableTransferPanel from "./components/TableTransferPanel";
import { useMultiWorkflowState } from "./hooks/useMultiWorkflowState";
import { useResizablePanel } from "./hooks/useResizablePanel";
import { MultiWorkflowProps } from "./types";
import {
  markJobDefinitionDirty,
  normalizeJobDefinitionState,
} from "./jobDefinitionState";

type EnhancedMultiWorkflowProps = MultiWorkflowProps & {
  setParams: React.Dispatch<React.SetStateAction<any>>;
  envConfig: EnvConfig;
  setEnvConfig: React.Dispatch<React.SetStateAction<EnvConfig>>;
};

const isSameValue = (prev: any, next: any) => {
  try {
    return JSON.stringify(prev) === JSON.stringify(next);
  } catch {
    return prev === next;
  }
};

export default function MultiWorkflow({
  params,
  setParams,
  goBack,
  goPreviousStep,
  basicConfig,
  setBasicConfig,
  scheduleConfig,
  setScheduleConfig,
  envConfig,
  setEnvConfig,
}: EnhancedMultiWorkflowProps) {
  const [advancedOpen, setAdvancedOpen] = React.useState(false);
  const [form] = Form.useForm();

  const { rightWidth, handleResizeStart } = useResizablePanel(520);

  const {
    activeTab,
    setActiveTab,

    loading,
    sourceOption,
    targetOption,
    sourceType,
    targetType,
    sourceDatabaseOptions,
    targetDatabaseOptions,
    sourceSchemaOptions,
    targetSchemaOptions,
    sourceDatabase,
    targetDatabase,
    sourceSchemaName,
    targetSchemaName,
    databaseLoading,
    schemaLoading,
    tableData,
    readOnlyTables,
    multiTableList,
    setMultiTableList,
    matchMode,
    tableKeyword,

    previewOpen,
    setPreviewOpen,
    previewContent,
    previewLoading,


    handleSourceIdChange,
    handleTargetIdChange,
    handleSourceDatabaseChange,
    handleSourceSchemaChange,
    handleTargetDatabaseChange,
    handleTargetSchemaChange,
    handleMatchModeChange,
    handleKeywordChange,
    handleSave,
    handlePreview,
  } = useMultiWorkflowState({
    form,
    params,
    setParams,
    basicConfig,
    scheduleConfig,
    envConfig,
  } as any);

  const jobState = normalizeJobDefinitionState(params?.state);

  const publishStatusView = {
    UNPUBLISHED: {
      text: "配置未保存",
      tooltip: "当前配置尚未保存到任务定义",
      className: "st-workflow-save-status st-workflow-save-status--unsaved",
    },
    SYNCED: {
      text: "配置已保存",
      tooltip: "当前配置已保存到数据库",
      className: "st-workflow-save-status st-workflow-save-status--saved",
    },
    DIRTY: {
      text: "有未保存的修改",
      tooltip: "当前页面内容已变更，请先保存配置",
      className: "st-workflow-save-status st-workflow-save-status--changed",
    },
  }[jobState.editorSyncState];

  const markCurrentDefinitionDirty = () => {
    setParams((prev: any) => {
      return {
        ...prev,
        state: markJobDefinitionDirty(prev?.state),
      };
    });
  };

  const handleSourceIdChangeWithDirty = (...args: any[]) => {
    markCurrentDefinitionDirty();
    return (handleSourceIdChange as any)(...args);
  };

  const handleTargetIdChangeWithDirty = (...args: any[]) => {
    markCurrentDefinitionDirty();
    return (handleTargetIdChange as any)(...args);
  };

  const handleSourceDatabaseChangeWithDirty = (...args: any[]) => {
    markCurrentDefinitionDirty();
    return (handleSourceDatabaseChange as any)(...args);
  };

  const handleTargetDatabaseChangeWithDirty = (...args: any[]) => {
    markCurrentDefinitionDirty();
    return (handleTargetDatabaseChange as any)(...args);
  };

  const handleSourceSchemaChangeWithDirty = (...args: any[]) => {
    markCurrentDefinitionDirty();
    return (handleSourceSchemaChange as any)(...args);
  };

  const handleTargetSchemaChangeWithDirty = (...args: any[]) => {
    markCurrentDefinitionDirty();
    return (handleTargetSchemaChange as any)(...args);
  };

  const handleMatchModeChangeWithDirty = (...args: any[]) => {
    markCurrentDefinitionDirty();
    return (handleMatchModeChange as any)(...args);
  };

  const handleKeywordChangeWithDirty = (...args: any[]) => {
    markCurrentDefinitionDirty();
    return (handleKeywordChange as any)(...args);
  };

  const handleMultiTableListChange = (...args: any[]) => {
    markCurrentDefinitionDirty();
    return (setMultiTableList as any)(...args);
  };

  const handleBasicConfigChange: React.Dispatch<React.SetStateAction<any>> = (
    next
  ) => {
    setBasicConfig((prev: any) => {
      const nextValue = typeof next === "function" ? next(prev) : next;

      if (!isSameValue(prev, nextValue)) {
        markCurrentDefinitionDirty();
      }

      return nextValue;
    });
  };

  const handleScheduleConfigChange: React.Dispatch<React.SetStateAction<any>> = (
    next
  ) => {
    setScheduleConfig((prev: any) => {
      const nextValue = typeof next === "function" ? next(prev) : next;

      if (!isSameValue(prev, nextValue)) {
        markCurrentDefinitionDirty();
      }

      return nextValue;
    });
  };

  const handleEnvConfigChange: React.Dispatch<React.SetStateAction<EnvConfig>> = (
    next
  ) => {
    setEnvConfig((prev: EnvConfig) => {
      const nextValue = typeof next === "function" ? next(prev) : next;

      if (!isSameValue(prev, nextValue)) {
        markCurrentDefinitionDirty();
      }

      return nextValue;
    });
  };

  const actionButtonClass =
    "!inline-flex !h-[34px] !items-center !justify-center !rounded-full !border !border-[var(--st-color-primary)] !bg-[var(--st-color-primary)] !px-3.5 !text-[14px] !font-medium !text-white shadow-[0_6px_16px_rgba(33,135,168,0.2)] transition-all duration-200 hover:!border-[var(--st-color-accent)] hover:!bg-[var(--st-color-accent)] hover:!text-[var(--st-color-bg-primary)] hover:shadow-[0_8px_20px_rgba(77,210,255,0.24)] active:translate-y-px disabled:!cursor-not-allowed disabled:!border-[var(--st-color-border)] disabled:!bg-[rgba(102,111,117,0.18)] disabled:!text-[var(--st-color-text-muted)] disabled:!shadow-none";

  const actionChipClass =
    "inline-flex h-[34px] cursor-pointer select-none items-center justify-center rounded-full border border-slate-200 bg-slate-50 px-3.5 text-[14px] font-medium leading-none text-slate-500 transition-colors duration-200 hover:border-slate-300 hover:bg-white/80 hover:text-slate-700 hover:shadow-[0_4px_12px_rgba(15,23,42,0.05)] active:translate-y-0";

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-white">
      <div className="shrink-0 border-b border-slate-100 bg-white px-6 py-4">
        <div className="flex items-start justify-between gap-4">
          <div className="flex min-w-0 items-start gap-3.5">
            <div className="mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] bg-indigo-50 text-indigo-600">
              <Blocks size={18} />
            </div>

            <div>
              <div className="mb-0 text-[20px] font-bold leading-[1.2] text-slate-900">
                同步配置
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {goPreviousStep ? (
              <Button
                type="default"
                icon={<ArrowLeftOutlined />}
                onClick={goPreviousStep}
                className={WORKFLOW_BACK_BUTTON_CLASS}
              >
                返回上一步
              </Button>
            ) : null}
            <Button
              type="default"
              onClick={goBack}
              className={WORKFLOW_BACK_BUTTON_CLASS}
            >
              返回任务列表
            </Button>
          </div>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-hidden p-[18px]">
        <div className="h-full overflow-hidden rounded-xl border border-slate-200 bg-gradient-to-b from-white via-white to-slate-50 shadow-[0_10px_30px_rgba(15,23,42,0.04)]">
          <div className="flex h-full min-w-0 items-stretch">
            <div className="h-full min-w-0 flex-1 overflow-hidden">
              <div className="flex h-full flex-col overflow-hidden rounded-lg bg-white shadow-[0_4px_18px_rgba(15,23,42,0.03)]">
                <div className="flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-2 py-2 border-b border-slate-100 bg-gradient-to-b from-white to-slate-50 px-[18px]">
                  <div className="text-[15px] font-semibold text-slate-800">
                    任务配置
                  </div>

                  <Space size={10}>
                    <Popover
                      open={previewOpen}
                      placement="leftTop"
                      trigger="click"
                      classNames={{ root: "st-hocon-popover" }}
                      content={
                        <div className="w-[700px]">
                          <CodeBlockWithCopy
                            content={previewContent}
                            height={670}
                            title="脚本预览（高级）"
                            onClose={() => setPreviewOpen(false)}
                          />
                        </div>
                      }
                    >
                      <div
                        className={actionChipClass}
                        onClick={handlePreview}
                        role="button"
                        tabIndex={0}
                      >
                        <Eye
                          size={15}
                          strokeWidth={1.9}
                          className={previewLoading ? "animate-spin" : ""}
                        />
                        <span className="ml-1">预览</span>
                      </div>
                    </Popover>

                    <Tooltip title={publishStatusView.tooltip}>
                      <span
                        className={[
                          "inline-flex h-[34px] select-none items-center justify-center rounded-full border px-3 text-[14px] font-medium leading-none",
                          publishStatusView.className,
                        ].join(" ")}
                      >
                        {publishStatusView.text}
                      </span>
                    </Tooltip>

                    <SaveAndActivateControls
                      save={handleSave}
                      online={seatunnelJobDefinitionApi.online}
                      onSuccess={goBack}
                      isDirty={jobState.editorSyncState === "DIRTY"}
                    />
                  </Space>
                </div>

                <div className="min-h-0 flex-1 st-workflow-canvas-surface p-[18px]">
                  <div className="h-full overflow-auto px-3 py-2">
                    <Form
                      form={form}
                      initialValues={{ matchMode: "1" }}
                      onFieldsChange={(changed) => {
                        // 既有连接缺少必填参数时，校验仍指向可操作的字段。
                        if (changed.some((field) => field.errors?.length
                          && advancedParameterNames.has(String(field.name[0])))) {
                          setAdvancedOpen(true);
                        }
                      }}
                      layout="vertical"
                      onValuesChange={markCurrentDefinitionDirty}
                    >
                      <div className="rounded-2xl">
                        <WholeSyncForm
                          sourceOption={sourceOption}
                          targetOption={targetOption}
                          sourceType={sourceType}
                          targetType={targetType}
                          sourceDatabase={sourceDatabase}
                          targetDatabase={targetDatabase}
                          sourceSchemaName={sourceSchemaName}
                          targetSchemaName={targetSchemaName}
                          sourceDatabaseOptions={sourceDatabaseOptions}
                          targetDatabaseOptions={targetDatabaseOptions}
                          sourceSchemaOptions={sourceSchemaOptions}
                          targetSchemaOptions={targetSchemaOptions}
                          databaseLoading={databaseLoading}
                          schemaLoading={schemaLoading}
                          matchMode={matchMode}
                          tableKeyword={tableKeyword}
                          onSourceIdChange={handleSourceIdChangeWithDirty}
                          onTargetIdChange={handleTargetIdChangeWithDirty}
                          onSourceDatabaseChange={handleSourceDatabaseChangeWithDirty}
                          onTargetDatabaseChange={handleTargetDatabaseChangeWithDirty}
                          onSourceSchemaChange={handleSourceSchemaChangeWithDirty}
                          onTargetSchemaChange={handleTargetSchemaChangeWithDirty}
                          onMatchModeChange={handleMatchModeChangeWithDirty}
                          onKeywordChange={handleKeywordChangeWithDirty}
                        />

                        {(matchMode === "1" || matchMode === "4") && (
                          <TableTransferPanel
                            loading={loading}
                            data={tableData}
                            targetKeys={multiTableList}
                            matchMode={matchMode}
                            onChange={handleMultiTableListChange}
                          />
                        )}

                        {(matchMode === "2" || matchMode === "3") && (
                          <ReferenceTablePanel
                            loading={loading}
                            data={readOnlyTables}
                          />
                        )}
                      </div>

                      <MultiWorkflowParamConfig
                        advancedOpen={advancedOpen}
                        onAdvancedOpenChange={setAdvancedOpen}
                        sourceType={sourceType}
                        targetType={targetType}
                      />
                    </Form>
                  </div>
                </div>
              </div>
            </div>

            {activeTab && (
              <div
                className="relative flex w-[20px] shrink-0 cursor-col-resize items-center justify-center bg-transparent transition-colors duration-100 hover:bg-[rgba(49,94,251,0.04)]"
                onMouseDown={handleResizeStart}
                role="separator"
                aria-orientation="vertical"
                aria-label="调整左右面板宽度"
              >
                <div className="h-full w-px bg-slate-200 transition-colors duration-100" />
                <div className="absolute left-1/2 top-1/2 flex h-[46px] w-5 -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center gap-1 rounded-full border border-slate-200 bg-white opacity-90 shadow-sm transition-all duration-200 hover:scale-100 hover:opacity-100 hover:shadow-[0_10px_28px_rgba(15,23,42,0.1)]">
                  <span className="block h-1 w-1 rounded-full bg-slate-400" />
                  <span className="block h-1 w-1 rounded-full bg-slate-400" />
                </div>
              </div>
            )}

            <div
              className="h-full shrink-0 overflow-hidden"
              style={{ width: activeTab ? rightWidth : 58 }}
            >
              <RightConfigPanel
                activeTab={activeTab}
                onTabChange={setActiveTab}
                params={params}
                basicConfig={basicConfig}
                setBasicConfig={handleBasicConfigChange}
                scheduleConfig={scheduleConfig}
                setScheduleConfig={handleScheduleConfigChange}
                envConfig={envConfig}
                governance={{ source: sourceType, target: targetType }}
                setEnvConfig={handleEnvConfigChange}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
