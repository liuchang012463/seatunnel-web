import AdvancedConfig from "@/components/AdvancedConfig";
import HttpUtils from '@/utils/HttpUtils';
import { InfoCircleOutlined, LoadingOutlined } from '@ant-design/icons';
import { useIntl } from '@umijs/max';
import { Alert, Button, Checkbox, Form, Input, InputNumber, message, Select, Switch, Tooltip } from 'antd';
import TextArea from 'antd/es/input/TextArea';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import DatabaseIcons from '../../icon/DatabaseIcons';
import { DATA_SOURCE_REGISTRY, supportsDataSourceUsage } from '../../dataSourceRegistry';
import { DataSourceOperateType, DynamicDataSourceFormProps } from '../../types';
import DataSourceUnitSelect from '../DataSourceUnitSelect';
import CustomKVList from './components/CustomKVList';
import DriverLocationField from './components/DriverLocationField';
import { getConfigInitialValues, isFieldVisible, transformRules } from './utils/formUtils';

/** Hidden from UI; always sent on create / preserved on edit. */
const DEFAULT_ENVIRONMENT = 'DEVELOP';
const EMPTY_CONFIGURED_SECRET_FIELDS: string[] = [];
const EMPTY_SAVED_SECRET_FIELDS: string[] = [];
const EMPTY_EXCLUDED_CONFIG_FIELDS: string[] = [];

const sectionTitleClass = 'm-0 text-[15px] font-semibold text-slate-800';
const DATA_SOURCE_NAME_MAX_LENGTH = 100;
const sectionDescClass = 'mt-1 mb-0 text-[14px] leading-[22px] text-slate-500';

const isEmptyValue = (value: any) => {
  return value === undefined || value === null || value === '';
};

const isCreateOperateType = (operateType?: DataSourceOperateType) => {
  return operateType === ('CREATE' as DataSourceOperateType) || operateType === (DataSourceOperateType as any)?.Create;
};

const getFormFieldValue = (valueOrEvent: any) => {
  if (valueOrEvent?.target && typeof valueOrEvent.target === 'object' && 'value' in valueOrEvent.target) {
    return valueOrEvent.target.value;
  }
  return valueOrEvent;
};

