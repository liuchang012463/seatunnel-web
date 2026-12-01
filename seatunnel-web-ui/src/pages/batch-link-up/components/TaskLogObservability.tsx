import {
  CheckCircleOutlined,
  DownOutlined,
  DownloadOutlined,
  ExclamationCircleOutlined,
  LoadingOutlined,
  PauseOutlined,
  PlayCircleOutlined,
  ReloadOutlined,
  RightOutlined,
  RobotOutlined,
  SearchOutlined,
} from "@ant-design/icons";
import { Button, Empty, Input, Spin, Tag, Tooltip, message } from "antd";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import "./TaskLogObservability.less";

import {
  jobLogApi,
  type JobLogAnalysisResult,
  type JobLogFaultDiagnosisResult,
  type JobLogMode,
  type JobLogReplayResult,
  type JobLogReplayStep,
  type JobLogSearchResult,
  type JobLogStructuredRecord,
  type JobLogTailPage,
} from "@/services/jobLog";

import { isRunningLikeStatus } from '@/pages/common/utils/jobStatus';

interface TaskLogObservabilityProps {
  onMetrics?: () => void;
  onDiagnosis?: () => void;
  instanceItem: any;
  jobMode: JobLogMode;
  view: "logs" | "operation" | "snapshot" | "execution" | "timeline" | "replay" | "diagnosis";
  /** 全屏日志弹窗中撑满可用高度；任务详情 Tab 内保持内容高度。 */
  fillHeight?: boolean;
}

const getResponseData = (response: any) => response?.data ?? response;

const formatTime = (value?: string, elapsedMs?: number) => {
  if (value) {
    return value;
  }
  if (elapsedMs !== undefined && elapsedMs !== null) {
    return `+${elapsedMs} ms`;
  }
  return "-";
};

const statusColor = (status?: string) => {
  if (status === "失败") {
    return "red";
  }
  if (status === "警告") {
    return "orange";
  }
  if (status === "完成") {
    return "green";
  }
  return "blue";
};

const MAX_VISIBLE_LOG_PAGES = 8;
const LOG_SEARCH_PAGE_SIZE = 100;

