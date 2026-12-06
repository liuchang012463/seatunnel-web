import { Alert, Button, DatePicker, Input, Radio, Select, Space, Switch, Tag } from 'antd';
import dayjs from 'dayjs';
import { useEffect, useRef, useState } from 'react';
import { dataSourceCatalogApi, type FileFilterPreview } from '@/pages/data-source/service';
import FileRegexPatternInput from './FileRegexPatternInput';
import { getFileFilterCheck, getFileFilterMode, normalizeLegacyFileFilter, type FileFilterConfig, type FileFilterMode, type FileRules } from './fileFilter';

const TIME_FORMAT = 'YYYY-MM-DD HH:mm:ss';
const EXAMPLE_SAMPLES = 'a_01.txt\nb_01.txt\na_01.csv';
const SAMPLE_LIMIT = 40;

const textRules = [
  { field: 'prefix', label: '文件名前缀', example: 'order_' },
  { field: 'contains', label: '包含关键词', example: 'daily' },
  { field: 'wildcard', label: '文件名通配符', example: 'order_*.csv' },
  { field: 'excludeContains', label: '排除含关键词的文件', example: 'backup' },
] as const;

const tagRules = [
  { field: 'extensions', label: '匹配扩展名', example: 'csv、xlsx' },
  { field: 'excludeExtensions', label: '排除扩展名', example: 'tmp、part' },
  { field: 'excludeDirectories', label: '排除子目录名', example: 'archive' },
] as const;

interface Props {
  config: FileFilterConfig;
  onChange: (patch: Partial<FileFilterConfig>) => void;
}

