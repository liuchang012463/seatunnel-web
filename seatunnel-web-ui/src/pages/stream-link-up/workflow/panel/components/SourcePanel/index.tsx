import AdvancedConfig from "@/components/AdvancedConfig";
import QualityDetail from "@/pages/batch-link-up/DataViewSQL";
import { validateServerIdRange } from "@/pages/stream-link-up/config/serverId";
import {
  Button,
  Divider,
  DatePicker,
  Input,
  InputNumber,
  Segmented,
  Select,
  Tooltip,
} from "antd";
import { BarChart3, Database, Eye, Info } from "lucide-react";
import { memo, useRef } from "react";
import dayjs from "dayjs";
import PanelShell from "../PanelShell";
import ExtraParamsConfig from "./ExtraParamsConfig";
import { useSourcePanelLogic } from "./hooks/useSourcePanelLogic";
import KafkaNodeConfig from "@/pages/common/workflow/KafkaNodeConfig";
import HttpNodeConfig from "@/pages/common/workflow/HttpNodeConfig";
import ElasticsearchNodeConfig from "@/pages/common/workflow/ElasticsearchNodeConfig";
import "./index.less";

interface Props {
  selectedNode: any;
  onClose: () => void;
  onNodeDataChange: (nodeId: string, newData: any) => void;
  scheduleConfig: any;
}

const MYSQL_STARTUP_MODE_OPTIONS = [
  {
    label: "initial",
    value: "initial",
    shortDesc: "全量 + 增量",
    desc: "先同步历史全量数据，再继续同步增量 binlog",
  },
  {
    label: "latest",
    value: "latest",
    shortDesc: "仅新增变更",
    desc: "从最新 binlog 位点开始，只同步启动后的新增变更",
  },
  {
    label: "specific",
    value: "specific",
    shortDesc: "指定 binlog",
    desc: "从指定 binlog 文件和 position 开始同步",
  },
  {
    label: "timestamp",
    value: "timestamp",
    shortDesc: "指定时间戳",
    desc: "从指定时间戳开始同步",
  },
];

const POSTGRES_STARTUP_MODE_OPTIONS = [
  { label: "initial", value: "initial", shortDesc: "全量 + 增量", desc: "先读取快照，再读取 WAL 增量" },
  { label: "earliest", value: "earliest", shortDesc: "最早位点", desc: "从可用的最早逻辑复制位点读取" },
  { label: "latest", value: "latest", shortDesc: "仅新增变更", desc: "从最新逻辑复制位点开始读取" },
];