const DynamicDataSourceForm: React.FC<DynamicDataSourceFormProps> = ({
  dbType,
  form,
  configForm,
  operateType,
  onManageMasterData,
  initialConfig,
  hideBaseFields = false,
  excludedConfigFields = EMPTY_EXCLUDED_CONFIG_FIELDS,
  allowExistingPassword = false,
  configuredSecretFields = EMPTY_CONFIGURED_SECRET_FIELDS,
  savedSecretFields = EMPTY_SAVED_SECRET_FIELDS,
  defaultUsage,
  usageOnly = false,
  hideSinkUsage = false,
}) => {
  const intl = useIntl();

  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [formConfig, setFormConfig] = useState<any[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const authenticationType = Form.useWatch('authenticationType', configForm);

  const [needInstall, setNeedInstall] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [loadErrMsg, setLoadErrMsg] = useState<string>('');

  /**
   * 用请求序号解决“慢一拍”的问题。
   * 比如先请求 MySQL，再请求 PostgreSQL。
   * 如果 MySQL 后返回，不能再覆盖 PostgreSQL 的表单。
   */
  const requestSeqRef = useRef(0);

  const fillCreateDefaultBaseInfo = useCallback(() => {
    if (hideBaseFields || !isCreateOperateType(operateType)) {
      return;
    }

    const current = form.getFieldsValue(true);
    const patch: Record<string, any> = {};

    if (isEmptyValue(current?.environment)) {
      patch.environment = DEFAULT_ENVIRONMENT;
    }

    if (isEmptyValue(current?.usages)) {
      const connector = DATA_SOURCE_REGISTRY.find((item) => item.dbType === dbType);
      const supportedUsages = (['SOURCE', 'SINK'] as const).filter((usage) => {
        if (hideSinkUsage && usage === 'SINK') return false;
        return supportsDataSourceUsage(connector, usage);
      });
      // 管理页对用户隐藏目标端：新建默认仅源端
      if (hideSinkUsage) {
        patch.usages = supportsDataSourceUsage(connector, 'SOURCE') ? ['SOURCE'] : supportedUsages;
      } else {
        patch.usages = defaultUsage
          ? supportedUsages.includes(defaultUsage) ? [defaultUsage] : supportedUsages
          : supportedUsages;
      }
    }

    if (Object.keys(patch).length) {
      form.setFieldsValue(patch);
    }
  }, [hideBaseFields, operateType, form, dbType, defaultUsage, hideSinkUsage]);

  const usageOptions = (() => {
    const connector = DATA_SOURCE_REGISTRY.find((item) => item.dbType === dbType);
    return (['SOURCE', 'SINK'] as const)
      .filter((usage) => {
        if (hideSinkUsage && usage === 'SINK') return false;
        return supportsDataSourceUsage(connector, usage);
      })
      .map((usage) => ({ label: usage === 'SOURCE' ? '源端' : '目标端', value: usage }));
  })();

  const loadFormConfig = useCallback(
    async (currentDbType: string): Promise<void> => {
      const requestSeq = requestSeqRef.current + 1;
      requestSeqRef.current = requestSeq;

      try {
        setLoading(true);
        setNeedInstall(false);
        setLoadErrMsg('');

        /**
         * 切换 dbType 时，先把旧字段清掉。
         * 否则 PostgreSQL 配置请求还没回来时，页面可能短暂显示 MySQL 字段。
         */
        setFormConfig([]);
        configForm.resetFields();

        const response = await HttpUtils.get<any>(`/api/v1/data-source/plugin/config?pluginType=${currentDbType}`);

        /**
         * 只允许最新请求更新页面。
         * 旧请求回来直接丢弃。
         */
        if (requestSeq !== requestSeqRef.current) {
          return;
        }

        if (response?.code === 0) {
          const data = response?.data || {};

          // 检查是否需要安装插件
          if (data.installRequired) {
            setNeedInstall(true);
            setLoadErrMsg(data.installHint || '请先启用此数据源类型');
            setFormConfig([]);
            configForm.resetFields();
            return;
          }

          // Excluded fields must not retain their connector defaults or required rules.
          const fields = (data.formFields || []).filter(
            (field: { key: string }) => !excludedConfigFields.includes(field.key),
          );

          setNeedInstall(false);
          setLoadErrMsg('');
          setFormConfig(fields);

          /**
           * 注意：
           * 这里不要用"只 patch 空值"的方式。
           * 因为 MySQL 和 PostgreSQL 有很多同名字段，例如 host、port、user、password。
           * 切换类型时应该以当前 dbType 的默认值为准。
           */
          const init = getConfigInitialValues(fields);
          configForm.resetFields();

          /**
           * 编辑模式：使用传入的 initialConfig 覆盖默认值
           * 创建模式：使用表单的默认值
           */
          const values: Record<string, any> = {
            ...init,
            ...initialConfig,
          };
          excludedConfigFields.forEach((key) => { delete values[key]; });
          fields.forEach((field: any) => {
            if (
              field.type === 'PASSWORD' &&
              (configuredSecretFields.includes(field.key) || savedSecretFields.includes(field.key))
            ) {
              values[field.key] = '';
            } else if (field.type === 'PASSWORD' && values[field.key] == null) {
              values[field.key] = '';
            }
            if (field.type === 'CUSTOM_SELECT' && Array.isArray(values[field.key])) {
              values[field.key] = values[field.key].map((pair: any) => {
                const fieldId = `${field.key}:${pair?.key}`;
                const configuredPair = configuredSecretFields.includes(fieldId);
                const savedPair = savedSecretFields.includes(fieldId);
                return configuredPair || savedPair ? { ...pair, value: '' } : pair;
              });
            }
          });
          configForm.setFieldsValue(values);
          return;
        }

        setNeedInstall(true);
        setLoadErrMsg(response?.msg || response?.message || 'Plugin config not available');
        setFormConfig([]);
        configForm.resetFields();
      } catch (error: any) {
        if (requestSeq !== requestSeqRef.current) {
          return;
        }

        setNeedInstall(true);
        setLoadErrMsg(
          error?.message ||
            intl.formatMessage({
              id: 'pages.datasource.form.loadConfigFail',
              defaultMessage: 'Failed to load form config',
            }),
        );
        setFormConfig([]);
        configForm.resetFields();
      } finally {
        if (requestSeq === requestSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [configForm, intl, configuredSecretFields, savedSecretFields, excludedConfigFields],
  );

  useEffect(() => {
    fillCreateDefaultBaseInfo();
  }, [fillCreateDefaultBaseInfo]);

  useEffect(() => {
    if (!authenticationType) return;

    const hiddenKeys = formConfig
      .filter((field) => !isFieldVisible(field, { authenticationType }))
      .map((field) => field.key);

    if (hiddenKeys.length) {
      configForm.resetFields(hiddenKeys);
    }
  }, [authenticationType, configForm, formConfig]);

  useEffect(() => {
    if (usageOnly) {
      requestSeqRef.current += 1;
      setFormConfig([]);
      setNeedInstall(false);
      setLoadErrMsg('');
      setLoading(false);
      return () => {
        requestSeqRef.current += 1;
      };
    }

    if (!dbType) {
      requestSeqRef.current += 1;
      setFormConfig([]);
      setNeedInstall(false);
      setLoadErrMsg('');
      setLoading(false);
      configForm.resetFields();
      return;
    }

    loadFormConfig(dbType);

    return () => {
      /**
       * 组件卸载或 dbType 变化时，让旧请求失效。
       */
      requestSeqRef.current += 1;
    };
  }, [dbType, configForm, loadFormConfig, usageOnly]);

  const installPlugin = async () => {
    if (!dbType) {
      message.warning('请先选择数据源类型');
      return;
    }

    try {
      setInstalling(true);

      const resp = await HttpUtils.post<any>(`/api/v1/data-source/plugin/config/install?pluginType=${dbType}`, {});

      if (resp?.code === 0) {
        message.success('插件安装成功');
        await loadFormConfig(dbType);
        return;
      }
    } catch (e: any) {
    } finally {
      setInstalling(false);
    }
  };

  const renderFormItem = (field: any): React.ReactNode => {
    const syncFieldValue = (valueOrEvent: any) => {
      configForm.setFieldValue(field.key, getFormFieldValue(valueOrEvent));
    };

    const commonProps = {
      placeholder: field.placeholder,
      onChange: (valueOrEvent: any) => {
        syncFieldValue(valueOrEvent);
        setTimeout(() => {
          configForm.validateFields([field.key]).catch(() => {});
        }, 0);
      },
      onBlur: (event: any) => {
        // Browser password managers may update the visible input without
        // dispatching an input/change event.  Sync the DOM value when the
        // field loses focus so Form.getFieldsValue() sees what the user sees.
        if (['INPUT', 'PASSWORD', 'TEXTAREA'].includes(field.type)) {
          syncFieldValue(event);
        }
      },
    };

    if (field.key === 'driverLocation') {
      return <DriverLocationField field={field} dbType={dbType} configForm={configForm} />;
    }

    switch (field.type) {
      case 'INPUT':
        return <Input {...commonProps} />;

      case 'PASSWORD':
        return (
          <Input.Password
            {...commonProps}
            placeholder={
              configuredSecretFields.includes(field.key) || (allowExistingPassword && field.key === 'password')
                ? '已设置，留空保持不变'
                : field.placeholder
            }
            autoComplete="new-password"
          />
        );

      case 'SELECT':
        return (
          <Select {...commonProps}>
            {field.options?.map((option: any) => (
              <Select.Option key={option.value} value={option.value}>
                {option.label}
              </Select.Option>
            ))}
          </Select>
        );

      case 'NUMBER':
        return <InputNumber {...commonProps} className="!w-full" />;

      case 'SWITCH':
        return <Switch {...commonProps} />;

      case 'TEXTAREA':
        return <Input.TextArea rows={4} {...commonProps} />;

      default:
        return <Input {...commonProps} />;
    }
  };

const renderFieldLabel = (field: any): React.ReactNode => {
    if (!field.description) {
      return field.label;
    }

    return (
      <span className="inline-flex items-center">
        {field.label}
        <Tooltip title={field.description}>
          <InfoCircleOutlined className="ml-1 text-slate-400" />
        </Tooltip>
      </span>
    );
  };

  const fieldRules = (field: any) => {
    const rules = transformRules(field?.rules);
    return rules.map((rule) => {
      if (rule.required && typeof rule.message === 'string' && /cannot be empty/i.test(rule.message)) {
        return { ...rule, message: `请输入${field.label || '该字段'}` };
      }
      return rule;
    });
  };

  const isAdvancedField = (field: (typeof formConfig)[number]) =>
    field.key === 'driverLocation' || field.type === 'CUSTOM_SELECT';

  const renderConnectionField = (field: (typeof formConfig)[number]) => {
    if (!isFieldVisible(field, { authenticationType })) {
      return null;
    }

    if (field.type === 'CUSTOM_SELECT') {
      return (
        <CustomKVList
          key={field.key}
          intl={intl}
          field={field}
          configForm={configForm}
          configuredSecretFields={configuredSecretFields}
          savedSecretFields={savedSecretFields}
        />
      );
    }

    const configuredSecret = configuredSecretFields.includes(field.key);
    const savedSecret = savedSecretFields.includes(field.key);

    return (
      <Form.Item
        key={field.key}
        label={renderFieldLabel(field)}
        name={field.key}
        preserve={false}
        extra={
          dbType === 'DAMENG' && ['database', 'schemaName'].includes(field.key)
            ? undefined
            : field.description || undefined
        }
        rules={
          field.type === 'PASSWORD' && (configuredSecret || savedSecret || allowExistingPassword)
            ? fieldRules(field).filter((rule) => !rule.required)
            : fieldRules(field)
        }
        validateTrigger={['onChange', 'onBlur']}
        className="!mb-[18px]"
      >
        {renderFormItem(field)}
      </Form.Item>
    );
  };

  if (usageOnly) {
    return (
      <div className="datasource-form-panel p-5">
        <div className="mb-5">
          <h3 className={sectionTitleClass}>连接用途</h3>
          <p className={sectionDescClass}>
            {hideSinkUsage
              ? '此连接按源端用途管理；目标端由后台配置，用户侧不可见。'
              : '调整此连接可用于源端或目标端。已被任务使用的用途不能移除。'}
          </p>
        </div>
        <Form form={form} layout="vertical">
          <Form.Item
            label="连接用途"
            name="usages"
            rules={[{
              validator: (_, value) => value?.length
                ? Promise.resolve()
                : Promise.reject(new Error('至少选择一个连接用途')),
            }]}
          >
            <Checkbox.Group options={usageOptions} />
          </Form.Item>
        </Form>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="datasource-form-panel flex min-h-[220px] items-center justify-center p-5">
        <div className="flex items-center gap-2.5 text-sm text-slate-500">
          <LoadingOutlined />
          <span>正在加载数据源配置...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="datasource-form-panel p-5">
      {!hideBaseFields ? (
        <>
          <div className="mb-5">
            <h3 className={sectionTitleClass}>数据源信息</h3>
            <p className={sectionDescClass}>先填写基础信息，再补充当前数据源类型对应的连接参数。</p>
          </div>

          <Form form={form} layout="vertical">
            <Form.Item
              label={intl.formatMessage({
                id: 'pages.datasource.form.dsName',
                defaultMessage: 'DS Name',
              })}
              name="name"
              rules={[
                {
                  required: true,
                  message: intl.formatMessage({
                    id: 'pages.datasource.form.dsNameRequired',
                    defaultMessage: 'DS Name is required',
                  }),
                },
                {
                  validator: (_, value?: string) =>
                    value && value.length > DATA_SOURCE_NAME_MAX_LENGTH
                      ? Promise.reject(new Error(`数据源名称不能超过 ${DATA_SOURCE_NAME_MAX_LENGTH} 个字符`))
                      : Promise.resolve(),
                },
              ]}
            >
              <Input
                placeholder={intl.formatMessage({
                  id: 'pages.datasource.form.inputPlaceholder',
                  defaultMessage: 'Input...',
                })}
                maxLength={DATA_SOURCE_NAME_MAX_LENGTH}
                showCount
              />
            </Form.Item>

            {hideSinkUsage ? (
              <Form.Item name="usages" hidden>
                <Checkbox.Group options={usageOptions} />
              </Form.Item>
            ) : (
              <Form.Item
                label="连接用途"
                name="usages"
                rules={[{
                  validator: (_, value) => value?.length
                    ? Promise.resolve()
                    : Promise.reject(new Error('至少选择一个连接用途')),
                }]}
              >
                <Checkbox.Group options={usageOptions} />
              </Form.Item>
            )}

            {/* Environment is not shown; create defaults to DEVELOP, edit keeps existing. */}
            <Form.Item name="environment" hidden>
              <Input type="hidden" />
            </Form.Item>

            <DataSourceUnitSelect form={form} onManageMasterData={onManageMasterData} />

            <Form.Item
              label={intl.formatMessage({
                id: 'pages.datasource.form.description',
                defaultMessage: 'Description',
              })}
              name="remark"
            >
              <TextArea
                placeholder={intl.formatMessage({
                  id: 'pages.datasource.form.inputPlaceholder',
                  defaultMessage: 'Input...',
                })}
                rows={4}
              />
            </Form.Item>

            <Form.Item name="connectionParams" hidden>
              <Input type="hidden" />
            </Form.Item>
          </Form>
        </>
      ) : null}

      {needInstall && (
        <div className="datasource-form-notice mb-5 px-4 py-3.5">
          <div className="mb-2.5 text-[14px] leading-[22px] text-slate-600">
            当前连接参数暂不可用。启用此数据源类型后即可继续填写。
          </div>

          {loadErrMsg ? <div className="mb-3 text-sm leading-5 text-slate-400">{loadErrMsg}</div> : null}

          <Button
            type="default"
            loading={installing}
            onClick={installPlugin}
            className="!h-[38px] !rounded-[10px] !px-4"
          >
            <span className="inline-flex items-center gap-2">
              <span>
                {intl.formatMessage({
                  id: 'pages.datasource.form.installPlugin',
                  defaultMessage: '启用数据源类型',
                })}
              </span>

              <span className="inline-flex items-center gap-1.5">
                <span>({dbType})</span>
                <DatabaseIcons dbType={dbType} height="18" width="18" />
              </span>
            </span>
          </Button>
        </div>
      )}

      <div className={hideBaseFields ? '' : 'mt-2 border-t border-[var(--st-color-divider)] pt-[18px]'}>
        <div className="mb-4">
          <h3 className={sectionTitleClass}>连接参数</h3>
          <p className={sectionDescClass}>根据当前数据源类型自动渲染配置项，建议优先填写必填字段。</p>
        </div>

        <Alert
          className="mb-4"
          type="info"
          showIcon
          message="连接测试通过仅表示网络与认证成功；账号若不具备读取库表元数据等相应权限，后续元数据扫描与探查可能失败。"
        />

        <Form
          form={configForm}
          onFieldsChange={(changed) => {
            if (changed.some((item) => item.errors?.length
              && formConfig.some((field) => field.key === item.name[0] && isAdvancedField(field)))) {
              setAdvancedOpen(true);
            }
          }}
          component={false}
          labelCol={{ flex: '200px' }}
          wrapperCol={{ flex: '1' }}
          labelAlign="left"
        >
          {formConfig.filter((field) => !isAdvancedField(field)).map(renderConnectionField)}
          {formConfig.some((field) => isAdvancedField(field) && isFieldVisible(field, { authenticationType })) && (
            <AdvancedConfig open={advancedOpen} onOpenChange={setAdvancedOpen}>
              {formConfig.filter(isAdvancedField).map(renderConnectionField)}
            </AdvancedConfig>
          )}
        </Form>
      </div>
    </div>
  );
};

export default DynamicDataSourceForm;
