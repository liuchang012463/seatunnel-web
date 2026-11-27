import AdvancedConfig from '@/components/AdvancedConfig';
import { createTimeVariable, fetchTimeVariableList, fetchTimeVariablePage } from '@/pages/knowledge-management/api';
import { Alert, Button, Collapse, Modal, Select, Space, Switch } from 'antd';
import React, { useEffect, useId, useRef, useState } from 'react';

type Validity = { enabled?: boolean; fieldName?: string; timeVariable?: string };
const PRESET_DAYS = [1, 7, 30] as const;
const TIME_FORMAT = 'yyyy-MM-dd HH:mm:ss';

/** 只保存可选筛选配置；执行时复用现有时间变量，不改变普通任务。 */
export default function SourceValidityFields({ value = {}, fields = [], onChange, onLoadFields }: {
  value?: Validity;
  fields?: any[];
  onChange: (value: Validity) => void;
  onLoadFields: () => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [variables, setVariables] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<number>();
  const [presetError, setPresetError] = useState('');
  const [modal, modalHolder] = Modal.useModal();
  const latest = useRef({ value, onChange });
  latest.current = { value, onChange };
  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const result = await fetchTimeVariableList();
      if (result.code !== 0) throw new Error(result.message || '时间变量读取失败');
      setVariables(result.data || []);
    } catch (e: any) {
      setError(e.message || '时间变量读取失败');
    } finally { setLoading(false); }
  };
  useEffect(() => { if (open) void load(); }, [open]);
  const selectPreset = async (days: number) => {
    const paramName = `st_recent_${days}_days`;
    const expression = `now-${days}d`;
    const label = `近 ${days} 天`;
    setBusy(days);
    setPresetError('');
    try {
      // 筛选协议只接受已启用的变量名。先核对同名变量，避免把已有自定义表达式当作预设。
      const result = await fetchTimeVariablePage({ pageNo: 1, pageSize: 50, keyword: paramName });
      if (result.code !== 0) throw new Error(result.message || '时间变量读取失败');
      const existing = (result.data?.records ?? result.data?.bizData ?? [])
        .find((item) => item.paramName === paramName);
      if (existing) {
        if (!existing.enabled || existing.valueType !== 'DYNAMIC'
          || existing.expression?.trim() !== expression || existing.timeFormat !== TIME_FORMAT) {
          throw new Error(`「${label}」同名时间变量未启用或配置不同，请在高级选项中选择可用变量。`);
        }
      } else {
        const confirmed = await modal.confirm({
          title: `添加「${label}」时间变量？`,
          content: '首次使用需要在参数与变量字典添加一条可复用的时间变量。任务每次运行时会重新计算。',
          okText: '添加并使用',
          cancelText: '取消',
        });
        if (!confirmed) return;
        const created = await createTimeVariable({
          paramName, paramDesc: label, expression, timeFormat: TIME_FORMAT,
          enabled: true, variableSource: 'CUSTOM', valueType: 'DYNAMIC',
        });
        if (created.code !== 0) throw new Error(created.message || '无法创建时间变量');
        void load();
      }
      if (latest.current.value.enabled) {
        latest.current.onChange({ ...latest.current.value, timeVariable: paramName });
      }
    } catch (e) {
      setPresetError(e instanceof Error ? e.message : '时间预设暂不可用，请在高级选项中选择已有变量。');
    } finally {
      setBusy(undefined);
    }
  };
  const options = fields.filter((column) => /date|time/i.test(String(column.type || column.fieldType || column.dataType || '')))
    .map((column) => ({ value: column.originFieldName || column.fieldName || column.name,
      label: column.originFieldName || column.fieldName || column.name }));
  return <>{modalHolder}<Collapse activeKey={open ? ['time'] : []} onChange={(keys) => setOpen(keys.includes('time'))}
    items={[{ key: 'time', label: `按时间筛选${value.enabled ? ' · 已启用' : '（可选）'}`, children: <Space direction="vertical" style={{ width: '100%' }} size="middle">
      <Space><Switch id={`${id}-enabled`} checked={!!value.enabled} onChange={(enabled) => onChange({ ...value, enabled })} />
        <label htmlFor={`${id}-enabled`}>只采集指定时间之后的数据</label></Space>
      {value.enabled && <>
        <div><label htmlFor={`${id}-field`}>时间字段</label>
          <Select id={`${id}-field`} value={value.fieldName} options={options} style={{ width: '100%', marginTop: 8 }}
            showSearch placeholder="选择时间字段" onChange={(fieldName) => onChange({ ...value, fieldName })} />
          {!options.length && <Button type="link" onClick={onLoadFields}>解析来源字段</Button>}</div>
        <div>
          <div style={{ marginBottom: 8 }}>常用时间范围</div>
          <Space wrap>{PRESET_DAYS.map((days) => {
            const selected = value.timeVariable === `st_recent_${days}_days`;
            return <Button key={days} type={selected ? 'primary' : 'default'} aria-pressed={selected}
              loading={busy === days} disabled={busy !== undefined && busy !== days}
              onClick={() => void selectPreset(days)}>近 {days} 天</Button>;
          })}</Space>
        </div>
        {presetError && <Alert type="error" message={presetError} />}
        <AdvancedConfig label="高级选项 · 时间变量">
          <Space direction="vertical" style={{ width: '100%' }}>
            <label htmlFor={`${id}-variable`}>起始时间变量</label>
            <Select id={`${id}-variable`} loading={loading} value={value.timeVariable} style={{ width: '100%' }}
              options={variables.map((item) => ({ value: item.label, label: item.label }))}
              showSearch optionFilterProp="label" placeholder="选择已有时间变量" onChange={(timeVariable) => onChange({ ...value, timeVariable })} />
            {error && <Alert type="error" message={error} action={<Button onClick={load}>重试</Button>} />}
            {!loading && !error && !variables.length && <Alert type="info" message="暂无启用的时间变量，请先在参数与变量字典的时间变量中配置。" />}
          </Space>
        </AdvancedConfig>
        <Alert type="info" message={value.fieldName && value.timeVariable
          ? <code>{`${value.fieldName} >= \u0024{var:${value.timeVariable}}`}</code> : '选择字段和变量后，系统自动合并 WHERE 条件。'}
          description="每次执行重新计算时间变量。任务配置预览包含此条件；来源样例预览仍展示原始样例。" />
      </>}
    </Space> }]} /></>;
}
