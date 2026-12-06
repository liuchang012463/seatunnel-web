import { QuestionCircleOutlined } from '@ant-design/icons';
import { Button, Input, Space, Tooltip } from 'antd';

const examples = [
  { label: 'a 开头的 TXT', value: '^a.*\\.txt$' },
  { label: 'CSV 或 XLSX', value: '.*\\.(csv|xlsx)$' },
  { label: '含 8 位数字日期', value: '.*\\d{8}.*' },
  { label: '排除临时文件', value: '^(?!.*\\.(tmp|part)$).*$' },
];

export default function FileRegexPatternInput({
  value, invalid, onChange,
}: {
  value?: string;
  invalid: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1">
        <label htmlFor="file-sync-pattern">文件名正则</label>
        <Tooltip trigger={['hover', 'focus']} title={(
          <div>
            <div>使用 Java 正则匹配整串文件名。留空或填写 .* 匹配全部文件。</div>
            <div>表达式以同步目录的完整路径开头时，改为匹配文件完整路径。</div>
            <div>^ 表示开头，$ 表示结尾，.* 表示任意字符，\. 表示点号，| 表示或。</div>
          </div>
        )}>
          <Button type="text" size="small" aria-label="文件名正则使用说明" icon={<QuestionCircleOutlined />} />
        </Tooltip>
      </div>
      <Input
        id="file-sync-pattern"
        status={invalid ? 'error' : undefined}
        aria-invalid={invalid}
        value={value ?? ''}
        maxLength={2048}
        placeholder="^a.*\.txt$"
        onChange={(event) => onChange(event.target.value)}
      />
      <Space size={[4, 4]} wrap aria-label="常用正则示例">
        {examples.map(({ label, value: pattern }) => (
          <Button key={pattern} size="small" title={pattern} onClick={() => onChange(pattern)}>{label}</Button>
        ))}
      </Space>
    </div>
  );
}
