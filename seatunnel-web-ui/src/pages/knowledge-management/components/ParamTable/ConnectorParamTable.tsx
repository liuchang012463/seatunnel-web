import { Space, Table, Tag, Typography } from "antd";
import type { ColumnsType } from "antd/es/table";
import React from "react";
import CatalogText from "@/pages/data-source/components/CatalogText";
import { BORDER_COLOR } from "../../constants/ui";
import { ParamItem } from "../../types";
import type { ParamTableProps } from "./index";

const { Text } = Typography;

const pillStyle: React.CSSProperties = {
  borderRadius: 999,
  paddingInline: 10,
  fontSize: 14,
  lineHeight: "20px",
};

const actionStyle: React.CSSProperties = {
  fontSize: 14,
  fontWeight: 500,
  cursor: "pointer",
  padding: "4px 10px",
  borderRadius: 8,
  border: "none",
  outline: "none",
  transition: "all 180ms cubic-bezier(0.22, 1, 0.36, 1)",
  transform: "translateY(0) scale(1)",
};

const ConnectorParamTable: React.FC<ParamTableProps> = ({
  dataSource,
  loading = false,
  emptyText,
  onEdit,
  onDelete,
}) => {
  const columns: ColumnsType<ParamItem> = [
    {
      title: "连接器类型",
      dataIndex: "connectorName",
      key: "connectorName",
      width: 122,
      render: (_, record) => {
        if (record.type !== "connector") {
          return <Text type="secondary">-</Text>;
        }

        return (
          <div className="min-w-0 py-1">
            <div className="flex items-center gap-2">
              <span
                className="truncate text-[14px] font-semibold leading-[22px]"
                style={{ color: "var(--st-color-accent)" }}
                title={record.connectorName || "-"}
              >
                {record.connectorName || "-"}
              </span>
            </div>

            {record.connectorType ? (
              <div className="mt-1 text-[14px] leading-5 text-[var(--st-color-text-muted)]">
                类型：{record.connectorType}
              </div>
            ) : null}
          </div>
        );
      },
    },
    {
      title: "参数名",
      dataIndex: "paramName",
      key: "paramName",
      width: 146,
      render: (_, record) => (
        <div className="min-w-0">
          <div
            className="truncate text-[14px] font-semibold leading-[22px] text-[var(--st-color-text-primary)]"
            title={
              [record.paramDesc, record.defaultValue, record.exampleValue]
                .filter(Boolean)
                .join(" · ") || record.paramName
            }
          >
            {record.paramName || "-"}
          </div>
        </div>
      ),
    },
    {
      title: "说明",
      dataIndex: "paramDesc",
      key: "paramDesc",
      width: 180,
      ellipsis: true,
      render: (value: string) => <CatalogText text={value || "-"} />,
    },
    {
      title: "默认值",
      dataIndex: "defaultValue",
      key: "defaultValue",
      width: 102,
      ellipsis: true,
      render: (value?: string) =>
        value ? (
          <CatalogText text={value} className="knowledge-page__code" />
        ) : (
          <Text type="secondary">-</Text>
        ),
    },
    {
      title: "示例值",
      dataIndex: "exampleValue",
      key: "exampleValue",
      width: 102,
      ellipsis: true,
      render: (value?: string) =>
        value ? (
          <CatalogText text={value} className="knowledge-page__code" />
        ) : (
          <Text type="secondary">-</Text>
        ),
    },
    {
      title: "类型",
      dataIndex: "paramType",
      key: "paramType",
      width: 104,
      render: (_, record) =>
        record.type === "connector" ? (
          <Tag
            bordered
            style={{
              maxWidth: "100%",
              marginInlineEnd: 0,
              borderRadius: 10,
              paddingInline: 10,
              color: "var(--st-color-accent)",
              background: "rgba(63, 198, 255, 0.12)",
              borderColor: "rgba(63, 198, 255, 0.35)",
              fontSize: 14,
            }}
          >
            <CatalogText text={record.paramType || "-"} />
          </Tag>
        ) : (
          <Text type="secondary">-</Text>
        ),
    },
    {
      title: "是否必填",
      dataIndex: "required",
      key: "required",
      width: 96,
      render: (_, record) =>
        record.type === "connector" ? (
          record.required ? (
            <Tag
              bordered
              style={{
                marginInlineEnd: 0,
                borderRadius: 10,
                paddingInline: 10,
                color: "var(--st-color-error)",
                background: "rgba(255, 107, 94, 0.12)",
                borderColor: "rgba(255, 107, 94, 0.35)",
                fontSize: 14,
                fontWeight: 500,
              }}
            >
              必填
            </Tag>
          ) : (
            <Tag
              bordered
              style={{
                marginInlineEnd: 0,
                borderRadius: 10,
                paddingInline: 10,
                color: "var(--st-color-text-secondary)",
                background: "var(--st-color-bg-control)",
                borderColor: "var(--st-color-line)",
                fontSize: 14,
              }}
            >
              非必填
            </Tag>
          )
        ) : (
          <Text type="secondary">-</Text>
        ),
    },
    {
      title: "操作",
      key: "action",
      width: 128,
      render: (_: unknown, record: ParamItem) => (
        <Space size={8}>
          <button
            type="button"
            className="connector-param-table__action connector-param-table__action--edit"
            onClick={() => onEdit(record)}
            style={{
              ...actionStyle,
              color: "var(--st-color-accent)",
              background: "rgba(63, 198, 255, 0.1)",
            }}
          >
            编辑
          </button>

          <button
            type="button"
            className="connector-param-table__action connector-param-table__action--delete"
            onClick={() => onDelete(record)}
            style={{
              ...actionStyle,
              color: "var(--st-color-error)",
              background: "rgba(255, 107, 94, 0.1)",
            }}
          >
            删除
          </button>
        </Space>
      ),
    },
  ];
  const scrollWidth = columns.reduce((total, column) => total + Number(column.width), 0);

  return (
    <div
      className="knowledge-page__table overflow-hidden rounded-[8px]"
      style={{
        border: `1px solid ${BORDER_COLOR}`,
        background: "var(--st-color-bg-panel)",
        boxShadow: "0 10px 30px rgba(0, 15, 21, 0.35)",
      }}
    >
      <Table<ParamItem>
        rowKey="id"
        loading={loading}
        columns={columns}
        dataSource={dataSource}
        pagination={false}
        locale={{ emptyText }}
        scroll={{ x: scrollWidth, y: "100%" }}
        tableLayout="fixed"
      />

    </div>
  );
};

export default ConnectorParamTable;
