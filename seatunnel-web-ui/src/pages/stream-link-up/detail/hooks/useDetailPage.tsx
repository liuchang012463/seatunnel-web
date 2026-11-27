import { history, useLocation, useParams } from "@umijs/max";
import { Form, message } from "antd";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import useTaskConfig from "@/pages/common/hooks/useTaskConfig";
import {
  DEFAULT_REALTIME_SOURCE_TYPE,
  DEFAULT_TASK_TARGET_DATASOURCE_TYPE,
} from "../../../data-source/dataSourceRegistry";
import { seatunnelJobDefinitionApi } from "../../api";
import { buildDefaultJobName, getDbLabel } from "../constants";
import type { DetailFormValues, SourceTargetType, StepKey, SyncMode } from "../types";

const defaultSourceType: SourceTargetType = { ...DEFAULT_REALTIME_SOURCE_TYPE };
const defaultTargetType: SourceTargetType = { ...DEFAULT_TASK_TARGET_DATASOURCE_TYPE };
const readSide = (side: string | SourceTargetType | undefined, fallback: SourceTargetType) =>
  typeof side === "string" && side ? { dbType: side } : typeof side === "object" && side?.dbType ? side : fallback;
const readId = (value?: string | number) => value === undefined || value === null || value === "" ? undefined : String(value);

const readStepFromSearch = (search?: string): StepKey => {
  const step = new URLSearchParams(search || "").get("step");
  return step === "client" ? "client" : "base";
};

