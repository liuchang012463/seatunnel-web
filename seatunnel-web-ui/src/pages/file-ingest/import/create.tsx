import { InboxOutlined, PlusOutlined } from '@ant-design/icons';
import { history, useLocation } from '@umijs/max';
import { Alert, App, Button, Collapse, Form, Input, Radio, Select, Space, Steps, Upload } from 'antd';
import { useEffect, useRef, useState } from 'react';
import PageHeader from '@/pages/batch-link-up/detail/components/PageHeader';
import useSaveAndActivate from '@/pages/common/hooks/useSaveAndActivate';
import { SaveAndActivateButtons } from '@/pages/common/workflow/SaveAndActivateControls';
import { returnToTrigger } from '@/pages/common/utils/returnFocus';
import AddOrEditDataSourceModal from '@/pages/data-source/components/AddOrEditDataSourceModal';
import { supportsSchemaScope } from '@/pages/data-source/dataSourceRegistry';
import { dataSourceCatalogApi, fetchDataSourceOptions } from '@/pages/data-source/service';
import { DataSourceOperateType, type DataSourceModalRef } from '@/pages/data-source/types';
import { uploadFileResources } from '@/pages/file-resources/service';
import FileResourcePicker from '../FileResourcePicker';
import type { FileResource } from '../types';
import { OFFLINE_IMPORT_TYPE_LABELS, offlineImportTargetDbType, offlineImportTaskApi, type OfflineImportTaskCreatePayload } from './api';
import './create.less';
import '../index.less';

type Option = { value: string; label: string };
type Fields = {
  name: string;
  description?: string;
  targetDatasourceId: string;
  targetDatabase?: string;
  targetSchema?: string;
  sourceSchema?: string;
  encoding?: string;
  stopOnError?: boolean;
  ignoreErrors?: boolean;
};
const toOptions = (data: unknown): Option[] =>
  (Array.isArray(data) ? data : []).flatMap((item) => {
    const value = item?.value ?? item?.id ?? item?.label;
    return value == null ? [] : [{ value: String(value), label: String(item?.label ?? item?.name ?? value) }];
  });

