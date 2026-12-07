import { useEffect, useMemo, useState } from "react";
import type { OpenApiParameter, OpenApiReference, OpenApiRequestBody, OpenApiResponse } from "./operation-details";

export type HttpMethod =
  | "GET"
  | "POST"
  | "PUT"
  | "DELETE"
  | "PATCH"
  | "OPTIONS"
  | "HEAD";

export interface OpenApiTag {
  name: string;
  description?: string;
}

export interface OpenApiOperation {
  tags?: string[];
  summary?: string;
  description?: string;
  operationId?: string;
  parameters?: (OpenApiParameter | OpenApiReference)[];
  requestBody?: OpenApiRequestBody | OpenApiReference;
  responses?: Record<string, OpenApiResponse | OpenApiReference>;
}

export interface OpenApiPathItem {
  get?: OpenApiOperation;
  post?: OpenApiOperation;
  put?: OpenApiOperation;
  delete?: OpenApiOperation;
  patch?: OpenApiOperation;
  options?: OpenApiOperation;
  head?: OpenApiOperation;
  parameters?: (OpenApiParameter | OpenApiReference)[];
}

export interface OpenApiSpec {
  openapi?: string;
  info?: {
    title?: string;
    description?: string;
    version?: string;
  };
  tags?: OpenApiTag[];
  paths?: Record<string, OpenApiPathItem>;
  components?: Record<string, unknown>;
}

export interface ControllerItem {
  key: string;
  name: string;
  desc: string;
  count: number;
}

export interface ApiItem {
  id: string;
  name: string;
  path: string;
  method: HttpMethod;
  desc: string;
  controller: string;
  operationId?: string;
  operation: OpenApiOperation;
  pathParameters?: OpenApiPathItem["parameters"];
}

export interface ParsedOpenApiResult {
  title: string;
  description: string;
  version: string;
  controllers: ControllerItem[];
  apis: ApiItem[];
}

const METHOD_MAP = {
  get: "GET",
  post: "POST",
  put: "PUT",
  delete: "DELETE",
  patch: "PATCH",
  options: "OPTIONS",
  head: "HEAD",
} as const;

const businessGroups: Record<string, string> = {
  BATCH_JOB_DEFINITION_TAG: "批量任务配置",
  BATCH_JOB_INSTANCE_TAG: "批量任务实例",
  STREAMING_JOB_DEFINITION_TAG: "实时任务配置",
  STREAMING_JOB_INSTANCE_TAG: "实时任务实例",
  STREAMING_JOB_EXECUTOR_TAG: "实时任务执行",
  JOB_EXECUTOR_TAG: "批量任务执行",
  JOB_SCHEDULE_TAG: "任务调度",
  JOB_METRICS_TAG: "运行指标",
  JOB_LOG_TAG: "任务日志",
  ALARM_TAG: "告警管理",
  CONNECTOR_PARAM_META_TAG: "连接器参数字典",
  TIME_VARIABLE_TAG: "时间变量",
  DATA_SOURCE_TAG: "数据源管理",
  DATA_SOURCE_CATALOG_TAG: "数据源目录",
  DATA_SOURCE_UNIT_TAG: "数据源单位",
  DATA_SOURCE_PLUGIN_TAG: "数据源插件",
  DATA_SOURCE_TOPOLOGY_TAG: "数据拓扑",
  DATA_EXPLORATION_TAG: "数据探查",
  DATA_INVENTORY_TAG: "数据资产",
  BUSINESS_SYSTEM_TAG: "业务系统",
  OFFLINE_IMPORT_TASK_TAG: "离线导入",
  FILE_LAKE_TAG: "文件数据湖",
  DATAPACK_ATTACHMENT_TAG: "数据包答卷附件",
  FILE_RESOURCE_TAG: "平台文件库",
  FILE_UPLOAD_TAG: "文件上传",
  LAKE_WAREHOUSE_TAG: "数据湖集群",
  OPENMETADATA_SERVER_TAG: "探查引擎",
  METADATA_INTEGRATION_TAG: "元数据集成",
  MESSAGE_TAG: "消息通知",
  "unified-auth-controller": "统一用户认证",
  "users-controller": "用户管理",
  "login-controller": "登录认证",
  "seatunnel-client-controller": "引接引擎",
  "sea-tunnel-client-controller": "引接引擎",
  "streaming-job-metrics-controller": "实时运行指标",
  "lake-logical-catalog-controller": "逻辑入湖管理",
  "lake-logical-catalog-query-controller": "数据湖目录查询",
  "lake-ods-database-controller": "物理入湖管理",
  "lake-physical-table-inventory-controller": "物理入湖清单",
  "lake-unmanaged-table-binding-controller": "入湖表绑定",
  "lake-lifecycle-policy-controller": "生命周期策略",
  "lake-lifecycle-apply-controller": "生命周期策略应用",
  "lake-lifecycle-validation-controller": "生命周期策略校验",
  "lake-lifecycle-retention-preview-controller": "生命周期保留预览",
  "lake-resource-operation-controller": "入湖操作记录",
  "lake-managed-table-controller": "入湖表管理",
  "lake-recommendation-controller": "入湖推荐",
  "hocon-template-controller": "任务配置模板",
  "sea-tunnel-ai-controller": "智能助手",
};