export default function useDetailPage() {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const [form] = Form.useForm<DetailFormValues>();

  const [params, setParams] = useState<any>(null);
  const [sourceType, setSourceType] =
    useState<SourceTargetType>(defaultSourceType);
  const [targetType, setTargetType] =
    useState<SourceTargetType>(defaultTargetType);
  const [activeStep, setActiveStep] = useState<StepKey>(() =>
    readStepFromSearch(location.search),
  );

  const [sourceClientId, setSourceClientId] = useState<string>();
  const [targetClientId, setTargetClientId] = useState<string>();
  const [clientId, setClientId] = useState<string>();

  const [mode, setMode] = useState<SyncMode>("GUIDE_SINGLE");
  const [savedConfig, setSavedConfig] = useState(false);
  const [released, setReleased] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  const baseSectionRef = useRef<HTMLDivElement>(null);
  const clientSectionRef = useRef<HTMLDivElement>(null);

  const [sourceTestStatus, setSourceTestStatus] = useState<any>("idle");
  const [targetTestStatus, setTargetTestStatus] = useState<any>("idle");

  const [sourceDataSourceId, setSourceDataSourceId] = useState<string>();
  const [targetDataSourceId, setTargetDataSourceId] = useState<string>();

  const autoJobNameRef = useRef(
    buildDefaultJobName(defaultSourceType, defaultTargetType),
  );

  const syncAutoJobName = useCallback(
    (nextSource: SourceTargetType, nextTarget: SourceTargetType) => {
      const nextName = buildDefaultJobName(nextSource, nextTarget);
      const currentName = String(form.getFieldValue("jobName") || "").trim();
      if (!currentName || currentName === autoJobNameRef.current) {
        form.setFieldValue("jobName", nextName);
        autoJobNameRef.current = nextName;
      }
    },
    [form],
  );

  useEffect(() => {
    setActiveStep(readStepFromSearch(location.search));
  }, [location.search]);

  const initialize = useCallback((data: any, scene: "create" | "edit") => {
    const basic = data.basic || {};
    const workflow = data.workflow || {};
    const persisted = scene === "edit" || data.__pageScene === "edit" || data.state?.editorSyncState === "SYNCED";
    setSavedConfig(persisted);
    const releaseState = data.state?.releaseState ?? data.releaseState;
    setReleased(releaseState === "ONLINE" || releaseState === 1);
    setParams(data);

    const nextSource = readSide(workflow.sourceType ?? data.sourceType ?? basic.sourceType, defaultSourceType);
    const nextTarget = readSide(workflow.targetType ?? data.targetType ?? data.sinkType ?? basic.targetType, defaultTargetType);
    setSourceType(nextSource);
    setTargetType(nextTarget);

    const currentMode = data.mode || basic.mode || "GUIDE_SINGLE";
    const defaultName = buildDefaultJobName(nextSource, nextTarget);
    const jobName = data.jobName || basic.jobName || defaultName;
    autoJobNameRef.current = defaultName;

    form.setFieldsValue({
      jobName,
      description: data.description ?? basic.jobDesc ?? data.jobDesc ?? "",
      mode: currentMode,
    });

    setMode(currentMode);

    setSourceClientId(readId(data.sourceClientId ?? basic.sourceClientId));
    setTargetClientId(readId(data.targetClientId ?? basic.targetClientId));
    setClientId(readId(data.clientId ?? basic.clientId));
    setSourceDataSourceId(readId(data.sourceDataSourceId ?? data.sourceDatasourceId ?? workflow.sourceDataSourceId ?? basic.sourceDataSourceId));
    setTargetDataSourceId(readId(data.targetDataSourceId ?? data.sinkDatasourceId ?? workflow.targetDataSourceId ?? basic.targetDataSourceId));
    setSourceTestStatus(data.sourceTestStatus === "success" ? "success" : "idle");
    setTargetTestStatus(data.targetTestStatus === "success" ? "success" : "idle");
  }, [form]);
  const { status: configStatus, retry: retryConfig } = useTaskConfig({
    id,
    scene: "cached-or-saved",
    draftKey: `stream-link-up-detail-${id}`,
    fallBackFromUnreadableDraft: true,
    readSaved: seatunnelJobDefinitionApi.selectById,
    initialize,
  });

  const sourceLabel = useMemo(() => getDbLabel(sourceType), [sourceType]);
  const targetLabel = useMemo(() => getDbLabel(targetType), [targetType]);

  const goBack = () => {
    history.push("/sync/stream-link-up");
  };

  const handleSourceChange = (value: string, option: any) => {
    const nextSourceType = {
      dbType: value,
      connectorType: option?.connectorType,
      pluginName: option?.pluginName,
    };
    setSourceType(nextSourceType);
    setSourceDataSourceId(undefined);
    setSourceTestStatus("idle");
    syncAutoJobName(nextSourceType, targetType);
  };

  const handleTargetChange = (value: string, option: any) => {
    const nextTargetType = {
      dbType: value,
      connectorType: option?.connectorType,
      pluginName: option?.pluginName,
    };
    setTargetType(nextTargetType);
    setTargetDataSourceId(undefined);
    setTargetTestStatus("idle");
    syncAutoJobName(sourceType, nextTargetType);
  };

  const handleModeChange = (value: string) => {
    setMode(value as SyncMode);
    form.setFieldValue("mode", value as SyncMode);
  };

  const goStep = async (step: StepKey) => {
    if (step === "base") {
      setActiveStep("base");
      scrollRef.current?.scrollTo?.({ top: 0, behavior: "smooth" });
      return;
    }

    try {
      await form.validateFields(["jobName", "mode"]);
      const currentMode = form.getFieldValue("mode");
      if (currentMode) {
        setMode(currentMode);
      }

      setActiveStep("client");
      scrollRef.current?.scrollTo?.({ top: 0, behavior: "smooth" });
    } catch (error) {
      console.log(error);
    }
  };

  const handleNext = async () => {
    if (activeStep === "base") {
      try {
        await form.validateFields(["jobName", "mode"]);

        const currentMode = form.getFieldValue("mode");
        if (currentMode) {
          setMode(currentMode);
        }

        setActiveStep("client");
        scrollRef.current?.scrollTo?.({ top: 0, behavior: "smooth" });
      } catch (error) {
        console.log(error);
      }
      return;
    }

    try {
      await form.validateFields();

      const currentMode = form.getFieldValue("mode") || mode;
      const values = form.getFieldsValue(true);

      const merged = {
        ...params,
        ...values,
        mode: currentMode,
        sourceType,
        targetType,
        sourceClientId,
        targetClientId,
        clientId,
        sourceDataSourceId,
        targetDataSourceId,
        sourceTestStatus,
        targetTestStatus,
        checkedConnections: { clientId, sourceId: sourceDataSourceId, targetId: targetDataSourceId },
        __pageScene: savedConfig ? "edit" : "create",
      };

      if (id) {
        sessionStorage.setItem(
          `stream-link-up-detail-${id}`,
          JSON.stringify(merged)
        );

        const editor = currentMode === "GUIDE_MULTI" ? "multi" : currentMode === "SCRIPT" ? "script" : "single";
        history.push(`/sync/stream-link-up/${id}/config/${editor}?scene=${savedConfig ? "edit" : "create"}`);
        return;
      }

      message.success("配置已保存");
    } catch (error) {
      console.log(error);
    }
  };

  return {
    form,
    params,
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
    baseSectionRef,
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
  };
}
