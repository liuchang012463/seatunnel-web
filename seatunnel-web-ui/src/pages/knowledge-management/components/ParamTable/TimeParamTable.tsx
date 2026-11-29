import { Button, Space, Table, Tag, Typography } from "antd";
import type { ColumnsType } from "antd/es/table";
import React from "react";
import CatalogText from "@/pages/data-source/components/CatalogText";
import { BORDER_COLOR } from "../../constants/ui";
import { ParamItem, TimeParamItem } from "../../types";
import type { ParamTableProps } from "./index";

const { Text } = Typography;

const sourceTextMap: Record<string, string> = {
  SYSTEM: "系统内置",
  CUSTOM: "自定义",
};

const valueTypeTextMap: Record<string, string> = {
  FIXED: "固定值",
  DYNAMIC: "动态表达式",
};

const TimeParamTable: React.FC<ParamTableProps> = ({
  dataSource,
  loading,
  emptyText,
  onEdit,
  onDelete,
}) => {
  const columns: ColumnsType<ParamItem> = [
    {
      title: "变量名",
      dataIndex: "paramName",
      key: "paramName",
      width: 142,
      render: (value: string, record) => {
        const item = record as TimeParamItem;

        return (
          <div>
            <div
              style={{
                fontWeight: 600,
                color: "var(--st-color-text-primary)",
                lineHeight: 1.4,
              }}
            >
              {value}
            </div>
            <div
              style={{
                marginTop: 6,
                display: "flex",
                alignItems: "center",
                gap: 6,
              }}
            >
              <Tag
                style={{
                  marginInlineEnd: 0,
                  borderRadius: 2,
                  color:
                    item.variableSource === "SYSTEM"
                      ? "var(--st-color-accent-strong)"
                      : "var(--st-color-accent)",
                  background: "var(--st-color-bg-selected)",
                  borderColor: "var(--st-color-border)",
                }}
              >
                {sourceTextMap[item.variableSource] || item.variableSource}
              </Tag>

              {item.enabled === false && (
                <Tag
                  style={{
                    marginInlineEnd: 0,
                    borderRadius: 2,
                    color: "var(--st-color-text-muted)",
                    background: "var(--st-color-bg-control)",
                    borderColor: "var(--st-color-border)",
                  }}
                >
                  已停用
                </Tag>
              )}
            </div>
          </div>
        );
      },
    },
    {
      title: "说明",
      dataIndex: "paramDesc",
      key: "paramDesc",
      width: 188,
      ellipsis: true,
      render: (value: string) => <CatalogText text={value || "-"} />,
    },
    {
      title: "取值方式",
      dataIndex: "valueType",
      key: "valueType",
      width: 116,
      render: (value: string) => (
        <Tag color={value === "DYNAMIC" ? "success" : "default"}>
          {valueTypeTextMap[value] || value || "-"}
        </Tag>
      ),
    },
    {
      title: "格式",
      dataIndex: "timeFormat",
      key: "timeFormat",
      width: 192,
      render: (value?: string) =>
        value ? (
          <Tag color="processing" style={{ maxWidth: "100%", marginInlineEnd: 0 }}>
            <CatalogText text={value} />
          </Tag>
        ) : (
          <Text type="secondary">-</Text>
        ),
    },
    {
      title: "默认值",
      dataIndex: "defaultValue",
      key: "defaultValue",
      width: 104,
      ellipsis: true,
      render: (value?: string) =>
        value ? <CatalogText text={value} className="knowledge-page__code" /> : <Text type="secondary">-</Text>,
    },
    {
      title: "动态表达式",
      dataIndex: "expression",
      key: "expression",
      width: 124,
      ellipsis: true,
      render: (value?: string) =>
        value ? <CatalogText text={value} className="knowledge-page__code" /> : <Text type="secondary">-</Text>,
    },
    {
      title: "示例值",
      dataIndex: "exampleValue",
      key: "exampleValue",
      width: 104,
      ellipsis: true,
      render: (value?: string) =>
        value ? <CatalogText text={value} className="knowledge-page__code" /> : <Text type="secondary">-</Text>,
    },
    {
      title: "操作",
      key: "action",
      width: 136,
      fixed: "right",
      render: (_: unknown, record: ParamItem) => {
        const item = record as TimeParamItem;
        const isSystem = item.variableSource === "SYSTEM";

        return (
          <Space size={4} className="knowledge-page__time-actions">
            <Button type="link" size="small" onClick={() => onEdit(record)}>
              {isSystem ? "查看" : "编辑"}
            </Button>
            {!isSystem && (
              <Button danger type="link" size="small" onClick={() => onDelete(record)}>
                删除
              </Button>
            )}
          </Space>
        );
      },
    },
  ];
  const scrollWidth = columns.reduce((total, column) => total + Number(column.width), 0);

  return (
    <div
      className="knowledge-page__table"
      style={{
        border: `1px solid ${BORDER_COLOR}`,
        borderRadius: 20,
        overflow: "hidden",
        background: "var(--st-color-bg-panel)",
      }}
    >
      <Table<ParamItem>
        rowKey="id"
        loading={loading}
        columns={columns}
        dataSource={dataSource}
        pagination={false}
        locale={{ emptyText }}
        tableLayout="fixed"
        scroll={{ x: scrollWidth, y: "100%" }}
      />
    </div>
  );
};

export default TimeParamTable;