function SourcePanel({
  selectedNode,
  onClose,
  onNodeDataChange,
  scheduleConfig,
}: Props) {
  const qualityDetailRef = useRef<any>(null);
  const isKafka = String(selectedNode?.data?.dbType || "").toUpperCase() === "KAFKA";
  const isHttp = String(selectedNode?.data?.dbType || "").toUpperCase() === "HTTP";
  const isElasticsearch = String(selectedNode?.data?.dbType || "").toUpperCase() === "ELASTICSEARCH";

  const {
    title,
    dbType,
    description,
    dataSourceId,
    table,
    extraParams,
    dataSourceOptions,
    tableOptions,
    tableLoading,
    updateNode,
    handleDataSourceChange,
    handlePreview,
    viewLoading,
    handleResolveColumns,
  } = useSourcePanelLogic({
    selectedNode,
    onNodeDataChange,
    qualityDetailRef,
    scheduleConfig,
  });

  const sourceConfig = selectedNode?.data?.config || {};
  const isPostgresCdc =
    String(sourceConfig.pluginName || "").toUpperCase() === "POSTGRESQL-CDC" ||
    String(selectedNode?.data?.dbType || "").toUpperCase() === "POSTGRE_SQL";
  const startupModeOptions = isPostgresCdc
    ? POSTGRES_STARTUP_MODE_OPTIONS
    : MYSQL_STARTUP_MODE_OPTIONS;

  const startupMode = sourceConfig.startupMode || "initial";
  const startupSpecificOffsetFile =
    sourceConfig.startupSpecificOffsetFile || "";
  const startupSpecificOffsetPos = sourceConfig.startupSpecificOffsetPos;
  const startupTimestamp = sourceConfig.startupTimestamp;
  // 已有任务可能保存了空串或无效时间，不能将其回显为 Unix 纪元。
  const timestampMillis = typeof startupTimestamp === "number"
    || (typeof startupTimestamp === "string" && startupTimestamp.trim() !== "")
    ? Number(startupTimestamp)
    : NaN;
  const startupDate = Number.isFinite(timestampMillis) ? dayjs(timestampMillis) : null;
  const serverId = sourceConfig.serverId || sourceConfig["server-id"] || "";
  const serverTimeZone = sourceConfig.serverTimeZone || "";
  const slotName = sourceConfig.slotName || sourceConfig["slot.name"] || "";
  const publicationName = sourceConfig.publicationName || "";
  const publicationMissing = !String(publicationName).trim();

  const resetSchemaMeta = {
    outputSchema: [],
    schemaStatus: "idle",
    schemaError: "",
  };

  const handleStartupModeChange = (value: string) => {
    updateNode(
      {
        startupMode: value,
        startupSpecificOffsetFile:
          value === "specific" ? startupSpecificOffsetFile : undefined,
        startupSpecificOffsetPos:
          value === "specific" ? startupSpecificOffsetPos : undefined,
        startupTimestamp: value === "timestamp" ? startupTimestamp : undefined,
      },
      undefined,
      resetSchemaMeta
    );
  };

  if (isKafka || isHttp || isElasticsearch) {
    return (
      <PanelShell
        eyebrow="Source Config"
        title="来源配置"
        badge="输入节点"
        desc={`${isHttp ? "HTTP" : isElasticsearch ? "Elasticsearch" : "Kafka"} 节点不支持关系型表、SQL、列解析或数据预览`}
        heroTitle={title}
        heroDesc={description}
        heroTag="来源"
        dbType={dbType}
        onClose={onClose}
        footer={<button type="button" className="workflow-panel__btn workflow-panel__btn--ghost" onClick={onClose}>关闭</button>}
      >
        <section className="workflow-panel__section">
          <div className="workflow-panel__group">
            <div className="workflow-panel__group-kicker">数据源</div>
            <Select
              value={dataSourceId}
              onChange={handleDataSourceChange}
              options={dataSourceOptions}
              placeholder={`请选择 ${isHttp ? "HTTP" : isElasticsearch ? "Elasticsearch" : "Kafka"} 数据源`}
              showSearch
              optionFilterProp="label"
              style={{ width: "100%" }}
            />
          </div>
          <div className="workflow-panel__divider" />
          <div className="workflow-panel__group">
            <div className="workflow-panel__group-kicker">
              {isHttp ? "HTTP 请求、分页与轮询设置" : isElasticsearch ? "Elasticsearch 查询设置" : "Kafka 消费设置"}
            </div>
            {isHttp ? (
              <HttpNodeConfig
                streaming
                config={sourceConfig}
                onChange={(patch) => updateNode(patch)}
              />
            ) : isKafka ? (
              <KafkaNodeConfig
                role="source"
                config={sourceConfig}
                topicOptions={tableOptions}
                topicLoading={tableLoading}
                onChange={(patch) => updateNode(patch)}
              />
            ) : (
              <ElasticsearchNodeConfig
                role="source"
                config={sourceConfig}
                indexOptions={tableOptions}
                indexLoading={tableLoading}
                onChange={(patch) => updateNode(patch)}
              />
            )}
          </div>
          {isElasticsearch && (
            <>
              <div className="workflow-panel__divider" />
              <AdvancedConfig>
                <ExtraParamsConfig
                  params={extraParams}
                  onParamsChange={(params) => updateNode({ extraParams: params })}
                  selectedNode={selectedNode}
                  hideHeader
                />
              </AdvancedConfig>
            </>
          )}
        </section>
      </PanelShell>
    );
  }

  return (
    <>
      <PanelShell
        eyebrow="Source Config"
        title="来源配置"
        badge="CDC 输入节点"
        desc="修改后会实时同步到当前画布节点"
        heroTitle={title}
        heroDesc={description}
        heroTag="实时来源"
        dbType={dbType}
        onClose={onClose}
        footer={
          <button
            type="button"
            className="px-3 py-1.5 rounded-lg text-sm font-semibold text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition"
            onClick={onClose}
          >
            关闭
          </button>
        }
      >
        {/* SECTION */}
        <section
          className="mb-3 p-3 rounded-2xl  bg-white space-y-4"
          style={{ border: "1px solid #ebeff5" }}
        >
          {/* ================= 数据源 ================= */}
          <div className="space-y-3">
            <div className="text-[14px] font-semibold text-slate-400 tracking-wide">
              数据源
            </div>

            {/* 匹配面板的 flex 收缩规则，避免长数据源名撑开卡片。 */}
            <div
              className="workflow-panel__meta-card flex items-center gap-3 p-3 rounded-2xl bg-gradient-to-b from-slate-50 to-slate-100"
              style={{ border: "1px solid #ebeff5" }}
            >
              <div className="w-9 h-9 flex items-center justify-center rounded-xl bg-white border border-slate-200 text-indigo-500">
                <Database size={16} />
              </div>

              <Select
                value={dataSourceId}
                onChange={handleDataSourceChange}
                options={dataSourceOptions}
                placeholder="请选择来源数据源"
                showSearch
                className="workflow-panel__antd-select w-full"
              />
            </div>
          </div>

          <div className="h-px bg-slate-100" />

          {/* ================= 读取方式 ================= */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="text-[14px] font-semibold text-slate-400 tracking-wide">
                读取方式
              </div>

              <div className="flex items-center ">
                <Tooltip title="预览读取结果">
                  <Button
                    size="small"
                    type="text"
                    icon={<Eye size={14} />}
                    style={{
                      fontSize: 14,
                    }}
                    onClick={handlePreview}
                    loading={viewLoading}
                  >
                    预览
                  </Button>
                </Tooltip>

                <Divider
                  type="vertical"
                  style={{ padding: 0, margin: "0 4px" }}
                />

                <Tooltip title="解析字段">
                  <Button
                    size="small"
                    style={{
                      fontSize: 14,
                    }}
                    type="text"
                    icon={<BarChart3 size={14} />}
                    onClick={handleResolveColumns}
                  >
                    字段解析
                  </Button>
                </Tooltip>
              </div>
            </div>

            <Select
              value={table}
              onChange={(value) =>
                updateNode({
                  table: value,
                  tableNames: value ? [value] : [],
                })
              }
              showSearch
              options={tableOptions}
              loading={tableLoading}
              placeholder="请选择 CDC 表"
              className="w-full"
            />
          </div>

          <div className="h-px bg-slate-100" />

          {/* ================= 启动模式 ================= */}
          <div className="space-y-3">
            <div>
              <div className="flex items-center gap-1.5">
                <div className="text-[14px] font-semibold text-slate-400 tracking-wide">
                  启动模式
                </div>

                <Tooltip title="控制 CDC 数据同步的起始方式，例如全量、增量或指定位点">
                  <Info
                    size={14}
                    className="text-slate-400 cursor-pointer hover:text-slate-600 transition"
                  />
                </Tooltip>
              </div>
            </div>

            <div className="p-1 rounded-2xl border border-slate-200 bg-slate-50">
              <Segmented
                block
                value={startupMode}
                onChange={(v) => handleStartupModeChange(String(v))}
                options={startupModeOptions.map((item) => ({
                  value: item.value,
                  label: (
                    <div className="flex h-[54px] flex-col items-center justify-center">
                      <div className="text-[14px] font-semibold">
                        {item.shortDesc}
                      </div>
                    </div>
                  ),
                }))}
                className="w-full"
              />
            </div>

            {!isPostgresCdc && startupMode === "specific" && (
              <div className="grid grid-cols-2 gap-3">
                <Input
                  value={startupSpecificOffsetFile}
                  placeholder="mysql-bin.000001"
                  onChange={(e) =>
                    updateNode({ startupSpecificOffsetFile: e.target.value })
                  }
                />

                <InputNumber
                  value={startupSpecificOffsetPos}
                  style={{ width: "100%" }}
                  onChange={(v) => updateNode({ startupSpecificOffsetPos: v })}
                />
              </div>
            )}

            {!isPostgresCdc && startupMode === "timestamp" && (
              <DatePicker
                aria-label="开始读取时间"
                showTime
                format="YYYY-MM-DD HH:mm:ss"
                value={startupDate?.isValid() ? startupDate : null}
                className="w-full"
                placeholder="选择开始读取时间"
                onChange={(value) => updateNode({ startupTimestamp: value?.valueOf() ?? null })}
              />
            )}
          </div>

          <div className="h-px bg-slate-100" />

          {isPostgresCdc && publicationMissing && (
            <p className="m-0 text-sm text-[var(--st-color-warning)]">请在高级配置填写复制发布名称后再保存。</p>
          )}
          <AdvancedConfig>
            <div className="space-y-3">
              {isPostgresCdc ? (
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <div className="text-[14px] font-semibold text-slate-400 tracking-wide">逻辑复制槽</div>
                    <Input
                      value={slotName}
                      placeholder="orders_sync"
                      onChange={(e) => updateNode({ slotName: e.target.value, "slot.name": e.target.value.trim() || undefined })}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <div className="text-[14px] font-semibold text-slate-400 tracking-wide">
                      <span className="mr-1 text-rose-500">*</span>复制发布名称
                    </div>
                    <Input
                      value={publicationName}
                      placeholder="orders_sync_pub"
                      status={publicationMissing ? "error" : undefined}
                      onChange={(e) => updateNode({ publicationName: e.target.value })}
                    />
                    {publicationMissing && (
                      <div className="text-sm text-rose-500">请填写 复制发布名称</div>
                    )}
                  </div>
                  <div className="col-span-2 text-sm text-slate-400">
                    使用预先创建的逻辑复制槽与复制发布；任务不会自动创建或删除它们。
                  </div>
                </div>
              ) : (
              <div className="space-y-3">
                <div className="flex items-center gap-1.5">
                  <div className="text-[14px] font-semibold text-slate-400 tracking-wide">
                    读取端编号
                  </div>

                  <Tooltip title="同一 MySQL 集群内必须保证 server-id 唯一，避免多个 CDC 任务冲突">
                    <Info
                      size={14}
                      className="text-slate-400 cursor-pointer hover:text-slate-600 transition"
                    />
                  </Tooltip>
                </div>
                <Input
                  value={serverId}
                  placeholder="5400 或 5400-5408"
                  status={
                    validateServerIdRange(serverId).valid ? undefined : "error"
                  }
                  onChange={(e) =>
                    updateNode({
                      serverIdMode: "MANUAL",
                      serverId: e.target.value,
                      "server-id": e.target.value.trim() || undefined,
                    })
                  }
                  allowClear
                />
              </div>
              )}

              <div className="space-y-1.5">
                <div className="text-[14px] font-semibold text-slate-400 tracking-wide">
                  数据库时区
                </div>
                <Tooltip title="数据库服务器时区（server-time-zone），引擎默认 UTC；跨时区部署时建议显式指定">
                  <div>
                    <Input
                      value={serverTimeZone}
                      placeholder="例如 Asia/Shanghai"
                      onChange={(e) =>
                        updateNode({ serverTimeZone: e.target.value.trim() || undefined })
                      }
                      allowClear
                    />
                  </div>
                </Tooltip>
              </div>

              <div className="h-px bg-slate-100" />

              {/* ================= Extra Params ================= */}
              <ExtraParamsConfig
                params={extraParams}
                onParamsChange={(params) => updateNode({ extraParams: params })}
                selectedNode={selectedNode}
                hideHeader
              />
            </div>
          </AdvancedConfig>
        </section>
      </PanelShell>

      <QualityDetail ref={qualityDetailRef} />
    </>
  );
}

export default memo(SourcePanel);
