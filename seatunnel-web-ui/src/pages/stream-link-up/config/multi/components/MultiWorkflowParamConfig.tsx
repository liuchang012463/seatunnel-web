import { fieldHelp } from '@/components/HelpHint';
import AdvancedConfig from "@/components/AdvancedConfig";
import { Col, Form, Input, InputNumber, Row, Select, Switch } from "antd";
import React from "react";

import {
  DATA_SAVE_MODE_OPTIONS,
  FIELD_IDE_OPTIONS,
  SCHEMA_SAVE_MODE_OPTIONS,
  validateServerIdRange,
} from "../config";
import type { DbTypeValue } from "../types";

export const advancedParameterNames = new Set([
  "fetchSize",
  "slotName",
  "publicationName",
  "serverTimeZone",
  "splitSize",
  "serverId",
  "schemaSaveMode",
  "dataSaveMode",
  "enableUpsert",
  "batchSize",
  "fieldIde",
]);

type MultiWorkflowParamConfigProps = {
  sourceType?: DbTypeValue;
  advancedOpen: boolean;
  onAdvancedOpenChange: (open: boolean) => void;
};

const MultiWorkflowParamConfig: React.FC<MultiWorkflowParamConfigProps> = ({
  sourceType,
  advancedOpen,
  onAdvancedOpenChange,
}) => {
  const pluginName = sourceType?.pluginName?.toUpperCase();
  const isMySqlCdc = pluginName === "MYSQL-CDC";
  const isPostgreSqlCdc = pluginName === "POSTGRESQL-CDC";

  return (
    <div className="mt-6 rounded-2xl bg-white" style={{ marginBottom: 40 }}>
      {(isMySqlCdc || isPostgreSqlCdc) && (
        <Form.Item label="启动方式" name="startupMode" rules={[{ required: true, message: "请选择启动方式" }]}>
          <Select options={[
            { label: "先读取现有数据，再接收变更", value: "initial" },
            ...(isPostgreSqlCdc ? [{ label: "从最早可用位置开始", value: "earliest" }] : []),
            { label: "仅接收新的变更", value: "latest" },
          ]} />
        </Form.Item>
      )}
      <AdvancedConfig open={advancedOpen} onOpenChange={onAdvancedOpenChange}>
        <Row gutter={24}>
          <Col span={12}>
            <Form.Item
              label="每次读取行数"
              name="fetchSize"
              rules={[{ required: true, message: "请输入每次读取行数" }]}
            >
              <InputNumber min={0} style={{ width: "100%" }} placeholder="0" />
            </Form.Item>

            {isPostgreSqlCdc && <>
              <Form.Item
                label="逻辑复制槽"
                name="slotName"
                tooltip={fieldHelp('PostgreSQL 逻辑复制槽；需由 DBA 预先创建，并且不得被其他任务占用。', '复制槽')}
                rules={[{ required: true, message: "请输入逻辑复制槽" }]}
              >
                <Input placeholder="例如：orders_sync" allowClear />
              </Form.Item>
              <Form.Item
                label="复制发布名称"
                name="publicationName"
                tooltip={fieldHelp('PostgreSQL 复制发布；需由 DBA 预先创建并覆盖所选表。', '复制发布')}
                rules={[{ required: true, message: "请输入复制发布名称" }]}
              >
                <Input placeholder="例如：orders_sync_pub" allowClear />
              </Form.Item>
            </>}


            {(isMySqlCdc || isPostgreSqlCdc) && (
              <Form.Item
                label="数据库服务器时区"
                name="serverTimeZone"
                tooltip={fieldHelp('跨时区部署时请填写数据库服务器时区；留空使用引擎默认 UTC。', '数据库时区')}
              >
                <Input placeholder="例如 Asia/Shanghai" allowClear />
              </Form.Item>
            )}

            <Form.Item
              label="读取分片大小"
              name="splitSize"
              rules={[{ required: true, message: "请输入读取分片大小" }]}
            >
              <InputNumber min={1} style={{ width: "100%" }} placeholder="8096" />
            </Form.Item>
            {isMySqlCdc && <Form.Item
              label="读取端编号"
              name="serverId"
              tooltip={fieldHelp('支持单个 ID 或连续区间，例如 5400 或 5400-5408；同一个 MySQL 集群内必须唯一。', 'Server ID')}
              rules={[
                {
                  validator: async (_, value) => {
                    if (!value) {
                      return Promise.resolve();
                    }

                    const result = validateServerIdRange(value);
                    if (!result.valid) {
                      return Promise.reject(new Error(result.message));
                    }

                    return Promise.resolve();
                  },
                },
              ]}
            >
              <Input placeholder="例如：5400 或 5400-5408" allowClear />
            </Form.Item>}
          </Col>

          <Col span={12}>
            <Row gutter={[16, 4]}>
              <Col span={12}>
                <Form.Item
                  label="表结构保存方式"
                  name="schemaSaveMode"
                  rules={[{ required: true, message: "请选择表结构保存方式" }]}
                >
                  <Select
                    placeholder="请选择"
                    options={SCHEMA_SAVE_MODE_OPTIONS}
                  />
                </Form.Item>
              </Col>

              <Col span={12}>
                <Form.Item
                  label="数据写入方式"
                  name="dataSaveMode"
                  rules={[{ required: true, message: "请选择数据写入方式" }]}
                >
                  <Select placeholder="请选择" options={DATA_SAVE_MODE_OPTIONS} />
                </Form.Item>
              </Col>

              <Col span={12}>
                <Form.Item
                  label="已有记录时更新"
                  name="enableUpsert"
                  valuePropName="checked"
                >
                  <Switch />
                </Form.Item>
              </Col>
            </Row>

            <Row gutter={[16, 4]}>
              <Col span={12}>
                <Form.Item
                  label="批次大小"
                  name="batchSize"
                  rules={[{ required: true, message: "请输入批次大小" }]}
                >
                  <InputNumber
                    min={1}
                    placeholder="默认 10000"
                    style={{ width: "100%" }}
                  />
                </Form.Item>
              </Col>

              <Col span={12}>
                <Form.Item label="字段名格式" name="fieldIde">
                  <Select placeholder="请选择" options={FIELD_IDE_OPTIONS} />
                </Form.Item>
              </Col>
            </Row>
          </Col>
        </Row>
      </AdvancedConfig>
    </div>
  );
};

export default MultiWorkflowParamConfig;