function groupName(tag?: string) {
  return tag && Object.prototype.hasOwnProperty.call(businessGroups, tag) ? businessGroups[tag]
    : tag && /[\u3400-\u9fff]/.test(tag) ? tag : "其他接口";
}

export function parseOpenApiSpec(spec: OpenApiSpec): ParsedOpenApiResult {
  const tagMetaMap = new Map<string, string>();
  const controllerCountMap = new Map<string, number>();
  const apis: ApiItem[] = [];

  (spec.tags || []).forEach((tag) => {
    if (tag.description && /[\u3400-\u9fff]/.test(tag.description)) {
      tagMetaMap.set(groupName(tag.name), tag.description);
    }
  });

  Object.entries(spec.paths || {}).forEach(([path, pathItem]) => {
    (Object.keys(METHOD_MAP) as Array<keyof typeof METHOD_MAP>).forEach((methodKey) => {
      const operation = pathItem?.[methodKey];
      if (!operation) return;
      const method = METHOD_MAP[methodKey];
      const controllerName = groupName(operation.tags?.[0]);

      controllerCountMap.set(
        controllerName,
        (controllerCountMap.get(controllerName) || 0) + 1
      );

      apis.push({
        id: `${method}-${path}-${operation.operationId || ""}`,
        name:
          operation.summary || `${method} ${path}`,
        path,
        method,
        desc: operation.description || operation.summary || "暂无描述",
        controller: controllerName,
        operationId: operation.operationId,
        operation,
        pathParameters: pathItem.parameters,
      });
    });
  });

  const controllers: ControllerItem[] = [
    {
      key: "all",
      name: "全部接口",
      desc: "查看所有接口",
      count: apis.length,
    },
    ...Array.from(controllerCountMap.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([name, count]) => ({
        key: name,
        name,
        desc: tagMetaMap.get(name) || "",
        count,
      })),
  ];

  return {
    title: spec.info?.title || "接口管理",
    description:
      spec.info?.description || "按业务分组查看接口定义",
    version: spec.info?.version || "",
    controllers,
    apis,
  };
}

export function useOpenApiData(url: string) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [spec, setSpec] = useState<OpenApiSpec | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 8000);

    async function fetchData() {
      try {
        setLoading(true);
        setError("");

        const response = await fetch(url, { credentials: 'omit', signal: controller.signal });
        if (!response.ok) {
          throw new Error(`请求失败：${response.status}`);
        }

        const json = await response.json();
        if (!active) return;
        setSpec(json);
      } catch (e: any) {
        if (!active) return;
        setError(
          controller.signal.aborted
            ? "OpenAPI 文档请求超时，请稍后重试"
            : e?.message || "获取 OpenAPI 文档失败",
        );
      } finally {
        if (active) setLoading(false);
      }
    }

    fetchData();

    return () => {
      active = false;
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, [url, reloadKey]);

  const parsed = useMemo(() => {
    if (!spec) {
      return {
        title: "接口管理",
        description: "",
        version: "",
        controllers: [],
        apis: [],
      };
    }
    return parseOpenApiSpec(spec);
  }, [spec]);

  return {
    loading,
    error,
    rawSpec: spec,
    ...parsed,
    reload: () => setReloadKey((value) => value + 1),
  };
}
