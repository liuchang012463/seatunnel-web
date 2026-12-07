import {
  hasSchemaFields,
  isLocalFileFormat,
} from '../panel/components/SourcePanel/localFile';
import {
  getHttpSchemaFieldNamesWithoutType,
  isHttpJsonSourceNode,
} from '@/pages/common/workflow/httpSchemaValidation';

export type CheckLevel = "error" | "warning";

export interface CheckItem {
  nodeId: string;
  nodeType: string;
  level: CheckLevel;
  message: string;
  title?: string;
  dbType?: string;
  componentType?: string;
  field?: string;
}

export interface NodeCheckGroup {
  nodeId: string;
  nodeType: string;
  title?: string;
  dbType?: string;
  items: CheckItem[];
  componentType?: string;
}

export type NodeCheckRule = (node: any) => CheckItem | null;

const getNodeMeta = (node: any) => ({
  nodeId: node?.id,
  nodeType: node?.data?.nodeType || "",
  componentType: node?.data?.componentType || "",
  title: node?.data?.title,
  dbType: node?.data?.dbType,
});

const getConfig = (node: any) => node?.data?.config || {};

const isElasticsearchNode = (node: any) =>
  String(node?.data?.dbType || "").toUpperCase() === "ELASTICSEARCH";

const isNonTabularSourceNode = (node: any) =>
  ["HTTP", "KAFKA", "ELASTICSEARCH"].includes(
    String(node?.data?.dbType || "").toUpperCase()
  );

export const isWebUploadSourceNode = (node: any) =>
  String(node?.data?.config?.sourceMode || '').toUpperCase() === 'WEB_UPLOAD';

/** Reusable object-storage file source used by FILE_INGEST tasks. */
export const isFileResourceSourceNode = (node: any) =>
  String(node?.data?.config?.sourceMode || '').toUpperCase() === 'FILE_RESOURCE';

const isManagedFileSourceNode = (node: any) =>
  isWebUploadSourceNode(node) || isFileResourceSourceNode(node);

const hasElasticsearchTarget = (config: any) => {
  const directTarget = [
    config.index,
    config.targetIndex,
    config.targetTableName,
    config.table,
  ].some((value) => String(value || "").trim());

  if (directTarget) return true;

  return (
    Array.isArray(config.index_list) &&
    config.index_list.some((item: any) => {
      const index = item && typeof item === "object" ? item.index : item;
      return String(index || "").trim();
    })
  );
};

const hasElasticsearchSourceIndex = (config: any) => {
  if (String(config.index || "").trim()) return true;

  return (
    Array.isArray(config.index_list) &&
    config.index_list.some((item: any) => {
      const index = item && typeof item === "object" ? item.index : item;
      return String(index || "").trim();
    })
  );
};

const buildWarning = (node: any, field: string, message: string): CheckItem => ({
  ...getNodeMeta(node),
  level: "warning",
  field,
  message,
});

const buildError = (node: any, field: string, message: string): CheckItem => ({
  ...getNodeMeta(node),
  level: "error",
  field,
  message,
});

export const groupCheckListByNode = (
  list: CheckItem[]
): NodeCheckGroup[] => {
  const map = new Map<string, NodeCheckGroup>();

  list.forEach((item) => {
    const key = item.nodeId;
    if (!map.has(key)) {
      map.set(key, {
        nodeId: item.nodeId,
        nodeType: item.nodeType,
        componentType: item.componentType,
        title: item.title,
        dbType: item.dbType,
        items: [],
      });
    }
    map.get(key)!.items.push(item);
  });

  return Array.from(map.values());
};

