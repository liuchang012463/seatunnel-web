import { BizError } from '@/utils/request';
import { useIntl } from '@umijs/max';
import { Button, Form, message, Modal } from 'antd';
import type { FormInstance } from 'antd';
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { dataSourceGroupList } from '../constants';
import DatabaseIcons from '../icon/DatabaseIcons';
import { DATA_SOURCE_REGISTRY, supportsManagedDataSourceUsage } from '../dataSourceRegistry';
import {
  createDataSource,
  testDataSourceConnectionWithParams,
  updateDataSource,
  updateDataSourceUsage,
} from '../service';
import type {
  CommonApiResponse,
  DataSourceFormValues,
  DataSourceModalOpenPayload,
  DataSourceModalRef,
  DataSourceOperateType,
  DataSourceRecord,
} from '../types';
import { buildSubmitPayload, parseOriginalJson } from '../utils';
import { getDataSourceConnectionErrorMessage } from '../connectionError';
import { presentConnectionTestResult } from '../connectionTestFeedback';
import DataSourceTypeSelector from './DataSourceTypeSelector';
import DynamicDataSourceForm from './DynamicDataSourceForm';
import './AddOrEditDataSourceModal.less';

interface AddOrEditDataSourceModalProps {
  onManageMasterData?: () => void;
  masterDataRefreshKey?: number;
}

type SubmissionFeedback = { phase: 'pending' | 'success' | 'error'; text: string };

