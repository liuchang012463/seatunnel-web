import { useState } from "react";
import TaskConfigStatusPanel from "@/pages/common/components/TaskConfigStatusPanel";
import TaskDefinitionView, { taskDefinitionPath } from "@/pages/common/workflow/TaskDefinitionView";
import { history, useLocation, useParams } from "@umijs/max";
import { Button, Descriptions, Form, Space } from "antd";
import BaseInfoSection from "./components/BaseInfoSection";
import BottomActionBar from "./components/BottomActionBar";
import ClientLinkSection from "./components/ClientLinkSection";
import PageHeader from "./components/PageHeader";
import { STEP_THEME } from "./constants";
import useDetailPage from "./hooks/useDetailPage";

export type ConnectivityStatus = "idle" | "loading" | "success" | "error";

const DetailPage = () => {
  const { id } = useParams<{ id: string }>();
  const [showConnectivityGuard, setShowConnectivityGuard] = useState(false);
  const {
    form,
    configStatus,
    retryConfig,
    savedConfig,
    released,
    sourceType,
    targetType,
    activeStep,
    sourceClientId,
    targetClientId,
    clientId,
    sourceLabel,
    targetLabel,
    mode,
    scrollRef,
    clientSectionRef,
    setActiveStep,
    setSourceClientId,
    setTargetClientId,
    setClientId,
    handleSourceChange,
    handleTargetChange,
    handleModeChange,
    goBack,
    goStep,
    handleNext,
    sourceTestStatus,
    targetTestStatus,
    setSourceTestStatus,
    setTargetTestStatus,
    sourceDataSourceId,
    targetDataSourceId,
    setSourceDataSourceId,
    setTargetDataSourceId,
  } = useDetailPage();

  if (configStatus !== "ready") {
    return (
      <Form form={form} layout="vertical">
        <TaskConfigStatusPanel
          status={configStatus}
          onBack={goBack}
          onRetry={retryConfig}
          onView={id ? () => history.push(taskDefinitionPath("STREAMING", id, "stream-link-up")) : undefined}
        />
      </Form>
    );
  }

  // Persisted jobs keep their existing graph and connector bindings. Edit them in the editor.
  if (savedConfig && id) {
    const routeMode = mode === "GUIDE_MULTI" ? "multi" : mode === "SCRIPT" ? "script" : "single";
    return (
      <Form form={form} layout="vertical">
        <PageHeader onBack={goBack} />
        <div className="mx-auto max-w-5xl p-6">
          <Descriptions
            title="已保存的实时引接任务"
            items={[
              { key: "name", label: "任务名称", children: form.getFieldValue("jobName") },
              { key: "source", label: "来源类型", children: sourceLabel },
              { key: "target", label: "去向类型", children: targetLabel },
              { key: "desc", label: "任务描述", children: form.getFieldValue("description") || "—" },
            ]}
          />
          <Space className="mt-4">
            <Button type="primary" onClick={() => history.push(released
              ? taskDefinitionPath("STREAMING", id, "stream-link-up")
              : `/sync/stream-link-up/${id}/config/${routeMode}?scene=edit`)}>
              {released ? "查看配置" : "打开同步配置"}
            </Button>
            <Button onClick={goBack}>返回任务列表</Button>
          </Space>
        </div>
      </Form>
    );
  }

  const isBaseStep = activeStep === "base";
  const isClientStep = activeStep === "client";
  const isBaseDone = activeStep === "client";

  const basePillClass = isBaseStep
    ? STEP_THEME.base.pill
    : isBaseDone
      ? STEP_THEME.base.pillDone
      : STEP_THEME.base.pillInactive;

  const baseDotClass = isBaseStep
    ? STEP_THEME.base.dot
    : isBaseDone
      ? STEP_THEME.base.dotDone
      : STEP_THEME.base.dotInactive;

  const clientPillClass = isClientStep
    ? STEP_THEME.client.pill
    : STEP_THEME.client.pillInactive;

  const clientDotClass = isClientStep
    ? STEP_THEME.client.dot
    : STEP_THEME.client.dotInactive;

  const nextText = (() => {
    if (isBaseStep) return "下一步：连接与引擎";
    return "进入同步配置";
  })();

  const hintText = "";

  const canGoNextFromClient =
    sourceTestStatus === "success" && targetTestStatus === "success";

  const handleNextWithGuard = async () => {
    if (activeStep === "client" && !canGoNextFromClient) {
      setShowConnectivityGuard(true);
      return;
    }
    setShowConnectivityGuard(false);
    await handleNext();
  };

  const stepProgress = activeStep === "client" ? "100%" : "0%";

  return (
    <div className="min-h-screen bg-[color:var(--st-color-bg-page)]">
      <PageHeader onBack={goBack} />

      <div className="mx-auto w-full max-w-[1540px] px-6 pb-28 pt-6">
        <div className="sticky top-0 z-20 mb-6 bg-[color:var(--st-color-bg-page)]/95 pt-1 backdrop-blur">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => goStep("base")}
              className={[
                "flex items-center gap-2 rounded-full px-3 py-1.5 text-base transition-all duration-200",
                basePillClass,
              ].join(" ")}
            >
              <span
                className={[
                  "flex h-5 w-5 items-center justify-center rounded-full text-[14px] font-semibold transition-all duration-200",
                  baseDotClass,
                ].join(" ")}
              >
                1
              </span>
              基础配置
            </button>

            <div className="relative h-[2px] flex-1 overflow-hidden rounded-full bg-[color:var(--st-color-line-strong)]">
              <div
                className="absolute left-0 top-0 h-full rounded-full transition-[width] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
                style={{
                  width: stepProgress,
                  background: "var(--st-color-accent)",
                }}
              />
            </div>

            <button
              type="button"
              onClick={() => goStep("client")}
              className={[
                "flex items-center gap-2 rounded-full px-3 py-1.5 text-base transition-all duration-200",
                clientPillClass,
              ].join(" ")}
            >
              <span
                className={[
                  "flex h-5 w-5 items-center justify-center rounded-full text-[14px] font-semibold transition-all duration-200",
                  clientDotClass,
                ].join(" ")}
              >
                2
              </span>
              连接与引擎
            </button>
          </div>
        </div>

        <div
          ref={scrollRef}
          style={{ height: "calc(100vh - 260px)", overflow: "auto" }}
        >
          <Form form={form} layout="vertical">
            <div
              className={[
                "overflow-hidden bg-[color:var(--st-color-bg-panel)] shadow-none",
                activeStep === "base" ? "" : "hidden",
              ].join(" ")}
            >
              {activeStep === "base" && (
                <BaseInfoSection
                  sourceType={sourceType}
                  targetType={targetType}
                  handleSourceChange={handleSourceChange}
                  handleTargetChange={handleTargetChange}
                  mode={mode}
                  setMode={handleModeChange}
                />
              )}
            </div>
          </Form>

          {activeStep === "client" && (
            <div className="overflow-hidden rounded-[4px] border border-[color:var(--st-color-border)] bg-[color:var(--st-color-bg-panel)] shadow-none">
              <ClientLinkSection
                showConnectivityGuard={showConnectivityGuard}
                sectionRef={clientSectionRef}
                activeStep={activeStep}
                sourceType={sourceType}
                targetType={targetType}
                sourceLabel={sourceLabel}
                targetLabel={targetLabel}
                clientId={clientId}
                setClientId={setClientId}
                handleSourceChange={handleSourceChange}
                handleTargetChange={handleTargetChange}
                sourceDataSourceId={sourceDataSourceId}
                targetDataSourceId={targetDataSourceId}
                setSourceDataSourceId={setSourceDataSourceId}
                setTargetDataSourceId={setTargetDataSourceId}
                sourceTestStatus={sourceTestStatus}
                targetTestStatus={targetTestStatus}
                setSourceTestStatus={setSourceTestStatus}
                setTargetTestStatus={setTargetTestStatus}
              />
            </div>
          )}
        </div>
      </div>

      <BottomActionBar
        onCancel={goBack}
        onNext={handleNextWithGuard}
        onPrev={isClientStep ? () => setActiveStep("base") : undefined}
        nextText={nextText}
        hintText={hintText}
      />
    </div>
  );
};

export default function DetailEntry() {
  const { search } = useLocation();
  return new URLSearchParams(search).get("view") === "definition"
    ? <TaskDefinitionView kind="STREAMING" />
    : <DetailPage />;
}