const sourceRules: NodeCheckRule[] = [
  (node) => {
    const config = getConfig(node);
    if (isWebUploadSourceNode(node)) {
      if (!String(config.uploadSessionId || '').trim()) {
        return buildWarning(node, 'uploadSessionId', '请先准备本地文件上传会话');
      }
      return null;
    }
    if (isFileResourceSourceNode(node)) {
      if (!String(config.fileResourceId || '').trim()) {
        return buildWarning(node, 'fileResourceId', '请先选择平台文件库中的文件');
      }
      return null;
    }
    if (!config.dataSourceId) {
      return buildWarning(node, "dataSourceId", "缺少源端数据源配置");
    }
    return null;
  },
  (node) => {
    const config = getConfig(node);
    if (isManagedFileSourceNode(node)) {
      if (isFileResourceSourceNode(node)) {
        return null;
      }
      const assets = Array.isArray(config.uploadedAssets) ? config.uploadedAssets : [];
      if (assets.length === 0) {
        return buildWarning(node, 'uploadedAssets', '请先上传本地文件');
      }
      return null;
    }
    if (isNonTabularSourceNode(node)) {
      return null;
    }
    if (!config.readMode) {
      return buildWarning(node, "readMode", "请选择读取方式");
    }
    return null;
  },
  (node) => {
    const config = getConfig(node);
    if (isManagedFileSourceNode(node)) {
      const format = String(config.fileFormatType || '').toLowerCase();
      const validFormat = isFileResourceSourceNode(node)
        ? ['csv', 'excel', 'json', 'text', 'duckdb', 'sqlite'].includes(format)
        : isLocalFileFormat(format);
      if (!validFormat) {
        return buildWarning(
          node,
          'fileFormatType',
          isFileResourceSourceNode(node)
            ? '请选择 CSV、Excel、JSON、Text、DuckDB 或 SQLite 文件格式'
            : '请选择 CSV、Excel、JSON 或 Text 文件格式',
        );
      }
      return null;
    }
    if (isElasticsearchNode(node)) {
      if (!hasElasticsearchSourceIndex(config)) {
        return buildWarning(node, "index", "请选择来源索引");
      }
      return null;
    }
    if (isNonTabularSourceNode(node)) {
      return null;
    }
    if (config.readMode === "table" && !config.table) {
      return buildWarning(node, "table", "按表读取时必须选择源表");
    }
    return null;
  },
  (node) => {
    const config = getConfig(node);
    if (isManagedFileSourceNode(node)) {
      if (['json', 'excel'].includes(String(config.fileFormatType || '').toLowerCase())
          && !hasSchemaFields(config.schema)) {
        return buildWarning(node, 'schema', 'JSON 和 Excel 来源必须配置字段 Schema');
      }
      return null;
    }
    if (isNonTabularSourceNode(node)) {
      return null;
    }
    if (config.readMode === "sql" && !String(config.sql || "").trim()) {
      return buildWarning(node, "sql", "自定义 SQL 不能为空");
    }
    return null;
  },
  (node) => {
    if (!isHttpJsonSourceNode(node)) {
      return null;
    }
    const config = getConfig(node);
    const fieldNames = getHttpSchemaFieldNamesWithoutType(config.schema);
    if (fieldNames.length > 0) {
      return buildError(
        node,
        "schema",
        `HTTP 来源字段 [${fieldNames.join(", ")}] 未设置类型，请在来源节点 Schema 中逐个选择类型`
      );
    }
    return null;
  },
  (node) => {
    const config = getConfig(node);
    if (!config.pluginOutput) {
      return buildWarning(node, "pluginOutput", "缺少 source 输出标识");
    }
    return null;
  },
];

const transformRules: NodeCheckRule[] = [
  (node) => {
    const config = getConfig(node);

    if (!config.pluginInput) {
      return buildWarning(
        node,
        "pluginInput",
        "缺少上游输入配置"
      );
    }

    return null;
  },

  (node) => {
    const config = getConfig(node);

    if (!config.pluginOutput) {
      return buildWarning(
        node,
        "pluginOutput",
        "缺少下游输出配置"
      );
    }

    return null;
  },

  (node) => {
    const componentType =
      node?.data?.componentType;

    const config = getConfig(node);

    if (
      componentType === "SQL" &&
      !String(config.sql || "").trim()
    ) {
      return buildWarning(
        node,
        "sql",
        "SQL 转换脚本不能为空"
      );
    }

    return null;
  },
];

const sinkRules: NodeCheckRule[] = [
  (node) => {
    const config = getConfig(node);
    if (!config.dataSourceId) {
      return buildWarning(node, "dataSourceId", "缺少目标数据源配置");
    }
    return null;
  },
  (node) => {
    const config = getConfig(node);
    if (!config.writeMode) {
      return buildWarning(node, "writeMode", "请选择写入模式");
    }
    return null;
  },
  (node) => {
    const config = getConfig(node);

    if (isElasticsearchNode(node)) {
      if (!hasElasticsearchTarget(config)) {
        return buildWarning(node, "index", "请选择目标索引");
      }
      return null;
    }

    if (config.autoCreateTable) {
      if (!String(config.targetTableName || "").trim()) {
        return buildWarning(node, "targetTableName", "自动建表时必须填写目标表名");
      }
      return null;
    }

    if (!config.targetMode) {
      return buildWarning(node, "targetMode", "请选择目标写入方式");
    }

    if (config.targetMode === "table" && !config.table) {
      return buildWarning(node, "table", "按表写入时必须选择目标表");
    }

    if (config.targetMode === "sql" && !String(config.sql || "").trim()) {
      return buildWarning(node, "sql", "自定义写入 SQL 不能为空");
    }

    return null;
  },
  (node) => {
    const config = getConfig(node);
    if (config.writeMode === "upsert" && !String(config.primaryKey || "").trim()) {
      return buildWarning(node, "primaryKey", "Upsert 模式下必须填写主键字段");
    }
    return null;
  },
  (node) => {
    const config = getConfig(node);
    if (!config.pluginInput) {
      return buildWarning(node, "pluginInput", "缺少 sink 输入标识");
    }
    return null;
  },
];

export const nodeRuleMap: Record<string, NodeCheckRule[]> = {
  source: sourceRules,
  transform: transformRules,
  sink: sinkRules,
};

export const generateCheckList = (nodes: any[]): CheckItem[] => {
  const result: CheckItem[] = [];

  nodes.forEach((node) => {
    const nodeType = node?.data?.nodeType;
    const rules = nodeRuleMap[nodeType];
    if (!rules) return;

    rules.forEach((rule) => {
      try {
        const r = rule(node);
        if (r) result.push(r);
      } catch (error) {
        result.push({
          ...getNodeMeta(node),
          level: "error",
          message: "节点校验执行异常",
        });
      }
    });
  });

  return result;
};

export const classifyCheckResult = (list: CheckItem[]) => ({
  errors: list.filter((i) => i.level === "error"),
  warnings: list.filter((i) => i.level === "warning"),
  total: list.length,
});
