import { returnToTrigger } from '@/pages/common/utils/returnFocus';
import { FileOutlined } from '@ant-design/icons';
import { history, useLocation, useParams } from '@umijs/max';
import { Button, Form, Input } from 'antd';
import { useEffect, useRef, useState } from 'react';
import {
  DataSourceSelect,
  type DataSourceType,
  generateTaskTargetDataSourceOptions,
} from '@/pages/batch-link-up/DataSourceSelect';
import IconRightArrow from '@/pages/batch-link-up/IconRightArrow';
import BottomActionBar from '@/pages/batch-link-up/detail/components/BottomActionBar';
import PageHeader from '@/pages/batch-link-up/detail/components/PageHeader';
import ModeCard from '@/pages/batch-link-up/detail/components/ModeCard';
import { buildDefaultJobName, STEP_THEME } from '@/pages/batch-link-up/detail/constants';
import CommonClientLinkSection, {
  type ConnectivityStatus,
} from '@/pages/common/components/CommonClientLinkSection';
import { DATA_SOURCE_REGISTRY, DEFAULT_TASK_TARGET_DATASOURCE_TYPE } from '@/pages/data-source/dataSourceRegistry';
import DatabaseIcons from '@/pages/data-source/icon/DatabaseIcons';
import {
  FILE_RESOURCE_SOURCE,
  fileTaskDraftKey,
  type FileTaskDetailConfig,
} from './types';

const fileResourceOption: DataSourceType = {
  value: FILE_RESOURCE_SOURCE.dbType,
  connectorType: FILE_RESOURCE_SOURCE.connectorType,
  pluginName: FILE_RESOURCE_SOURCE.pluginName,
  rawLabel: '平台文件库',
  sourceManaged: true,
  label: (
    <div className="flex items-center">
      <FileOutlined className="text-[22px] text-blue-600" />
      <span className="ml-2">平台文件库</span>
    </div>
  ),
};

const toFileOption = (item: (typeof DATA_SOURCE_REGISTRY)[number]): DataSourceType => ({
  value: item.dbType,
  connectorType: item.connectorType,
  pluginName: item.pluginName || item.connectorType,
  rawLabel: item.label,
  label: (
    <div className="flex items-center">
      <DatabaseIcons dbType={item.dbType} width="22px" height="22px" />
      <span className="ml-2">{item.label}</span>
    </div>
  ),
});

const remoteFileOptions = DATA_SOURCE_REGISTRY
  .filter((item) => item.category === 'FILE_TRANSFER')
  .map(toFileOption);

export const FILE_INGEST_DETAIL_CONFIG: FileTaskDetailConfig = {
  taskType: 'FILE_INGEST',
  mode: 'GUIDE_SINGLE',
  listPath: '/sync/file-ingest',
  configPath: '/sync/file-ingest/:id/config/single',
  title: '离线文件导入',
  sourceOptions: [fileResourceOption],
  targetOptions: generateTaskTargetDataSourceOptions(),
  defaultSource: FILE_RESOURCE_SOURCE,
  defaultTarget: DEFAULT_TASK_TARGET_DATASOURCE_TYPE,
};

export const FILE_TRANSFER_DETAIL_CONFIG: FileTaskDetailConfig = {
  taskType: 'FILE_TRANSFER',
  mode: 'FILE_SYNC',
  listPath: '/sync/file-transfer',
  configPath: '/sync/file-transfer/:id/config/file-sync',
  title: '文件同步任务',
  sourceOptions: [fileResourceOption, ...remoteFileOptions],
  targetOptions: remoteFileOptions,
  defaultSource: FILE_RESOURCE_SOURCE,
  defaultTarget: {
    dbType: 'MINIO',
    connectorType: 'S3File',
    pluginName: 'S3File',
  },
};

const defaultDetailDraft = (config: FileTaskDetailConfig, id: string) => ({
  id,
  taskType: config.taskType,
  mode: config.mode,
  sourceType: config.defaultSource,
  targetType: config.defaultTarget,
  jobName: '',
  jobDesc: '',
});

const sourceManaged = (sourceType: { dbType?: string }) =>
  String(sourceType?.dbType || '').toUpperCase() === 'FILE_RESOURCE';

interface TaskDetailWizardProps {
  config: FileTaskDetailConfig;
}