export default function FileFilterPanel({ config: original, onChange }: Props) {
  const config = normalizeLegacyFileFilter(original);
  const mode = getFileFilterMode(config);
  const rules = config.fileFilterRules || {};
  const [samples, setSamples] = useState(EXAMPLE_SAMPLES);
  const [result, setResult] = useState<{ key: string; data: FileFilterPreview }>();
  const [loadingSamples, setLoadingSamples] = useState(false);
  const [samplesNotice, setSamplesNotice] = useState('');
  const browseRequest = useRef<AbortController>();
  const sampleNames = mode === 'REGEX' ? samples.split(/\r?\n/).filter((sample) => sample.trim()) : undefined;
  const request = getFileFilterCheck(config, sampleNames);
  const key = JSON.stringify(request);
  const response = result?.key === key ? result.data : undefined;

  useEffect(() => {
    if (mode === 'ALL') return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const res = await dataSourceCatalogApi.checkFileFilter(JSON.parse(key), controller.signal);
        if (!controller.signal.aborted) {
          setResult({ key, data: res?.data ?? { pattern: '', fullPath: false, samples: [], error: '无法校验文件规则，请重试。' } });
        }
      } catch (failure: any) {
        if (!controller.signal.aborted) {
          setResult({ key, data: { pattern: '', fullPath: false, samples: [], error: failure?.message || '无法校验文件规则，请重试。' } });
        }
      }
    }, 280);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [mode, key]);

  useEffect(() => () => browseRequest.current?.abort(), []);

  const switchMode = (next: FileFilterMode) => {
    onChange({
      fileFilterMode: next,
      fileFilterRules: next === 'RULES' ? config.fileFilterRules : undefined,
      fileFilterPattern: next === 'REGEX' ? config.fileFilterPattern : undefined,
      filenameExtension: next === 'REGEX' ? config.filenameExtension : undefined,
      fileFilterModifiedStart: next === 'ALL' ? undefined : config.fileFilterModifiedStart,
      fileFilterModifiedEnd: next === 'ALL' ? undefined : config.fileFilterModifiedEnd,
      recursiveFileScan: next === 'ALL' ? undefined : config.recursiveFileScan,
    });
  };

  const updateRules = (patch: Partial<FileRules>) => onChange({
    fileFilterMode: 'RULES', fileFilterRules: { ...rules, ...patch }, filenameExtension: undefined,
  });

  const loadSamples = async () => {
    if (!request.datasourceId || !request.path) return;
    const controller = new AbortController();
    browseRequest.current?.abort();
    browseRequest.current = controller;
    setLoadingSamples(true);
    setSamplesNotice('');
    try {
      const res = await dataSourceCatalogApi.browseFiles(String(request.datasourceId), request.path, controller.signal);
      if (controller.signal.aborted) return;
      if (!res?.data) throw new Error('未能读取当前目录。');
      const files = res.data.entries.filter((entry) => entry.type === 'FILE');
      if (!files.length) {
        setSamplesNotice('当前目录没有可试测的文件。');
        return;
      }
      setSamples(files.slice(0, SAMPLE_LIMIT).map((entry) => entry.name).join('\n'));
      if (files.length > SAMPLE_LIMIT) setSamplesNotice(`已载入该目录的前 ${SAMPLE_LIMIT} 个文件名。`);
    } catch (failure: any) {
      if (!controller.signal.aborted) setSamplesNotice(failure?.message || '未能读取当前目录。');
    } finally {
      if (!controller.signal.aborted) setLoadingSamples(false);
    }
  };

  return (
    <section className="workflow-panel__group space-y-3" aria-label="文件筛选规则">
      <div className="workflow-panel__group-head">
        <div className="workflow-panel__group-kicker">文件筛选规则</div>
      </div>
      <Radio.Group value={mode} optionType="button" onChange={(event) => switchMode(event.target.value)} options={[
        { label: '全部文件', value: 'ALL' }, { label: '规则筛选', value: 'RULES' }, { label: '正则筛选', value: 'REGEX' },
      ]} />
      {mode === 'RULES' && (
        <div className="space-y-2">
          {textRules.map(({ field, label, example }) => (
            <div key={field}>
              <label htmlFor={`file-rule-${field}`}>{label}</label>
              <Input id={`file-rule-${field}`} value={rules[field] ?? ''} placeholder={example}
                maxLength={120} onChange={(event) => updateRules({ [field]: event.target.value })} />
            </div>
          ))}
          {tagRules.filter(({ field }) => field !== 'excludeDirectories' || request.datasourceId).map(({ field, label, example }) => (
            <div key={field}>
              <label htmlFor={`file-rule-${field}`}>{label}</label>
              <Select
                id={`file-rule-${field}`}
                className="w-full"
                mode="tags"
                value={rules[field] ?? []}
                tokenSeparators={[',', '，', '、']}
                placeholder={`${example}（回车添加）`}
                onChange={(values: string[]) => updateRules({ [field]: values })}
              />
            </div>
          ))}
          <div>
            <label htmlFor="compiled-file-rule">等效 Java 正则</label>
            <Input.TextArea id="compiled-file-rule" value={response?.pattern || ''} rows={2} readOnly
              placeholder={response ? '不限制文件名' : '等待规则校验…'} />
            {response?.patternError && <Alert type="error" showIcon message={response.patternError} />}
          </div>
        </div>
      )}
      {mode === 'REGEX' && (
        <>
          <FileRegexPatternInput value={config.fileFilterPattern} invalid={Boolean(response?.patternError)}
            onChange={(value) => onChange({ fileFilterMode: 'REGEX', fileFilterPattern: value,
              fileFilterRules: config.fileFilterRules, filenameExtension: config.filenameExtension })} />
          {response?.patternError && <Alert type="error" showIcon message={response.patternError} />}
          {rules.extensions !== undefined && (
            <div>
              <label htmlFor="legacy-multiple-extensions">同时匹配扩展名</label>
              <Select id="legacy-multiple-extensions" className="w-full" mode="tags"
                value={rules.extensions} tokenSeparators={[',', '，', '、']}
                onChange={(extensions: string[]) => onChange({
                  fileFilterMode: 'REGEX', fileFilterRules: { extensions }, filenameExtension: undefined,
                })} />
            </div>
          )}
          {config.filenameExtension !== undefined && (
            <div>
              <label htmlFor="legacy-file-extension">旧版扩展名（单后缀）</label>
              <Input id="legacy-file-extension" value={config.filenameExtension}
                onChange={(event) => onChange({ filenameExtension: event.target.value })} />
            </div>
          )}
          <div>
            <label htmlFor="file-filter-samples">正则匹配校验器</label>
            <Input.TextArea id="file-filter-samples" aria-label="试测文件名" rows={3} value={samples}
              maxLength={8192} placeholder="每行一个文件名或路径，最多 40 个"
              onChange={(event) => { setSamples(event.target.value); setSamplesNotice(''); }} />
            <Space wrap className="my-2">
              <Button size="small" onClick={() => { setSamples(EXAMPLE_SAMPLES); setSamplesNotice(''); }}>
                恢复演示样本
              </Button>
              <Button size="small" disabled={!request.datasourceId || !request.path} loading={loadingSamples} onClick={loadSamples}>
                试测当前目录文件
              </Button>
            </Space>
            {samplesNotice && <div role="status">{samplesNotice}</div>}
            {response?.sampleError && <Alert type="warning" showIcon message={response.sampleError} />}
            {response?.fullPath && <div>按完整路径匹配</div>}
            <ul className="m-0 max-h-40 list-none overflow-y-auto p-0" aria-live="polite">
              {response?.samples.map(({ name, matched }, index) => (
                <li key={`${index}-${name}`} className="flex items-center justify-between gap-2 py-0.5">
                  <span className="min-w-0 truncate" title={name}>{name}</span>
                  <Tag color={matched ? 'success' : 'default'}>{matched ? '命中' : '未命中'}</Tag>
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
      {mode !== 'ALL' && (
        <div className="space-y-2">
          <Space>
            <label htmlFor="recursive-file-scan">递归扫描子目录</label>
            <Switch id="recursive-file-scan" checked={config.recursiveFileScan !== false}
              onChange={(checked) => onChange({ recursiveFileScan: checked })} />
          </Space>
          <div className="grid grid-cols-2 gap-2">
            {([
              ['fileFilterModifiedStart', '修改时间起点（含）'],
              ['fileFilterModifiedEnd', '修改时间终点（不含）'],
            ] as const).map(([field, label]) => (
              <div key={field}>
                <label htmlFor={field}>{label}</label>
                <DatePicker id={field} className="w-full" showTime format={TIME_FORMAT}
                  value={config[field] ? dayjs(config[field], TIME_FORMAT) : null}
                  onChange={(value) => onChange({ [field]: value?.format(TIME_FORMAT) })} />
              </div>
            ))}
          </div>
          {response?.error && <Alert type="error" showIcon message={response.error} />}
        </div>
      )}
    </section>
  );
}