const StructuredRecordTable: React.FC<{ rows: JobLogStructuredRecord[] }> = ({ rows }) => {
  if (!rows?.length) {
    return <div className="py-6 text-center text-sm text-slate-400">暂无规则命中记录</div>;
  }

  return (
    <div className="overflow-auto rounded-lg border border-slate-200">
      <table className="w-full min-w-[760px] text-left text-sm">
        <thead className="bg-slate-50 text-slate-500">
          <tr>
            <th className="whitespace-nowrap px-3 py-2 font-semibold">时间</th>
            <th className="whitespace-nowrap px-3 py-2 font-semibold">操作</th>
            <th className="whitespace-nowrap px-3 py-2 font-semibold">目标</th>
            <th className="whitespace-nowrap px-3 py-2 font-semibold">状态</th>
            <th className="whitespace-nowrap px-3 py-2 font-semibold">来源</th>
            <th className="px-3 py-2 font-semibold">规则说明</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((row) => (
            <tr key={`${row.category}-${row.sequence}`} className="bg-white text-slate-600 hover:bg-slate-50">
              <td className="whitespace-nowrap px-3 py-2 align-top">{formatTime(row.timestamp, row.elapsedMs)}</td>
              <td className="whitespace-nowrap px-3 py-2 align-top font-semibold text-slate-800">{row.operation}</td>
              <td className="max-w-[180px] truncate px-3 py-2 align-top">{row.target || "-"}</td>
              <td className="whitespace-nowrap px-3 py-2 align-top">
                <Tag color={statusColor(row.status)} className="!mr-0">{row.status}</Tag>
              </td>
              <td className="whitespace-nowrap px-3 py-2 align-top text-slate-400">{row.source}</td>
              <td className="min-w-[260px] px-3 py-2 align-top leading-5">{row.detail}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

const ReplayStepView: React.FC<{ step?: JobLogReplayStep; sectionTitle?: string }> = ({ step, sectionTitle }) => {
  if (!step) {
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="点击加载命名阶段后开始回放" />;
  }

  const logs = step.logs?.length ? step.logs : [step.detail];

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-950 p-4 text-slate-100">
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm text-slate-400">
        <Tag color="blue">{sectionTitle || step.title}</Tag>
        <Tag color={step.status === "失败" ? "red" : "green"}>{step.status}</Tag>
        <span>{step.operation}</span>
        <span>{step.target !== "-" ? `目标：${step.target}` : ""}</span>
        <span>{formatTime(step.timestamp, step.elapsedMs)}</span>
      </div>
      <div className="mb-2 text-sm text-slate-400">本步骤全部日志 · {logs.length} 行</div>
      <div className="max-h-[360px] overflow-auto rounded-lg bg-slate-900 p-3 font-mono text-sm leading-5 text-slate-100">
        {logs.map((line, index) => <div key={index}>{line || " "}</div>)}
      </div>
    </div>
  );
};

const TaskLogObservability: React.FC<TaskLogObservabilityProps> = ({ instanceItem, jobMode, view, fillHeight = false, onMetrics, onDiagnosis }) => {
  const instanceId = instanceItem?.id;
  const isFailed = String(instanceItem?.jobStatus || "").toUpperCase() === "FAILED";
  const live = isRunningLikeStatus(instanceItem?.jobStatus);
  const canDiagnose = Boolean(instanceId) && isFailed;
  const diagnosisDisabledReason = !isFailed
    ? `当前实例状态为 ${instanceItem?.jobStatus || "未知"}，仅 FAILED 状态允许故障定位。`
    : !instanceId
      ? "当前任务暂无运行实例，无法进行故障定位。"
      : "";
  const [logPages, setLogPages] = useState<JobLogTailPage[]>([]);
  const [followingTail, setFollowingTail] = useState(true);
  const [loading, setLoading] = useState(false);
  const [logCheckedAt, setLogCheckedAt] = useState<Date>();
  const [errorText, setErrorText] = useState("");
  const [searchKeyword, setSearchKeyword] = useState("");
  const [searchResult, setSearchResult] = useState<JobLogSearchResult | null>(null);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchMoreLoading, setSearchMoreLoading] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [olderLoading, setOlderLoading] = useState(false);
  const [newerLoading, setNewerLoading] = useState(false);
  const [downloadLoading, setDownloadLoading] = useState(false);
  const [analysisLoading, setAnalysisLoading] = useState(false);
  const [analysisResult, setAnalysisResult] = useState<JobLogAnalysisResult | null>(null);
  const [replayLoading, setReplayLoading] = useState(false);
  const [replayResult, setReplayResult] = useState<JobLogReplayResult | null>(null);
  const [replayCursor, setReplayCursor] = useState(0);
  const [replayPlaying, setReplayPlaying] = useState(false);
  const [diagnosisLoading, setDiagnosisLoading] = useState(false);
  const [diagnosisStatus, setDiagnosisStatus] = useState("");
  const [diagnosisOutput, setDiagnosisOutput] = useState("");
  const [diagnosisChunkCount, setDiagnosisChunkCount] = useState(0);
  const [diagnosisResult, setDiagnosisResult] = useState<JobLogFaultDiagnosisResult | null>(null);
  const [sseExpanded, setSseExpanded] = useState(true);
  const diagnosisAbortRef = useRef<AbortController | null>(null);
  const streamViewportRef = useRef<HTMLDivElement | null>(null);
  const logRequestId = useRef(0);
  const searchRequestId = useRef(0);
  const logViewportRef = useRef<HTMLDivElement | null>(null);

  const loadLog = useCallback(async () => {
    const requestId = ++logRequestId.current;
    if (!instanceId) {
      setLogPages([]);
      setErrorText("当前任务暂无运行实例，无法查看日志");
      return;
    }

    try {
      setLoading(true);
      setErrorText("");
      const response = await jobLogApi.tail(instanceId, jobMode);
      if (requestId !== logRequestId.current) return;
      if (response?.code !== 0) {
        setErrorText(response?.msg || "获取日志失败");
        return;
      }
      const page = getResponseData(response) as JobLogTailPage;
      setLogPages(page ? [page] : []);
      setFollowingTail(true);
    } catch (error: any) {
      if (requestId !== logRequestId.current) return;
      setErrorText(error?.message || "获取日志失败");
    } finally {
      if (requestId === logRequestId.current) {
        setLogCheckedAt(new Date());
        setLoading(false);
      }
    }
  }, [instanceId, jobMode]);

  const pollLog = useCallback(async () => {
    const latestPage = logPages[logPages.length - 1];
    if (!instanceId || !latestPage) return;
    const requestId = logRequestId.current;
    try {
      const response = await jobLogApi.tail(
        instanceId,
        jobMode,
        latestPage.endCursor > 0 ? { afterCursor: latestPage.endCursor } : {},
      );
      if (requestId !== logRequestId.current || response?.code !== 0) return;
      const page = getResponseData(response) as JobLogTailPage;
      if (!page) return;
      setLogPages((current) => {
        const last = current[current.length - 1];
        if (!last) return [page];
        if (!page.content || page.endCursor <= last.endCursor) {
          if (last.availability === page.availability) return current;
          return current.map((item, index) => index === current.length - 1
            ? { ...item, availability: page.availability }
            : item);
        }
        return [...current, page].slice(-MAX_VISIBLE_LOG_PAGES);
      });
    } catch (error: any) {
      if (requestId === logRequestId.current) {
        setErrorText(error?.message || "刷新日志失败");
      }
    }
  }, [instanceId, jobMode, logPages]);

  const loadOlderLogs = useCallback(async () => {
    const oldestPage = logPages[0];
    if (!instanceId || !oldestPage?.hasOlder || olderLoading) return;
    const viewport = logViewportRef.current;
    const previousHeight = viewport?.scrollHeight ?? 0;
    const previousTop = viewport?.scrollTop ?? 0;
    const requestId = ++logRequestId.current;
    setFollowingTail(false);
    setOlderLoading(true);
    try {
      const response = await jobLogApi.tail(instanceId, jobMode, { beforeCursor: oldestPage.startCursor });
      if (requestId !== logRequestId.current) return;
      if (response?.code !== 0) {
        setErrorText(response?.msg || "加载更早日志失败");
        return;
      }
      const page = getResponseData(response) as JobLogTailPage;
      if (!page?.content) return;
      setLogPages((current) => [page, ...current].slice(0, MAX_VISIBLE_LOG_PAGES));
      window.requestAnimationFrame(() => {
        const currentViewport = logViewportRef.current;
        if (currentViewport) {
          currentViewport.scrollTop = currentViewport.scrollHeight - previousHeight + previousTop;
        }
      });
    } catch (error: any) {
      if (requestId === logRequestId.current) setErrorText(error?.message || "加载更早日志失败");
    } finally {
      if (requestId === logRequestId.current) setOlderLoading(false);
    }
  }, [instanceId, jobMode, logPages, olderLoading]);

  const loadNewerLogs = useCallback(async () => {
    const newestPage = logPages[logPages.length - 1];
    if (!instanceId || !newestPage?.hasNewer || newerLoading) return;
    const requestId = ++logRequestId.current;
    setNewerLoading(true);
    try {
      const response = await jobLogApi.tail(instanceId, jobMode, { afterCursor: newestPage.endCursor });
      if (requestId !== logRequestId.current) return;
      if (response?.code !== 0) {
        setErrorText(response?.msg || "加载更新日志失败");
        return;
      }
      const page = getResponseData(response) as JobLogTailPage;
      if (!page?.content) return;
      setLogPages((current) => [...current, page].slice(-MAX_VISIBLE_LOG_PAGES));
      setFollowingTail(!page.hasNewer);
    } catch (error: any) {
      if (requestId === logRequestId.current) setErrorText(error?.message || "加载更新日志失败");
    } finally {
      if (requestId === logRequestId.current) setNewerLoading(false);
    }
  }, [instanceId, jobMode, logPages, newerLoading]);

  const loadLogSearch = useCallback(async (page: number, append = false) => {
    const keyword = searchKeyword.trim();
    if (!instanceId || !keyword) return;
    const requestId = ++searchRequestId.current;
    setSearchError("");
    if (append) setSearchMoreLoading(true);
    else setSearchLoading(true);
    try {
      const response = await jobLogApi.search(instanceId, jobMode, {
        keyword,
        page,
        pageSize: LOG_SEARCH_PAGE_SIZE,
      });
      if (requestId !== searchRequestId.current) return;
      if (response?.code !== 0) {
        setSearchError(response?.msg || "检索日志失败");
        return;
      }
      const result = getResponseData(response) as JobLogSearchResult;
      setSearchResult((current) => append && current
        ? { ...result, entries: [...current.entries, ...(result.entries || [])] }
        : result);
    } catch (error: any) {
      if (requestId === searchRequestId.current) setSearchError(error?.message || "检索日志失败");
    } finally {
      if (requestId === searchRequestId.current) {
        setSearchLoading(false);
        setSearchMoreLoading(false);
      }
    }
  }, [instanceId, jobMode, searchKeyword]);

  const downloadLog = useCallback(async () => {
    if (!instanceId) return;
    try {
      setDownloadLoading(true);
      const response = await jobLogApi.download(instanceId, jobMode);
      const blob = response?.data ?? response;
      if (!(blob instanceof Blob)) {
        throw new Error("服务器未返回可下载的日志文件");
      }
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${jobMode === "STREAMING" ? "streaming-job" : "job"}-${instanceId}.log`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (error: any) {
      message.error(error?.message || "下载日志失败");
    } finally {
      setDownloadLoading(false);
    }
  }, [instanceId, jobMode]);

  useEffect(() => {
    setSearchKeyword("");
    setSearchResult(null);
    setSearchError("");
    setLogPages([]);
    setFollowingTail(true);
    setErrorText("");
    setAnalysisResult(null);
    setReplayResult(null);
    setReplayCursor(0);
    setReplayPlaying(false);
    setDiagnosisStatus("");
    setDiagnosisOutput("");
    setDiagnosisChunkCount(0);
    setDiagnosisResult(null);
    diagnosisAbortRef.current?.abort();
    if (view === "logs") {
      void loadLog();
    }
    return () => {
      logRequestId.current += 1;
      searchRequestId.current += 1;
    };
  }, [loadLog, view]);

  useEffect(() => {
    if (!live || view !== "logs" || !instanceId || !followingTail || logPages.length === 0 || searchKeyword.trim()) {
      return;
    }
    const timer = window.setTimeout(() => void pollLog(), 5_000);
    return () => window.clearTimeout(timer);
  }, [followingTail, instanceId, live, logPages, pollLog, searchKeyword, view]);

  useEffect(() => {
    const keyword = searchKeyword.trim();
    if (view !== "logs" || !keyword) {
      searchRequestId.current += 1;
      setSearchResult(null);
      setSearchError("");
      setSearchLoading(false);
      setSearchMoreLoading(false);
      return;
    }
    const timer = window.setTimeout(() => void loadLogSearch(1), 300);
    return () => window.clearTimeout(timer);
  }, [loadLogSearch, searchKeyword, view]);

  const loadAnalysis = useCallback(async () => {
    if (!instanceId) return;
    try {
      setAnalysisLoading(true);
      const response = await jobLogApi.analysis(instanceId, jobMode);
      if (response?.code !== 0) {
        message.error(response?.msg || "解析日志失败");
        return;
      }
      setAnalysisResult(getResponseData(response));
    } catch (error: any) {
      message.error(error?.message || "解析日志失败");
    } finally {
      setAnalysisLoading(false);
    }
  }, [instanceId, jobMode]);

  const loadReplay = useCallback(async () => {
    if (!instanceId) return;
    try {
      setReplayLoading(true);
      const response = await jobLogApi.replay(instanceId, jobMode);
      if (response?.code !== 0) {
        message.error(response?.msg || "加载操作回放失败");
        return;
      }
      setReplayResult(getResponseData(response));
      setReplayCursor(0);
      setReplayPlaying(false);
    } catch (error: any) {
      message.error(error?.message || "加载操作回放失败");
    } finally {
      setReplayLoading(false);
    }
  }, [instanceId, jobMode]);

  const replayPositions = useMemo(
    () => replayResult?.sections.flatMap((section, sectionIndex) =>
      section.steps.map((step, stepIndex) => ({ step, section, sectionIndex, stepIndex }))) || [],
    [replayResult],
  );
  const currentReplay = replayPositions[replayCursor];

  useEffect(() => {
    if (!replayPlaying || replayPositions.length === 0) {
      return;
    }
    const timer = window.setInterval(() => {
      setReplayCursor((current) => Math.min(current + 1, replayPositions.length - 1));
    }, 800);
    return () => window.clearInterval(timer);
  }, [replayPlaying, replayPositions.length]);

  useEffect(() => {
    if (replayPlaying && replayCursor >= replayPositions.length - 1) {
      setReplayPlaying(false);
    }
  }, [replayCursor, replayPlaying, replayPositions.length]);

  const startDiagnosis = useCallback(async () => {
    if (!canDiagnose) {
      message.info("只有日志状态为 FAILED 的任务才可以进行故障定位");
      return;
    }

    diagnosisAbortRef.current?.abort();
    const controller = new AbortController();
    diagnosisAbortRef.current = controller;
    setDiagnosisLoading(true);
    setSseExpanded(true);
    setDiagnosisStatus("正在连接故障定位服务...");
    setDiagnosisOutput("");
    setDiagnosisChunkCount(0);
    setDiagnosisResult(null);

    try {
      for await (const event of jobLogApi.diagnosisStream(instanceId, jobMode, controller.signal)) {
        if (event.type === "status") {
          setDiagnosisStatus(event.content || "正在分析...");
        } else if (event.type === "delta") {
          setDiagnosisStatus("模型实时输出中...");
          setDiagnosisChunkCount((count) => count + 1);
          setDiagnosisOutput((current) => current + (event.content || ""));
        } else if (event.type === "result" && event.result) {
          setDiagnosisResult(event.result);
          // 输出结果就绪后默认折叠 SSE 过程区域，避免占用过多版面空间。
          setSseExpanded(false);
        } else if (event.type === "done") {
          setDiagnosisStatus("故障定位完成");
          setSseExpanded(false);
        }
      }
    } catch (error: any) {
      if (error?.name !== "AbortError") {
        setDiagnosisStatus("");
        message.error(error?.message || "故障定位失败");
      }
    } finally {
      setDiagnosisLoading(false);
    }
  }, [canDiagnose, instanceId, jobMode]);

  useEffect(() => {
    diagnosisAbortRef.current?.abort();
    setDiagnosisLoading(false);
    setDiagnosisStatus("");
    setDiagnosisOutput("");
    setDiagnosisChunkCount(0);
    setDiagnosisResult(null);
    setSseExpanded(true);
  }, [instanceId]);

  useEffect(() => {
    if (sseExpanded && streamViewportRef.current) {
      streamViewportRef.current.scrollTop = streamViewportRef.current.scrollHeight;
    }
  }, [diagnosisOutput, diagnosisStatus, sseExpanded]);

  useEffect(() => () => diagnosisAbortRef.current?.abort(), []);

  const logContent = useMemo(() => logPages.map((page) => page.content).join(""), [logPages]);
  const logLines = useMemo(() => logContent.split(/\r?\n/), [logContent]);
  const normalizedKeyword = searchKeyword.trim().toLowerCase();
  const matchedLineCount = searchResult?.totalMatches ?? 0;

  useEffect(() => {
    if (view === "logs" && followingTail && !normalizedKeyword && logViewportRef.current) {
      logViewportRef.current.scrollTop = logViewportRef.current.scrollHeight;
    }
  }, [followingTail, logPages, normalizedKeyword, view]);

  if (!instanceItem?.jobStatus) {
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="请先从左侧选择任务实例" />;
  }

  const renderAnalysisPanel = (
    title: string,
    description: string,
    rows: JobLogStructuredRecord[],
  ) => (
    <section className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-sm font-semibold text-slate-800">{title}</div>
          <div className="mt-1 text-sm text-slate-400">{description}</div>
        </div>
        <Button type="primary" size="small" loading={analysisLoading} onClick={() => void loadAnalysis()}>
          {analysisResult ? "重新解析" : "解析日志"}
        </Button>
      </div>
      {analysisResult ? (
        <>
          <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-700">
            <span>{title}</span><Tag className="!mr-0">{rows.length}</Tag>
          </div>
          <StructuredRecordTable rows={rows} />
        </>
      ) : (
        <div className="py-8 text-center text-sm text-slate-400">点击“解析日志”生成{title}</div>
      )}
    </section>
  );

  const renderLogPanel = () => (
    <section
      className={[
        "rounded-xl border border-slate-200 bg-white p-4",
        fillHeight ? "flex min-h-0 flex-1 flex-col" : "",
      ].join(" ")}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-sm font-semibold text-slate-800">原始执行日志</div>
          <div className="mt-1 text-sm text-slate-400">当前实例 #{instanceId} · 按需加载历史日志</div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="small"
            icon={<ReloadOutlined />}
            loading={loading}
            onClick={() => {
              setSearchKeyword("");
              setSearchResult(null);
              void loadLog();
            }}
          >
            跳到最新
          </Button>
          <Button size="small" icon={<DownloadOutlined />} loading={downloadLoading} onClick={() => void downloadLog()}>
            下载完整日志
          </Button>
        </div>
      </div>
      <Input
        allowClear
        prefix={<SearchOutlined className="text-slate-400" />}
        value={searchKeyword}
        onChange={(event) => {
          searchRequestId.current += 1;
          setSearchKeyword(event.target.value);
          setSearchResult(null);
          setSearchError("");
        }}
        placeholder="检索完整日志，例如 timeout、ERROR、连接..."
        suffix={normalizedKeyword ? (
          <span className="text-sm text-slate-400">
            {searchLoading ? "检索中" : `命中 ${matchedLineCount} 行`}
          </span>
        ) : null}
      />
      {errorText && <div role="status" className="mt-2 flex flex-wrap items-center gap-2 text-sm text-[var(--st-color-error)]">
        <span>日志拉取失败 · {errorText}{logCheckedAt && ` · 最近尝试 ${logCheckedAt.toLocaleTimeString('zh-CN')}`}</span>
        <Button size="small" loading={loading} onClick={() => void loadLog()}>重试拉取日志</Button>
      </div>}
      {normalizedKeyword ? (
        <div
          className={[
            "mt-3 overflow-auto rounded-xl bg-slate-950 p-3 font-mono text-sm leading-5 text-slate-100",
            fillHeight ? "min-h-[240px] flex-1" : "max-h-[360px]",
          ].join(" ")}
        >
          {searchLoading && !searchResult ? (
            <div className="flex min-h-[180px] items-center justify-center"><Spin size="small" /></div>
          ) : searchError ? (
            <div className="py-12 text-center text-red-300">{searchError}</div>
          ) : searchResult?.entries.length ? (
            <>
              {searchResult.entries.map((entry) => (
                <div
                  key={`${entry.sequence}-${entry.lineNumber}`}
                  className="whitespace-pre-wrap break-all rounded bg-cyan-950/80 text-cyan-100"
                  title={`第 ${entry.lineNumber} 行 · ${entry.source} · ${entry.level}`}
                >
                  {entry.raw || entry.message || " "}
                </div>
              ))}
              {searchResult.hasNext ? (
                <div className="pt-3 text-center">
                  <Button size="small" loading={searchMoreLoading} onClick={() => void loadLogSearch(searchResult.page + 1, true)}>
                    加载更多匹配项
                  </Button>
                </div>
              ) : null}
            </>
          ) : (
            <div className="py-12 text-center text-slate-400">没有匹配的日志</div>
          )}
        </div>
      ) : (
        <>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-slate-600">
            <span>
              {!errorText && (loading ? "正在读取日志" : logContent
                ? "已读取运行日志"
                : live ? "运行中，正在收集日志" : "历史实例暂无可用日志")}
              {logContent ? ` · 当前显示 ${logLines.length - (logLines[logLines.length - 1] === "" ? 1 : 0)} 行` : ""}
            </span>
            {live && followingTail ? <span>实时跟随中</span> : <span>历史浏览</span>}
          </div>
          {logPages[0]?.hasOlder ? (
            <div className="my-2 text-center">
              <Button size="small" loading={olderLoading} onClick={() => void loadOlderLogs()}>
                加载更早日志
              </Button>
            </div>
          ) : null}
          <div
            ref={logViewportRef}
            className={[
              "overflow-auto rounded-xl bg-slate-950 p-3 font-mono text-sm leading-5 text-slate-100",
              fillHeight ? "min-h-[240px] flex-1" : "max-h-[360px]",
            ].join(" ")}
          >
            {loading && !logContent ? (
              <div className="flex min-h-[180px] items-center justify-center"><Spin size="small" /></div>
            ) : logContent ? (
              logLines.map((line, index) => <div key={index} className="whitespace-pre-wrap break-all">{line || " "}</div>)
            ) : errorText ? (
              <div className="py-12 text-center text-red-300">{errorText}</div>
            ) : (
              <div className="py-12 text-center text-slate-400">
                {live ? "等待当前实例生成日志" : "该次执行没有可显示的日志"}
                {(onMetrics || (isFailed && onDiagnosis)) && <div className="mt-3 flex flex-wrap justify-center gap-2">
                  {onMetrics && <Button onClick={onMetrics}>查看监控指标</Button>}
                  {isFailed && onDiagnosis && <Button onClick={onDiagnosis}>打开智能排错</Button>}
                </div>}
              </div>
            )}
          </div>
          {logPages[logPages.length - 1]?.hasNewer ? (
            <div className="my-2 text-center">
              <Button size="small" loading={newerLoading} onClick={() => void loadNewerLogs()}>
                加载更新日志
              </Button>
            </div>
          ) : null}
        </>
      )}
    </section>
  );

  const renderExecutionFlowPanel = () => renderAnalysisPanel(
    "执行流程日志",
    "按执行阶段整理任务运行过程和状态变化。原始执行日志请切换到“日志”Tab查看。",
    analysisResult?.executionFlow || [],
  );

  const renderReplayPanel = () => (
    <section className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-sm font-semibold text-slate-800">操作可视化回放</div>
          <div className="mt-1 text-sm text-slate-400">按规则将完整日志切分为不超过 10 个步骤，每步保留全部原始日志</div>
        </div>
        <Button size="small" loading={replayLoading} onClick={() => void loadReplay()}>
          {replayResult ? "重新加载回放" : "加载回放"}
        </Button>
      </div>
      {replayResult ? (
        <div className="grid gap-4 lg:grid-cols-[220px_minmax(0,1fr)]">
          <div className="space-y-2">
            {replayResult.sections.map((section, index) => {
              const firstPosition = replayPositions.findIndex((position) => position.sectionIndex === index);
              const active = currentReplay?.sectionIndex === index;
              return (
                <button
                  type="button"
                  key={section.id}
                  onClick={() => { setReplayPlaying(false); setReplayCursor(Math.max(firstPosition, 0)); }}
                  className={["w-full rounded-lg border px-3 py-2 text-left transition", active ? "border-blue-400 bg-blue-50" : "border-slate-200 bg-white hover:bg-slate-50"].join(" ")}
                >
                  <div className="flex items-center justify-between gap-2 text-sm font-semibold text-slate-700">
                    <span>{index + 1}. {section.title}</span><Tag className="!mr-0">{section.steps[0]?.logs?.length || section.steps.length} 行</Tag>
                  </div>
                  <div className="mt-1 text-[14px] text-slate-400">{formatTime(section.startTime)} → {formatTime(section.endTime)}</div>
                </button>
              );
            })}
          </div>
          <div className="min-w-0">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <Button size="small" type="primary" icon={replayPlaying ? <PauseOutlined /> : <PlayCircleOutlined />} onClick={() => setReplayPlaying((current) => !current)}>
                {replayPlaying ? "暂停" : "播放"}
              </Button>
              <Button size="small" onClick={() => { setReplayPlaying(false); setReplayCursor((current) => Math.max(0, current - 1)); }}>上一步</Button>
              <Button size="small" onClick={() => { setReplayPlaying(false); setReplayCursor((current) => Math.min(replayPositions.length - 1, current + 1)); }}>下一步</Button>
              <span className="text-sm text-slate-400">第 {replayCursor + 1} / {replayPositions.length} 步</span>
            </div>
            <input type="range" min={0} max={Math.max(0, replayPositions.length - 1)} value={replayCursor} onChange={(event) => { setReplayPlaying(false); setReplayCursor(Number(event.target.value)); }} className="mb-3 w-full accent-[#315efb]" aria-label="操作回放进度" />
            <ReplayStepView step={currentReplay?.step} sectionTitle={currentReplay?.section.title} />
          </div>
        </div>
      ) : (
        <div className="py-8 text-center text-sm text-slate-400">点击“加载回放”生成命名阶段</div>
      )}
    </section>
  );

  const renderDiagnosisPanel = () => {
    const hasStreamActivity = Boolean(diagnosisLoading || diagnosisStatus || diagnosisOutput);
    const evidenceList = diagnosisResult?.evidence || [];
    const actionList = diagnosisResult?.recommendedActions || [];
    const uncertainties = diagnosisResult?.uncertainties || [];

    return (
      <section className="st-diagnosis-panel">
        <div className="st-diagnosis-header">
          <div className="st-diagnosis-header__title-row">
            <div className="st-diagnosis-header__icon">
              <RobotOutlined />
            </div>
            <div className="min-w-0">
              <div className="st-diagnosis-header__title">
                <span>智能排错</span>
                <Tag color={diagnosisResult ? "cyan" : canDiagnose ? "gold" : "default"} className="!mr-0 text-[14px]">
                  {diagnosisLoading
                    ? "定位分析中"
                    : diagnosisResult
                      ? "已完成定位"
                      : canDiagnose
                        ? "失败实例可分析"
                        : "暂不可用"}
                </Tag>
              </div>
              <div className="st-diagnosis-header__subtitle">
                基于当前实例日志、执行流程和脱敏运行配置生成结构化定位结论。
              </div>
            </div>
          </div>
          <Tooltip title={canDiagnose ? undefined : diagnosisDisabledReason}>
            <span>
              <Button
                type="primary"
                icon={diagnosisResult ? <ReloadOutlined /> : <RobotOutlined />}
                disabled={!canDiagnose || diagnosisLoading}
                loading={diagnosisLoading}
                onClick={() => void startDiagnosis()}
              >
                {diagnosisLoading ? "定位中..." : diagnosisResult ? "重新定位" : "开始故障定位"}
              </Button>
            </span>
          </Tooltip>
        </div>

        <div className="st-diagnosis-body">
          {!canDiagnose ? (
            <div className="st-diagnosis-notice">{diagnosisDisabledReason}</div>
          ) : null}

          {!hasStreamActivity && !diagnosisResult ? (
            <div className="st-diagnosis-empty">
              <RobotOutlined className="st-diagnosis-empty__icon" />
              <div className="st-diagnosis-empty__title">尚未开始故障定位</div>
              <div className="st-diagnosis-empty__desc">
                点击“开始故障定位”后将自动分析失败日志并输出根因、证据与修复建议。
              </div>
              {canDiagnose ? (
                <Button type="primary" icon={<RobotOutlined />} className="mt-2" onClick={() => void startDiagnosis()}>
                  开始故障定位
                </Button>
              ) : null}
            </div>
          ) : null}

          {hasStreamActivity ? (
            <div className={`st-diagnosis-stream${sseExpanded ? "" : " st-diagnosis-stream--collapsed"}`}>
              <button
                type="button"
                aria-expanded={sseExpanded}
                onClick={() => setSseExpanded((current) => !current)}
                className={`st-diagnosis-stream__bar st-diagnosis-stream__toggle${sseExpanded ? "" : " st-diagnosis-stream__bar--collapsed"}`}
              >
                <div className="st-diagnosis-stream__status">
                  {diagnosisLoading ? (
                    <LoadingOutlined className="text-[var(--st-color-accent)]" />
                  ) : (
                    <CheckCircleOutlined className="text-emerald-400" />
                  )}
                  <span>
                    {diagnosisLoading
                      ? diagnosisStatus || "正在接收模型 SSE 输出..."
                      : sseExpanded
                        ? diagnosisStatus || "模型 SSE 输出已完成"
                        : `${diagnosisStatus || "模型 SSE 输出已完成"}（已默认折叠，点击展开查看）`}
                  </span>
                </div>
                <span className="st-diagnosis-stream__meta-group">
                  <span className="st-diagnosis-stream__meta">
                    SSE 输出 · {diagnosisChunkCount} 段
                  </span>
                  <span className="st-diagnosis-stream__chevron">
                    {sseExpanded ? (
                      <>
                        收起 <DownOutlined />
                      </>
                    ) : (
                      <>
                        展开 <RightOutlined />
                      </>
                    )}
                  </span>
                </span>
              </button>
              {sseExpanded ? (
                <div
                  ref={streamViewportRef}
                  aria-live="polite"
                  className="st-diagnosis-stream__viewport"
                >
                  {diagnosisOutput || diagnosisStatus || "正在提取错误日志上下文并生成诊断，请稍候..."}
                  {diagnosisLoading ? (
                    <span className="ml-1 inline-block animate-pulse text-[var(--st-color-accent)]">
                      ▍
                    </span>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}

          {diagnosisResult ? (
            <div className="flex flex-col gap-4">
              <div className="st-diagnosis-meta-bar">
                <Tag color="purple" className="!mr-0 text-[14px]">
                  归因：{diagnosisResult.faultTypeLabel || diagnosisResult.faultType}
                </Tag>
                <Tag color="blue" className="!mr-0 text-[14px]">
                  类型：{diagnosisResult.faultType}
                </Tag>
                <Tag color="cyan" className="!mr-0 text-[14px]">
                  置信度 {Math.round((diagnosisResult.confidence || 0) * 100)}%
                </Tag>
                <span className="st-diagnosis-stage-pill">
                  <span className="st-diagnosis-stage-pill__label">影响阶段：</span>
                  <span>{diagnosisResult.affectedStage || "未明确"}</span>
                </span>
              </div>

              <div className="st-diagnosis-cause">
                <div className="st-diagnosis-cause__header">
                  <div className="st-diagnosis-cause__badge">
                    <ExclamationCircleOutlined />
                  </div>
                  <div className="st-diagnosis-cause__title">错误原因</div>
                </div>
                <div className="st-diagnosis-cause__text">
                  {diagnosisResult.rootCause || "暂无明确原因"}
                </div>
              </div>

              <div className="st-diagnosis-grid">
                <div className="st-diagnosis-card">
                  <div className="st-diagnosis-card__header">
                    <span className="st-diagnosis-card__title">证据</span>
                    <span className="st-diagnosis-card__count">{evidenceList.length} 项</span>
                  </div>
                  {evidenceList.length > 0 ? (
                    <div className="st-diagnosis-list">
                      {evidenceList.map((item, index) => (
                        <div key={index} className="st-diagnosis-evidence-item">
                          <span className="st-diagnosis-evidence-item__dot" />
                          <span className="min-w-0 flex-1">{item}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-sm text-[var(--st-color-text-muted)]">暂无补充证据</div>
                  )}
                </div>

                <div className="st-diagnosis-card">
                  <div className="st-diagnosis-card__header">
                    <span className="st-diagnosis-card__title">建议动作</span>
                    <span className="st-diagnosis-card__count">{actionList.length} 项</span>
                  </div>
                  {actionList.length > 0 ? (
                    <div className="st-diagnosis-list">
                      {actionList.map((item, index) => (
                        <div key={index} className="st-diagnosis-action-item">
                          <span className="st-diagnosis-action-item__index">{index + 1}</span>
                          <span className="min-w-0 flex-1">{String(item).replace(/^\d+\.\s*/, "")}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-sm text-[var(--st-color-text-muted)]">暂无建议动作</div>
                  )}
                </div>
              </div>

              {uncertainties.length > 0 ? (
                <div className="st-diagnosis-uncertainties">
                  <div className="st-diagnosis-uncertainties__title">待进一步确认</div>
                  <div className="st-diagnosis-list">
                    {uncertainties.map((item, index) => (
                      <div key={index} className="st-diagnosis-evidence-item">
                        <span className="st-diagnosis-evidence-item__dot" />
                        <span className="min-w-0 flex-1">{item}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

            </div>
          ) : null}
        </div>
      </section>
    );
  };

  const content =
    view === "logs"
      ? renderLogPanel()
      : view === "operation"
        ? renderAnalysisPanel("操作行为记录", "按时间、操作、目标和状态展示任务行为规则命中记录。", analysisResult?.operationRecords || [])
        : view === "snapshot"
          ? renderAnalysisPanel("数据读取快照", "展示日志中识别出的数据读取、写入和快照信息。", analysisResult?.dataSnapshots || [])
          : view === "execution"
            ? renderExecutionFlowPanel()
            : view === "timeline"
              ? renderAnalysisPanel("操作时序记录", "按时间顺序还原任务各阶段的操作先后关系。", analysisResult?.timeline || [])
              : view === "replay"
                ? renderReplayPanel()
                : renderDiagnosisPanel();

  return (
    <div
      className={
        fillHeight ? "flex h-full min-h-0 flex-col space-y-4" : "space-y-4"
      }
    >
      {content}
    </div>
  );
};

export default TaskLogObservability;