const TaskDetailWizard: React.FC<TaskDetailWizardProps> = ({ config }) => {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const [form] = Form.useForm();
  const [params, setParams] = useState<any>();
  const [showConnectivityGuard, setShowConnectivityGuard] = useState(false);
  const [activeStep, setActiveStep] = useState<'base' | 'client'>(() => new URLSearchParams(location.search).get('step') === 'client' ? 'client' : 'base');
  const [sourceType, setSourceType] = useState<any>(config.defaultSource);
  const [targetType, setTargetType] = useState<any>(config.defaultTarget);
  const [clientId, setClientId] = useState<string>();
  const [sourceDataSourceId, setSourceDataSourceId] = useState<string>();
  const [targetDataSourceId, setTargetDataSourceId] = useState<string>();
  const [sourceTestStatus, setSourceTestStatus] = useState<ConnectivityStatus>('idle');
  const [targetTestStatus, setTargetTestStatus] = useState<ConnectivityStatus>('idle');
  const clientSectionRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  // 与批量/实时同步一致：按当前来源/去向生成默认任务名，用户手动改名后不再覆盖。
  const autoJobNameRef = useRef(buildDefaultJobName(config.defaultSource, config.defaultTarget));

  const syncAutoJobName = (nextSource: any, nextTarget: any) => {
    const nextName = buildDefaultJobName(nextSource, nextTarget);
    const currentName = String(form.getFieldValue('jobName') || '').trim();
    const previousAuto = autoJobNameRef.current;
    if (!currentName || currentName === previousAuto) {
      form.setFieldValue('jobName', nextName);
      autoJobNameRef.current = nextName;
    }
  };

  const isSourceManaged = sourceManaged(sourceType);
  const sourceLabel = isSourceManaged ? '平台文件库' : '远端文件系统';
  const targetLabel = config.taskType === 'FILE_TRANSFER' ? '目标文件系统' : '目标表';

  useEffect(() => {
    if (!id) return;
    const key = fileTaskDraftKey(config.taskType, id);
    const cached = sessionStorage.getItem(key);
    if (!cached) {
      const defaultName = buildDefaultJobName(config.defaultSource, config.defaultTarget);
      autoJobNameRef.current = defaultName;
      setParams({ ...defaultDetailDraft(config, id), jobName: defaultName });
      form.setFieldsValue({ jobName: defaultName, mode: config.mode });
      return;
    }

    try {
      const data = JSON.parse(cached);
      const nextSourceType = data?.sourceType || config.defaultSource;
      const nextTargetType = data?.targetType || config.defaultTarget;
      const defaultName = buildDefaultJobName(nextSourceType, nextTargetType);
      const jobName = data?.jobName || defaultName;
      autoJobNameRef.current = data?.jobName ? jobName : defaultName;
      setParams({ ...defaultDetailDraft(config, id), ...data, jobName });
      setSourceType(nextSourceType);
      setTargetType(nextTargetType);
      setClientId(data?.clientId);
      setSourceDataSourceId(data?.sourceDataSourceId);
      setTargetDataSourceId(data?.targetDataSourceId);
      setSourceTestStatus(data?.sourceTestStatus === 'success' ? 'success' : 'idle');
      setTargetTestStatus(data?.targetTestStatus === 'success' ? 'success' : 'idle');
      form.setFieldsValue({
        jobName,
        jobDesc: data?.jobDesc || '',
        mode: config.mode,
      });
    } catch {
      const defaultName = buildDefaultJobName(config.defaultSource, config.defaultTarget);
      autoJobNameRef.current = defaultName;
      setParams({ ...defaultDetailDraft(config, id), jobName: defaultName });
      form.setFieldsValue({ jobName: defaultName, mode: config.mode });
    }
  }, [config, form, id, location.search]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [activeStep]);

  const handleSourceChange = (value: string, option: any) => {
    const next = {
      dbType: value,
      connectorType: option?.connectorType,
      pluginName: option?.pluginName,
      sourceManaged: option?.sourceManaged,
      ...(config.taskType === 'FILE_INGEST' && value.toUpperCase() === 'FILE_RESOURCE'
        ? {
            fileFormatType: sourceType?.fileFormatType,
            formatLocked: sourceType?.formatLocked,
          }
        : {}),
    };
    // SQLite/DuckDB 是文件资源的解析类型，切换或重新确认平台文件库时需要随草稿保留。
    if (next.fileFormatType) {
      console.info('[文件导入] 保留已选择的数据库文件类型', next.fileFormatType);
    }
    setSourceType(next);
    setSourceDataSourceId(undefined);
    setSourceTestStatus('idle');
    syncAutoJobName(next, targetType);
  };

  const handleTargetChange = (value: string, option: any) => {
    const next = {
      dbType: value,
      connectorType: option?.connectorType,
      pluginName: option?.pluginName,
    };
    setTargetType(next);
    setTargetDataSourceId(undefined);
    setTargetTestStatus('idle');
    syncAutoJobName(sourceType, next);
  };

  const canGoNextFromClient = (isSourceManaged || sourceTestStatus === 'success')
    && targetTestStatus === 'success';

  const goBack = () => returnToTrigger(config.listPath);

  const goBaseStep = () => setActiveStep('base');

  const goClientStep = async () => {
    try {
      await form.validateFields(['jobName']);
    } catch {
      return;
    }
    setActiveStep('client');
  };

  const persistDraftAndEnterConfig = () => {
    const values = form.getFieldsValue(true);
    const nextDraft = {
      ...(params || defaultDetailDraft(config, id || '')),
      ...values,
      id,
      taskType: config.taskType,
      mode: config.mode,
      sourceType,
      targetType,
      clientId,
      sourceDataSourceId,
      targetDataSourceId,
      sourceTestStatus,
      targetTestStatus,
      checkedConnections: { clientId, sourceId: sourceDataSourceId, targetId: targetDataSourceId },
    };
    sessionStorage.setItem(fileTaskDraftKey(config.taskType, String(id)), JSON.stringify(nextDraft));
    history.push(`${config.configPath.replace(':id', encodeURIComponent(String(id)))}?scene=create`);
  };

  const handleNextWithGuard = async () => {
    if (activeStep === 'base') {
      await goClientStep();
      return;
    }

    if (!canGoNextFromClient) {
      setShowConnectivityGuard(true);
      return;
    }
    setShowConnectivityGuard(false);

    persistDraftAndEnterConfig();
  };

  if (!params) {
    // 深链兜底态：任务数据经列表页缓存进入，缺失时给页壳 + 返回 + 引导。
    return (
      <Form form={form} layout="vertical">
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 12,
          padding: '96px 24px',
        }}
      >
        <strong style={{ fontSize: 16, color: 'var(--st-color-text-primary)' }}>
          未找到任务数据
        </strong>
        <span style={{ fontSize: 14, color: 'var(--st-color-text-muted)' }}>
          任务数据在从列表进入时缓存；请回到{config.title}任务列表，重新进入创建流程。
        </span>
        <Button type="primary" onClick={goBack}>
          返回任务列表
        </Button>
      </div>
      </Form>
    );
  }

  const isBaseStep = activeStep === 'base';
  const isClientStep = activeStep === 'client';
  const isBaseDone = activeStep === 'client';

  const basePillClass = isBaseStep
    ? STEP_THEME.base.pill
    : isBaseDone
      ? STEP_THEME.base.pillDone
      : STEP_THEME.base.pillInactive;

  const baseDotClass = isBaseStep
    ? STEP_THEME.base.dot
    : isBaseDone
      ? STEP_THEME.base.dotDone
      : STEP_THEME.base.dotInactive;

  const clientPillClass = isClientStep
    ? STEP_THEME.client.pill
    : STEP_THEME.client.pillInactive;

  const clientDotClass = isClientStep
    ? STEP_THEME.client.dot
    : STEP_THEME.client.dotInactive;

  const stepProgress = isClientStep ? '100%' : '0%';

  return (
    <div className="min-h-screen bg-white">
      <PageHeader onBack={goBack} title={config.title} />

      <div className="mx-auto w-full max-w-[1540px] px-6 pb-28 pt-6">
        <div className="sticky top-0 z-20 mb-6 bg-white/95 pt-1 backdrop-blur">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={goBaseStep}
              className={[
                'flex items-center gap-2 rounded-full px-3 py-1.5 text-base transition-all duration-200',
                basePillClass,
              ].join(' ')}
            >
              <span
                className={[
                  'flex h-5 w-5 items-center justify-center rounded-full text-[14px] font-semibold transition-all duration-200',
                  baseDotClass,
                ].join(' ')}
              >
                1
              </span>
              基础配置
            </button>

            <div className="relative h-[2px] flex-1 overflow-hidden rounded-full bg-[#EAECF0]">
              <div
                className="absolute left-0 top-0 h-full rounded-full transition-[width] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
                style={{
                  width: stepProgress,
                  background: 'rgba(23,92,211,0.25)',
                }}
              />
            </div>

            <button
              type="button"
              onClick={() => void goClientStep()}
              className={[
                'flex items-center gap-2 rounded-full px-3 py-1.5 text-base transition-all duration-200',
                clientPillClass,
              ].join(' ')}
            >
              <span
                className={[
                  'flex h-5 w-5 items-center justify-center rounded-full text-[14px] font-semibold transition-all duration-200',
                  clientDotClass,
                ].join(' ')}
              >
                2
              </span>
              连接与引擎
            </button>
          </div>
        </div>

        <div
          ref={scrollRef}
          style={{ height: 'calc(100vh - 260px)', overflow: 'auto' }}
        >
          <Form form={form} layout="vertical">
            <div
              className={[
                'overflow-hidden rounded-[24px] border border-[#EAECF0] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)]',
                isBaseStep ? '' : 'hidden',
              ].join(' ')}
            >
              {isBaseStep && (
                <div className="p-6">
                  <div className="space-y-6 rounded-[24px] bg-white shadow-sm">
                    <div className="rounded-2xl border border-[#E4E7EC] bg-[#FAFBFC] p-5">
                      <div className="mb-3 text-[14px] font-medium text-[color:var(--st-color-text-primary)]">
                        数据同步方式
                      </div>
                      <div className="flex items-center gap-3">
                        <DataSourceSelect
                          value={sourceType}
                          onChange={handleSourceChange}
                          dataSourceOptions={config.sourceOptions}
                          placeholder="请选择来源"
                          prefix="来源"
                          width="48%"
                        />
                        <div className="text-[color:var(--st-color-text-muted)]">
                          <IconRightArrow />
                        </div>
                        <DataSourceSelect
                          value={targetType}
                          onChange={handleTargetChange}
                          dataSourceOptions={config.targetOptions}
                          placeholder="请选择去向"
                          prefix="去向"
                          width="48%"
                        />
                      </div>
                    </div>

                    <div className="space-y-4">
                      <div className="text-[14px] font-medium text-[color:var(--st-color-text-primary)]">
                        任务信息
                      </div>
                      <div className="grid grid-cols-1 gap-4">
                        <Form.Item
                          label="任务名称"
                          name="jobName"
                          rules={[{ required: true, message: '请输入任务名称' }]}
                          className="mb-0"
                        >
                          <Input
                            placeholder={
                              config.taskType === 'FILE_TRANSFER'
                                ? '例如：平台文件库 → S3 归档'
                                : '例如：销售订单文件 → ZeoneDB-D'
                            }
                            className="!h-[36px] !rounded-[12px]"
                          />
                        </Form.Item>
                        <Form.Item label="任务描述" name="jobDesc" className="mb-0">
                          <Input.TextArea
                            placeholder="描述同步范围、用途、注意事项等"
                            rows={3}
                            className="!rounded-xl"
                          />
                        </Form.Item>
                      </div>
                    </div>
                    {params.datapackCsvImport && (
                      <div>
                        <div className="mb-3 text-base font-medium">配置模式</div>
                        <div className="grid grid-cols-2 gap-3">
                          <ModeCard
                            value="GUIDE_SINGLE"
                            current={params.datapackMode === 'multi' ? 'GUIDE_MULTI' : 'GUIDE_SINGLE'}
                            title="单表导入"
                            desc="选择一个 CSV 并配置目标表，保存后可更换数据包。"
                            onSelect={() => setParams((previous: any) => ({ ...previous, datapackMode: 'single' }))}
                          />
                          <ModeCard
                            value="GUIDE_MULTI"
                            current={params.datapackMode === 'multi' ? 'GUIDE_MULTI' : 'GUIDE_SINGLE'}
                            title="多表导入"
                            desc="勾选包内多个 CSV，在同一个任务中自动创建并写入同名表。"
                            onSelect={() => setParams((previous: any) => ({ ...previous, datapackMode: 'multi' }))}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

            </div>
          </Form>

          {isClientStep && (
            <div className="overflow-hidden rounded-[24px] border border-[#EAECF0] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
              <CommonClientLinkSection
                  showConnectivityGuard={showConnectivityGuard}
                  activeStep={activeStep}
                  sourceType={sourceType}
                  targetType={targetType}
                  sourceLabel={sourceLabel}
                  targetLabel={targetLabel}
                  clientId={clientId}
                  setClientId={setClientId}
                  handleSourceChange={handleSourceChange}
                  handleTargetChange={handleTargetChange}
                  sourceDataSourceId={sourceDataSourceId}
                  targetDataSourceId={targetDataSourceId}
                  setSourceDataSourceId={setSourceDataSourceId}
                  setTargetDataSourceId={setTargetDataSourceId}
                  sourceTestStatus={sourceTestStatus}
                  targetTestStatus={targetTestStatus}
                  setSourceTestStatus={setSourceTestStatus}
                  setTargetTestStatus={setTargetTestStatus}
                  sourceDataSourceTypeOptions={config.sourceOptions}
                  targetDataSourceTypeOptions={config.targetOptions}
                  sourceManaged={isSourceManaged}
                  sectionRef={clientSectionRef}
                  scene="offline"
                  sourceTitle="来源"
                  targetTitle={targetLabel}
                  sourceCreateText="新建来源数据源"
                  targetCreateText="新建去向数据源"
              />
            </div>
          )}
        </div>
      </div>

      <BottomActionBar
        onCancel={goBack}
        onNext={() => void handleNextWithGuard()}
        onPrev={isClientStep ? goBaseStep : undefined}
        nextText={isBaseStep ? '下一步：连接与引擎' : config.taskType === 'FILE_TRANSFER' ? '进入同步配置' : '进入导入配置'}
        hintText={
          isBaseStep
            ? '先完成基础信息，再选择引接引擎并测试来源与去向连接'
            : '通过连接测试后即可进入配置'
        }
      />
    </div>
  );
};

export default TaskDetailWizard;
