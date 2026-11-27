import React from "react";
import {
  DeleteOutlined,
  EditOutlined,
  LinkOutlined,
} from "@ant-design/icons";
import { Button, Popconfirm, Tooltip } from "antd";
import { getHealthMeta } from "../utils";
import "./client-list-panel.less";

interface Props {
  clients: any[];
  selectedClientId?: number;
  onSelect: (id: number) => void;
  onEdit: (client: any) => void;
  onDelete: (client: any) => void;
  deleteLoadingId?: number;
}

const ClientListPanel: React.FC<Props> = ({
  clients,
  selectedClientId,
  onSelect,
  onEdit,
  onDelete,
  deleteLoadingId,
}) => {
  return (
    <div className="client-list-panel">
      <div className="client-list-panel__title">引接引擎列表</div>

      <div className="client-list-panel__items">
        {(clients || []).map((client) => {
          const active = client.id === selectedClientId;
          const itemHealth = getHealthMeta(client.healthStatus);
          const deleting = deleteLoadingId === client.id;

          return (
            <div
              key={client.id}
              className={[
                "client-list-panel__item",
                active ? "is-active" : "",
              ]
                .filter(Boolean)
                .join(" ")}
            >
              <button
                type="button"
                aria-pressed={active}
                className="client-list-panel__item-main"
                onClick={() => onSelect(client.id)}
              >
                <span className="client-list-panel__icon">
                  <LinkOutlined />
                </span>

                <span className="client-list-panel__meta">
                  <span className="client-list-panel__name">
                    {client.clientName || "--"}
                  </span>
                  <span className="client-list-panel__remark">
                    <span
                      className={`client-list-panel__dot ${itemHealth.dot}`}
                    />
                    {client?.remark ? (
                      <span className="truncate">{client.remark}</span>
                    ) : (
                      <span className="truncate">暂无备注</span>
                    )}
                  </span>
                </span>
              </button>

              <div className="client-list-panel__actions">
                <Tooltip title="编辑">
                  <Button
                    size="small"
                    type="text"
                    aria-label={`编辑 ${client.clientName || '引接引擎'}`}
                    icon={<EditOutlined />}
                    onClick={() => onEdit(client)}
                  />
                </Tooltip>

                <Popconfirm
                  title="删除引接引擎"
                  description="删除后不可恢复，确定要删除这个引接引擎吗？"
                  okText="删除"
                  cancelText="取消"
                  okButtonProps={{
                    danger: true,
                    loading: deleting,
                  }}
                  onConfirm={() => onDelete(client)}
                >
                  <Tooltip title="删除">
                    <Button
                      size="small"
                      type="text"
                      danger
                      aria-label={`删除 ${client.clientName || '引接引擎'}`}
                      icon={<DeleteOutlined />}
                      loading={deleting}
                    />
                  </Tooltip>
                </Popconfirm>
              </div>
            </div>
          );
        })}

        {!clients?.length ? (
          <div className="client-list-panel__empty">
            还没有引接引擎，先新增一个地址吧。
          </div>
        ) : null}
      </div>
    </div>
  );
};

export default ClientListPanel;