export default function CreateOfflineImportPage() {
  const { message } = App.useApp();
  const { search } = useLocation();
  const params = new URLSearchParams(search);
  const [form] = Form.useForm<Fields>();
  const sql = params.get('type')?.toUpperCase() === 'SQL';
  const dameng = params.get('importType') === (sql ? 'DAMENG_SQL' : 'DAMENG_DMP');
  const importType = sql ? dameng ? 'DAMENG_SQL' : 'KINGBASE_SQL' : dameng ? 'DAMENG_DMP' : 'KINGBASE_DMP';
  const dbType = offlineImportTargetDbType(importType);
  const needsDatabase = sql || !dameng;
  const needsSchema = sql && supportsSchemaScope(dbType);
  const extension = sql ? '.sql' : '.dmp';

  const [step, setStep] = useState(0);
  const [file, setFile] = useState<FileResource>();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [sources, setSources] = useState<Option[]>([]);
  const [catalogError, setCatalogError] = useState<string>();
  const [databases, setDatabases] = useState<Option[]>([]);
  const [schemas, setSchemas] = useState<Option[]>([]);
  const [revision, setRevision] = useState(0);
  const [savedRevision, setSavedRevision] = useState<number>();
  const modalRef = useRef<DataSourceModalRef>(null);
  const savedId = useRef<string>();
  const sourceId = Form.useWatch('targetDatasourceId', { form, preserve: true });
  const database = Form.useWatch('targetDatabase', { form, preserve: true });
  const markDirty = () => setRevision((value) => value + 1);

  useEffect(() => {
    let active = true;
    fetchDataSourceOptions(dbType, 'SINK')
      .then((response) => {
        if (response.code !== 0) throw new Error(response.message);
        if (active) setSources(toOptions(response.data));
      })
      .catch(() => { if (active) setCatalogError('无法读取目标数据源，请稍后重试。'); });
    return () => { active = false; };
  }, [dbType]);

  useEffect(() => {
    setDatabases([]);
    setCatalogError(undefined);
    if (!sourceId || !needsDatabase) return;
    let active = true;
    dataSourceCatalogApi.listDatabases(sourceId).then((response) => {
      if (response.code !== 0) throw new Error(response.message);
      if (active) setDatabases(toOptions(response.data));
    }).catch(() => { if (active) setCatalogError('无法读取目标数据库，请检查所选数据源连接。'); });
    return () => { active = false; };
  }, [sourceId, needsDatabase]);

  useEffect(() => {
    setSchemas([]);
    if (!sourceId || !database || !needsSchema) return;
    let active = true;
    dataSourceCatalogApi.listSchemas(sourceId, database).then((response) => {
      if (response.code !== 0) throw new Error(response.message);
      if (active) setSchemas(toOptions(response.data));
    }).catch(() => { if (active) setCatalogError('无法读取目标 Schema，请检查所选数据库。'); });
    return () => { active = false; };
  }, [sourceId, database, needsSchema]);

  const selectSource = (id: string) => {
    form.setFieldsValue({ targetDatasourceId: id, targetDatabase: undefined, targetSchema: undefined });
    markDirty();
  };

  const createSource = () => modalRef.current?.open({
    operateType: DataSourceOperateType.Create, dbType, defaultUsage: 'SINK', hideBack: true,
    onSuccess: async () => {
      try {
        const response = await fetchDataSourceOptions(dbType, 'SINK');
        if (response.code !== 0) throw new Error(response.message);
        const next = toOptions(response.data);
        setSources(next);
        const added = next.find((option) => !sources.some((source) => source.value === option.value));
        if (added) selectSource(added.value);
      } catch {
        setCatalogError('数据源已创建，但无法刷新列表，请稍后重试。');
      }
    },
  });

  const selectFile = (resource: FileResource) => {
    if (!resource.name.toLowerCase().endsWith(extension)) {
      message.warning(`仅支持 ${extension} 文件`);
      return;
    }
    setFile(resource);
    setPickerOpen(false);
    markDirty();
  };

  const goList = () => history.push('/sync/file-ingest?tab=offline-import');
  const nextStep = async () => {
    try {
      await form.validateFields(['name', 'description']);
      setStep(1);
    } catch { /* Form items display their own validation errors. */ }
  };

  const save = async (combined = false) => {
    if (!file) throw new Error('请从文件资源库选择或上传导入文件');
    try {
      await form.validateFields();
    } catch (error) {
      const fields = (error as { errorFields?: Array<{ errors?: string[] }> } | null)?.errorFields;
      if (!fields?.length) throw error;
      throw new Error(fields[0]?.errors?.[0] || '请补全必填配置');
    }
    const values = form.getFieldsValue(true);
    const payload: OfflineImportTaskCreatePayload = {
      name: values.name.trim(),
      description: values.description,
      importType,
      fileResourceId: file.id,
      targetDatasourceId: values.targetDatasourceId,
      targetDatabase: needsDatabase ? values.targetDatabase : undefined,
      targetSchema: needsSchema ? values.targetSchema : undefined,
      options: sql
        ? { sourceSchema: values.sourceSchema?.trim() || undefined, encoding: values.encoding, stopOnError: values.stopOnError }
        : { sourceSchema: values.sourceSchema?.trim() || undefined, ...(dameng ? { ignoreErrors: values.ignoreErrors } : {}) },
    };
    // If release failed after creation, subsequent edits update that same saved definition.
    let id = savedId.current;
    if (id) {
      const response = await offlineImportTaskApi.update(id, payload);
      if (response?.code !== 0) throw new Error(response?.message || response?.msg || '保存配置失败');
    } else {
      const response = await offlineImportTaskApi.create(payload, { skipErrorHandler: true });
      if (response?.code !== 0) throw new Error(response?.message || response?.msg || '保存配置失败');
      id = response?.data?.id;
    }
    if (!id) throw new Error('保存配置后未收到任务 ID');
    savedId.current = String(id);
    setSavedRevision(revision);
    if (!combined) {
      message.success('配置已保存');
      history.push(`/sync/file-ingest/import/config/${encodeURIComponent(id)}`);
    }
    return id;
  };

  // 发布状态属于任务，不能随向导步骤的控件卸载。
  const activation = useSaveAndActivate({
    save,
    online: offlineImportTaskApi.online,
    run: (id) => offlineImportTaskApi.execute(id, { skipErrorHandler: true }),
    onSuccess: goList,
    isDirty: savedRevision !== revision,
  });
  const awaitingRun = !activation.canSave;
  const formLocked = activation.busy || awaitingRun;
  const goBack = () => {
    if (formLocked) return;
    if (step === 1) setStep(0);
    else returnToTrigger('/sync/file-ingest/select');
  };

  return (
    <div className="offline-import-create">
      <PageHeader onBack={goBack} backDisabled={formLocked} title={`新建${OFFLINE_IMPORT_TYPE_LABELS[importType]}导入`} className="offline-import-create__page-header" />
      <div className="offline-import-create__content !max-w-5xl">
        <Steps current={step} className="mb-6" items={[{ title: '任务信息' }, { title: '文件与去向' }]} />
        <Form form={form} layout="vertical" onValuesChange={markDirty} disabled={formLocked}
          initialValues={{ encoding: 'UTF-8', stopOnError: true, ignoreErrors: true }}>
          {step === 0 ? (
            <section className="offline-import-create__panel p-6">
              <Form.Item label="任务名称" name="name" rules={[{ required: true, whitespace: true, message: '请输入任务名称' }]}>
                <Input maxLength={64} showCount />
              </Form.Item>
              <Form.Item label="任务描述" name="description"><Input.TextArea rows={3} maxLength={256} showCount /></Form.Item>
              <Space><Button onClick={goList}>取消</Button><Button type="primary" onClick={() => void nextStep()}>下一步：文件与去向</Button></Space>
            </section>
          ) : (
            <div className="space-y-4">
              <section className="offline-import-create__panel p-6" aria-label="去向配置">
                <h2 className="text-base font-semibold">选择目标数据库</h2>
                {catalogError && <Alert type="warning" showIcon message={catalogError} className="mb-4" />}
                <Form.Item label="数据源名称" name="targetDatasourceId" rules={[{ required: true, message: '请选择目标数据源' }]}>
                  <Select showSearch optionFilterProp="label" placeholder="请选择目标数据源" options={sources} onChange={selectSource} />
                </Form.Item>
                <Button icon={<PlusOutlined />} onClick={createSource}>新建目标数据源</Button>
                {needsDatabase && (
                  <Form.Item className="mt-4" label="目标数据库" name="targetDatabase" rules={[{ required: true, message: '请选择目标数据库' }]}>
                    <Select options={databases} disabled={formLocked || !sourceId} showSearch optionFilterProp="label"
                      onChange={() => { form.setFieldValue('targetSchema', undefined); setCatalogError(undefined); }} />
                  </Form.Item>
                )}
                {needsSchema && <Form.Item label="Schema" name="targetSchema"><Select options={schemas} disabled={formLocked || !database} allowClear /></Form.Item>}
              </section>
              <section className="offline-import-create__panel p-6" aria-label="文件资源库">
                <h2 className="text-base font-semibold">文件资源库</h2>
                <p>{file?.name || `选择或上传 ${extension} 文件`}</p>
                <Space>
                  <Button onClick={() => setPickerOpen(true)} disabled={formLocked || uploading}>从文件资源库选择</Button>
                  <Upload showUploadList={false} accept={extension} disabled={formLocked || uploading}
                    beforeUpload={(value) => {
                      if (value.name.toLowerCase().endsWith(extension)) return true;
                      message.warning(`仅支持 ${extension} 文件`);
                      return Upload.LIST_IGNORE;
                    }}
                    customRequest={async ({ file: raw, onSuccess, onError }) => {
                      const selected = raw as File;
                      setUploading(true);
                      try {
                        const uploaded = (await uploadFileResources('/offline-import', [{ file: selected, relativePath: selected.name }]))?.resources?.[0];
                        if (!uploaded) throw new Error('文件上传失败');
                        selectFile({ id: String(uploaded.id), name: uploaded.name || selected.name, size: Number(uploaded.size ?? selected.size), kind: 'FILE' });
                        onSuccess?.(uploaded);
                      } catch (error) {
                        message.error(error instanceof Error ? error.message : '文件上传失败');
                        onError?.(error instanceof Error ? error : new Error('文件上传失败'));
                      } finally { setUploading(false); }
                    }}>
                    <Button icon={<InboxOutlined />} loading={uploading}>上传文件</Button>
                  </Upload>
                </Space>
                <Collapse className="mt-4" ghost items={[{ key: 'advanced', label: '高级选项', forceRender: true, children: (
                  <>
                    <Form.Item label={sql ? 'SQL 源 Schema' : '还原源 Schema'} name="sourceSchema"><Input allowClear /></Form.Item>
                    {sql && <>
                      <Form.Item label="文件编码" name="encoding"><Select options={[{ value: 'UTF-8' }, { value: 'GBK' }]} /></Form.Item>
                      <Form.Item label="出错时停止" name="stopOnError"><Radio.Group options={[{ value: true, label: '停止' }, { value: false, label: '继续执行' }]} /></Form.Item>
                    </>}
                    {!sql && dameng && (
                      <Form.Item label="忽略对象已存在等错误" name="ignoreErrors">
                        <Radio.Group options={[{ value: true, label: '忽略' }, { value: false, label: '不忽略' }]} />
                      </Form.Item>
                    )}
                  </>
                ) }]} />
              </section>
            </div>
          )}
        </Form>
        {step === 1 && <div className="mt-4 space-y-4">
          {awaitingRun && <Alert type="warning" showIcon message="任务已上线。请重试启动，或返回任务列表下线后再修改配置。" />}
          <div className="flex flex-wrap items-center justify-between gap-4">
            <Space>
              <Button onClick={goBack} disabled={formLocked}>返回上一步</Button>
              <Button onClick={goList} disabled={activation.busy}>{awaitingRun ? '返回任务列表' : '取消'}</Button>
            </Space>
            <SaveAndActivateButtons state={activation} disabled={uploading || pickerOpen} />
          </div>
        </div>}
      </div>
      <AddOrEditDataSourceModal ref={modalRef} />
      <FileResourcePicker open={pickerOpen} selectionMode="file" title="选择文件资源库文件" onCancel={() => setPickerOpen(false)} onSelect={selectFile} />
    </div>
  );
}