const AddOrEditDataSourceModal = forwardRef<DataSourceModalRef, AddOrEditDataSourceModalProps>(({ onManageMasterData, masterDataRefreshKey }, ref) => {
  const intl = useIntl();

  const [basicForm] = Form.useForm<DataSourceFormValues>();
  const [configForm] = Form.useForm();

  const [open, setOpen] = useState(false);
  const [operateType, setOperateType] = useState<DataSourceOperateType>('CREATE' as DataSourceOperateType);
  const [currentRecord, setCurrentRecord] = useState<DataSourceRecord>();
  const [selectedDbType, setSelectedDbType] = useState('');
  const [showFormStep, setShowFormStep] = useState(false);
  const [hideBackButton, setHideBackButton] = useState(false);
  const [defaultUsage, setDefaultUsage] = useState<'SOURCE' | 'SINK'>();
  const [pinnedSinkDbType, setPinnedSinkDbType] = useState<string>();
  const [usageOnly, setUsageOnly] = useState(false);
  const [testingConnection, setTestingConnection] = useState(false);
  const [submission, setSubmission] = useState<SubmissionFeedback>();

  const successCallbackRef = useRef<(() => void) | undefined>();
  const submissionLock = useRef(false);
  const isSubmitting = submission?.phase === 'pending';
  const isSubmitLocked = isSubmitting || submission?.phase === 'success';

  const isCreateMode = operateType === ('CREATE' as DataSourceOperateType);
  const isEditMode = operateType === ('EDIT' as DataSourceOperateType);

  const resetModalState = useCallback(() => {
    setCurrentRecord(undefined);
    setSelectedDbType('');
    setShowFormStep(false);
    setHideBackButton(false);
    setDefaultUsage(undefined);
    setPinnedSinkDbType(undefined);
    setUsageOnly(false);
    setSubmission(undefined);
    submissionLock.current = false;
    basicForm.resetFields();
    configForm.resetFields();
  }, [basicForm, configForm]);

  const handleClose = useCallback(() => {
    setOpen(false);
    resetModalState();
  }, [resetModalState]);

  useEffect(() => {
    if (submission?.phase !== 'success') return;
    // Keep the result in the live region before closing and returning focus to the trigger.
    const timer = window.setTimeout(() => {
      message.success(submission.text);
      handleClose();
      successCallbackRef.current?.();
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [handleClose, submission]);

  const initializeEditForm = (record: DataSourceRecord) => {
    basicForm.setFieldsValue({
      name: record.name || '',
      usages: (() => {
        const connector = DATA_SOURCE_REGISTRY.find((item) => item.dbType === record.dbType);
        return (['SOURCE', 'SINK'] as const).filter((usage) => {
          const supported = supportsManagedDataSourceUsage(connector, usage);
          const enabled = usage === 'SOURCE' ? record.sourceEnabled : record.sinkEnabled;
          return supported && (enabled == null || enabled);
        });
      })(),
      unitId: record.unitId == null ? undefined : String(record.unitId),
      // Historical rows may have no business-system binding. Leave the field
      // empty so the required rule makes the editor choose a canonical owner.
      businessSystemId: record.businessSystemId == null ? undefined : String(record.businessSystemId),
      environment: record.environment || '',
      remark: record.remark || '',
    });

    // 注意：不再在这里设置 configForm，而是将数据传递给 DynamicDataSourceForm
    // 由 DynamicDataSourceForm 在加载完表单配置后再设置值
  };

  useImperativeHandle(ref, () => ({
    open: ({
      operateType: nextOperateType,
      currentRecord: nextRecord,
      onSuccess,
      dbType,
      hideBack,
      defaultUsage: requestedUsage,
      usageOnly: requestedUsageOnly,
    }: DataSourceModalOpenPayload) => {
      if (submissionLock.current) return;
      /**
       * 每次打开前，先清理上一次弹窗状态。
       * 这里非常关键，避免 MySQL / PostgreSQL 动态表单互相污染。
       */
      resetModalState();

      setOpen(true);
      setOperateType(nextOperateType);
      setCurrentRecord(nextRecord);
      setDefaultUsage(requestedUsage);
      setUsageOnly(Boolean(requestedUsageOnly));
      successCallbackRef.current = onSuccess;

      /**
       * 编辑模式：保持原来的逻辑。
       * 编辑时直接进入表单页，不显示“上一步”。
       */
      if (nextOperateType === ('EDIT' as DataSourceOperateType) && nextRecord) {
        setSelectedDbType(nextRecord.dbType || '');
        setShowFormStep(true);
        setHideBackButton(true);
        initializeEditForm(nextRecord);
        return;
      }

      /**
       * 创建模式 + 外部传入 dbType：
       * 直接进入动态表单页，不走类型选择页。
       */
      if (nextOperateType === ('CREATE' as DataSourceOperateType) && dbType) {
        setPinnedSinkDbType(requestedUsage === 'SINK' ? dbType : undefined);
        setSelectedDbType(dbType);
        setShowFormStep(true);
        setHideBackButton(Boolean(hideBack));
        return;
      }

      /**
       * 普通创建模式：
       * 先进入数据源类型选择页。
       */
      setSelectedDbType('');
      setShowFormStep(false);
      setHideBackButton(false);
    },
    close: () => {
      if (!submissionLock.current) handleClose();
    },
  }));

  const handleSelectDbType = (dbType: string) => {
    basicForm.resetFields();
    configForm.resetFields();

    setSelectedDbType(dbType);
    setShowFormStep(true);
    setHideBackButton(false);
  };

  const handleBackToTypeSelection = () => {
    setSubmission(undefined);
    setShowFormStep(false);
    setSelectedDbType('');
    setHideBackButton(false);
    basicForm.resetFields();
    configForm.resetFields();
  };

  const validateVisibleFields = async <T,>(form: FormInstance<T>, names?: string[]) => {
    try {
      return await form.validateFields(names);
    } catch (error: any) {
      const first = error?.errorFields?.[0]?.name;
      if (first) requestAnimationFrame(() => form.scrollToField(first, { focus: true, block: 'nearest' }));
      throw error;
    }
  };

  const handleTestConnection = async () => {
    try {
      const connectionValues = await validateVisibleFields(configForm);
      setTestingConnection(true);
      const hideLoading = message.loading('正在测试连接…', 0);

      try {
        const response = await testDataSourceConnectionWithParams({
          connJson: JSON.stringify({
            ...connectionValues,
            type: selectedDbType,
          }),
          ...(isEditMode && currentRecord?.id ? { dataSourceId: currentRecord.id } : {}),
        });

        if (response.code === 0 && response.data === true) {
          presentConnectionTestResult({
            success: true,
            detail: '当前表单中的连接参数可用，保存后列表状态会同步更新。',
            dataSourceName: basicForm.getFieldValue('name') || currentRecord?.name,
          });
          return;
        }

        presentConnectionTestResult({
          success: false,
          detail:
            response.code === 0
              ? '连接验证未通过，连接器未返回具体原因，请检查主机、端口、数据库和账号配置。'
              : getDataSourceConnectionErrorMessage(response),
          dataSourceName: basicForm.getFieldValue('name') || currentRecord?.name,
        });
      } finally {
        hideLoading();
        setTestingConnection(false);
      }
    } catch (error: any) {
      if (error?.errorFields) return;
      presentConnectionTestResult({
        success: false,
        detail: getDataSourceConnectionErrorMessage(error),
        dataSourceName: basicForm.getFieldValue('name') || currentRecord?.name,
      });
      setTestingConnection(false);
    }
  };

  const handleSubmit = async () => {
    // Acquire the lock before validation, so rapid clicks cannot send two requests.
    if (submissionLock.current) return;
    submissionLock.current = true;
    setSubmission({ phase: 'pending', text: '正在保存数据源…' });
    let saved = false;

    try {
      let response: CommonApiResponse<boolean>;
      if (usageOnly) {
        const basicValues = await validateVisibleFields(basicForm, ['usages']);
        if (!currentRecord?.id) {
          setSubmission({ phase: 'error', text: '找不到数据源，请关闭弹窗并刷新列表。' });
          return;
        }
        const usages = basicValues.usages || [];
        response = await updateDataSourceUsage(currentRecord.id, {
          sourceEnabled: usages.includes('SOURCE'),
          sinkEnabled: supportsManagedDataSourceUsage(
            DATA_SOURCE_REGISTRY.find((item) => item.dbType === currentRecord.dbType),
            'SINK',
          ) ? usages.includes('SINK') : Boolean(currentRecord.sinkEnabled),
        });
      } else {
        const basicValues = await validateVisibleFields(basicForm);
        const connectionValues = await validateVisibleFields(configForm);
        const payload = buildSubmitPayload(
          selectedDbType,
          basicValues,
          connectionValues,
          currentRecord,
          pinnedSinkDbType,
        );

        if (isCreateMode) {
          response = await createDataSource(payload);
        } else if (isEditMode && currentRecord?.id) {
          response = await updateDataSource(currentRecord.id, payload);
        } else {
          setSubmission({ phase: 'error', text: '找不到数据源，请关闭弹窗并刷新列表。' });
          return;
        }
      }

      if (response?.code !== 0) {
        const detail = response?.message || response?.msg;
        setSubmission({ phase: 'error', text: detail ? `${detail}，请确认后重试。` : '保存失败，请稍后重试。' });
        return;
      }

      saved = true;
      setSubmission({
        phase: 'success',
        text: intl.formatMessage({
          id: 'pages.datasource.modal.message.success',
          defaultMessage: '保存成功',
        }),
      });
    } catch (error) {
      let text = '保存失败，请稍后重试。';
      if (error && typeof error === 'object' && 'errorFields' in error) {
        text = '请检查并补全标记的字段后重试。';
      } else if (error instanceof BizError && error.message) {
        text = `${error.message}，请确认后重试。`;
      }
      setSubmission({ phase: 'error', text });
    } finally {
      // A saved form stays locked while the success status is announced.
      if (!saved) submissionLock.current = false;
    }
  };

  const modalActionText =
    usageOnly
      ? '编辑连接用途'
      : operateType === ('EDIT' as DataSourceOperateType)
      ? intl.formatMessage({
          id: 'pages.datasource.modal.title.edit',
          defaultMessage: 'Edit',
        })
      : intl.formatMessage({
          id: 'pages.datasource.modal.title.add',
          defaultMessage: 'Add',
        });

  return (
    <Modal
      className="datasource-editor-modal"
      width="min(920px, 92vw)"
      open={open}
      centered
      maskClosable={false}
      keyboard={!isSubmitLocked}
      closable={!isSubmitLocked}
      onCancel={handleClose}
      destroyOnHidden
      styles={{
        header: {
          padding: '20px 24px 16px',
          borderBottom: '1px solid var(--st-color-divider)',
          background: 'var(--st-color-bg-panel)',
          marginBottom: 0,
        },
        body: {
          padding: '20px 24px 16px',
          background: 'var(--st-color-bg-panel)',
          maxHeight: 'min(76vh, calc(100vh - 184px))',
          overflowY: 'auto',
        },
        footer: {
          padding: '14px 24px 18px',
          borderTop: '1px solid var(--st-color-divider)',
          background: 'var(--st-color-bg-panel)',
          marginTop: 0,
        },
        content: {
          borderRadius: 10,
          overflow: 'hidden',
        },
      }}
      title={
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            paddingRight: 24,
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                minWidth: 0,
              }}
            >
              <div
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 4,
                  background: 'var(--st-color-hover)',
                  border: '1px solid var(--st-color-border)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <DatabaseIcons dbType={selectedDbType} width="18" height="18" />
              </div>

              <div style={{ minWidth: 0 }}>
                <div
                  style={{
                    fontSize: 18,
                    fontWeight: 400,
                    color: 'var(--st-color-text-primary)',
                    lineHeight: '24px',
                  }}
                >
                  {modalActionText}
                  {!usageOnly && intl.formatMessage({
                    id: 'pages.datasource.common.title',
                    defaultMessage: ' Data Source',
                  })}
                </div>

                <div
                  style={{
                    marginTop: 2,
                    fontSize: 14,
                    color: 'var(--st-color-text-secondary)',
                    lineHeight: '20px',
                  }}
                >
                  {selectedDbType
                    ? `当前类型：${
                        DATA_SOURCE_REGISTRY.find((item) => item.dbType === selectedDbType)?.label ||
                        selectedDbType
                      }`
                    : '请选择数据源类型'}
                </div>
              </div>
            </div>
          </div>
        </div>
      }
      footer={
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
          }}
        >
          <div>
            {showFormStep ? (
              isCreateMode && !hideBackButton ? (
                <Button disabled={isSubmitLocked} onClick={handleBackToTypeSelection} style={{ height: 34, borderRadius: 6 }}>
                  上一步
                </Button>
              ) : (
                <Button disabled={isSubmitLocked} onClick={handleClose} style={{ height: 34, borderRadius: 6 }}>
                  取消
                </Button>
              )
            ) : (
                <Button onClick={handleClose} style={{ height: 34, borderRadius: 6 }}>
                取消
              </Button>
            )}
          </div>

          {showFormStep && (
            <div
              className="datasource-editor-submit-status"
              data-phase={submission?.phase}
              role="status"
              aria-atomic="true"
            >
              {submission?.text}
            </div>
          )}

          {showFormStep ? (
            <div style={{ display: 'flex', gap: 10 }}>
              {!usageOnly ? (
                <Button
                  loading={testingConnection}
                  disabled={testingConnection || isSubmitLocked}
                  onClick={() => void handleTestConnection()}
                  style={{ height: 34, borderRadius: 6 }}
                >
                  测试连接
                </Button>
              ) : null}

              <Button
                type="primary"
                loading={isSubmitting}
                disabled={isSubmitLocked}
                onClick={handleSubmit}
                style={{ height: 34, borderRadius: 6, paddingInline: 18 }}
              >
                完成
              </Button>
            </div>
          ) : null}
        </div>
      }
    >
      {showFormStep ? (
        <DynamicDataSourceForm
          key={`${operateType}-${selectedDbType}-${currentRecord?.id || 'create'}`}
          dbType={selectedDbType}
          form={basicForm}
          configForm={configForm}
          operateType={operateType}
          onManageMasterData={onManageMasterData}
          masterDataRefreshKey={masterDataRefreshKey}
          initialConfig={isEditMode ? parseOriginalJson(currentRecord?.originalJson) : undefined}
          configuredSecretFields={isEditMode ? currentRecord?.configuredSecretFields : undefined}
          savedSecretFields={isEditMode ? currentRecord?.savedSecretFields : undefined}
          defaultUsage={defaultUsage}
          pinnedSinkDbType={pinnedSinkDbType}
          usageOnly={usageOnly}
        />
      ) : (
        <div style={{ padding: '4px 0 8px' }}>
          <DataSourceTypeSelector
            dataSourceGroups={dataSourceGroupList}
            defaultUsage={defaultUsage}
            onSelect={handleSelectDbType}
          />
        </div>
      )}
    </Modal>
  );
});

export default AddOrEditDataSourceModal;
