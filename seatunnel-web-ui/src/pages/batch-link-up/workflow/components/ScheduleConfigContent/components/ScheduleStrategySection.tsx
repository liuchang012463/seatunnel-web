import AdvancedConfig from "@/components/AdvancedConfig";
import React, { useEffect, useId } from "react";
import { Checkbox, Form, InputNumber, Radio, Select, Space } from "antd";

import {
  formItemStyle,
  labelNodeStyle,
  timeoutUnitOptions,
} from "../constants";
import StepNumberInput from "./StepNumberInput";
import { resolveExecutionMode } from "../types";

interface Props {
  value?: any;
  onChange?: (patch: Record<string, any>) => void;
  forceAuto?: boolean;
}

const ScheduleStrategySection: React.FC<Props> = ({
  value,
  onChange,
  forceAuto = false,
}) => {
  const [form] = Form.useForm();
  const autoReasonId = useId();
  const executionMode = resolveExecutionMode(value, forceAuto);
  const isAuto = executionMode === "AUTO";

  useEffect(() => {
    form.setFieldsValue({
      executionMode,
      instanceGenerateMode: value?.instanceGenerateMode,
      scheduleRunType: value?.scheduleRunType,
      timeoutMode: value?.timeoutMode,
      timeoutValue: value?.timeoutValue,
      timeoutUnit: value?.timeoutUnit,
      rerunPolicy: value?.rerunPolicy,
      autoRetry: value?.autoRetry,
      retryTimes: value?.retryTimes,
      retryInterval: value?.retryInterval,
    });
  }, [executionMode, form, value]);

  return (
    <div className="schedule-section-body">
      <div className="schedule-inner-panel">
        <Form
          form={form}
          layout="horizontal"
          component={false}
          labelCol={{ flex: "118px" }}
          wrapperCol={{ flex: "1" }}
          labelAlign="left"
          onValuesChange={(_, allValues) => {
            onChange?.({
              executionMode: forceAuto ? "AUTO" : allValues.executionMode,
              instanceGenerateMode: allValues.instanceGenerateMode,
              scheduleRunType: allValues.scheduleRunType,
              timeoutMode: allValues.timeoutMode,
              timeoutValue: allValues.timeoutValue,
              timeoutUnit: allValues.timeoutUnit,
              rerunPolicy: allValues.rerunPolicy,
              autoRetry: allValues.autoRetry,
              retryTimes: allValues.retryTimes,
              retryInterval: allValues.retryInterval,
            });
          }}
        >
          <Form.Item
            style={formItemStyle}
            label={<span style={labelNodeStyle}>执行方式</span>}
            required
            name="executionMode"
          >
            <Radio.Group disabled={forceAuto} aria-describedby={forceAuto ? autoReasonId : undefined}>
              <Space size={16} wrap>
                <Radio value="MANUAL">手动触发</Radio>
                <Radio value="AUTO">自动调度</Radio>
              </Space>
            </Radio.Group>
          </Form.Item>

          {forceAuto ? (
            <div id={autoReasonId} style={{ margin: "-4px 0 16px 118px", color: "var(--st-color-text-muted)", fontSize: 14 }}>
              单表增量依赖调度窗口和水位推进，必须使用自动调度。
            </div>
          ) : null}

          <AdvancedConfig label="高级调度策略">
            <Form.Item
              style={formItemStyle}
              label={<span style={labelNodeStyle}>实例生成方式</span>}
              required
              name="instanceGenerateMode"
            >
              <Radio.Group>
                <Space size={16} wrap>
                  <Radio value="nextDay">次日生成</Radio>
                  <Radio value="immediately">发布后即时生成</Radio>
                </Space>
              </Radio.Group>
            </Form.Item>

            {isAuto ? (
              <Form.Item
                style={formItemStyle}
                label={<span style={labelNodeStyle}>调度类型</span>}
                required
                name="scheduleRunType"
              >
                <Radio.Group>
                  <Space size={16} wrap>
                    <Radio value="normal">正常调度</Radio>
                    <Radio value="pause">暂停调度</Radio>
                    <Radio value="empty">空跑调度</Radio>
                  </Space>
                </Radio.Group>
              </Form.Item>
            ) : null}

            <Form.Item
              style={formItemStyle}
              label={<span style={labelNodeStyle}>超时定义</span>}
              required
            >
              <Space size={12} wrap align="center">
                <Form.Item name="timeoutMode" noStyle>
                  <Radio.Group>
                    <Space size={16} wrap>
                      <Radio value="system">系统默认</Radio>
                      <Radio value="custom">自定义</Radio>
                    </Space>
                  </Radio.Group>
                </Form.Item>

                <Form.Item
                  noStyle
                  shouldUpdate={(prev, cur) =>
                    prev.timeoutMode !== cur.timeoutMode
                  }
                >
                  {({ getFieldValue }) =>
                    getFieldValue("timeoutMode") === "custom" ? (
                      <Space size={8} align="center">
                        <Form.Item name="timeoutValue" noStyle>
                          <InputNumber
                            min={1}
                            precision={0}
                            controls
                            size="small"
                            style={{ width: 72 }}
                          />
                        </Form.Item>

                        <Form.Item name="timeoutUnit" noStyle>
                          <Select
                            options={timeoutUnitOptions}
                            style={{ width: 88 }}
                            size="small"
                          />
                        </Form.Item>
                      </Space>
                    ) : null
                  }
                </Form.Item>
              </Space>
            </Form.Item>

            <Form.Item
              style={formItemStyle}
              label={<span style={labelNodeStyle}>重跑属性</span>}
              required
              name="rerunPolicy"
            >
              <Select
                size="small"
                className="w-[380px] max-w-full"
                options={[
                  {
                    label: "运行成功或失败后皆可重跑",
                    value: "success_or_fail",
                  },
                  {
                    label: "仅运行失败后可重跑",
                    value: "fail_only",
                  },
                  {
                    label: "禁止重跑",
                    value: "disabled",
                  },
                ]}
              />
            </Form.Item>

            <Form.Item
              style={formItemStyle}
              label={<span style={labelNodeStyle}>失败自动重跑</span>}
              name="autoRetry"
              valuePropName="checked"
            >
              <Checkbox />
            </Form.Item>

            <Form.Item
              noStyle
              shouldUpdate={(prev, cur) => prev.autoRetry !== cur.autoRetry}
            >
              {({ getFieldValue }) =>
                getFieldValue("autoRetry") ? (
                  <>
                    <Form.Item
                      style={formItemStyle}
                      label={<span style={labelNodeStyle}>重跑次数</span>}
                    >
                      <Space size={8} align="center">
                        <Form.Item name="retryTimes" noStyle>
                          <StepNumberInput min={1} width={48} />
                        </Form.Item>
                        <span style={{ color: "var(--st-color-text-primary)", fontSize: 14 }}>次</span>
                      </Space>
                    </Form.Item>

                    <Form.Item
                      style={formItemStyle}
                      label={<span style={labelNodeStyle}>重跑间隔</span>}
                    >
                      <Space size={8} align="center">
                        <Form.Item name="retryInterval" noStyle>
                          <StepNumberInput min={1} width={48} />
                        </Form.Item>
                        <span style={{ color: "var(--st-color-text-primary)", fontSize: 14 }}>
                          分钟
                        </span>
                      </Space>
                    </Form.Item>
                  </>
                ) : null
              }
            </Form.Item>
          </AdvancedConfig>
        </Form>
      </div>
    </div>
  );
};

export default ScheduleStrategySection;
