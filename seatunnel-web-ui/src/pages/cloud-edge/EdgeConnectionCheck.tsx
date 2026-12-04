import { edgeBase } from '@/services/cloud-edge';
import { getData, type Id } from '@/services/protocol';
import { Button, Space } from 'antd';
import { useEffect, useRef, useState } from 'react';
import { errorMessage } from '../operations/governance/shared';

interface Observation {
  state: 'RUNNING' | 'NO_METRICS' | 'NO_RUNNING_TASK' | 'NO_ENGINE';
  jobId?: string;
  receivedRows?: number;
  endpoint: string;
}

export default function EdgeConnectionCheck({ id }: { id: Id }) {
  const [busy, setBusy] = useState<'check' | 'watch'>();
  const [status, setStatus] = useState('');
  const [failed, setFailed] = useState(false);
  const cancel = useRef<() => void>();
  useEffect(() => () => cancel.current?.(), [id]);

  const read = () => getData<Observation>(`${edgeBase}/configs/${id}/connection`);
  const check = async () => {
    setBusy('check'); setFailed(false); setStatus('正在检查引擎与采集端凭证');
    try {
      const result = await read();
      if (!result || result.state === 'NO_ENGINE') throw new Error('此配置未绑定可用的接收引擎');
      setStatus(result.state === 'NO_RUNNING_TASK'
        ? `引擎与凭证校验通过。请先启动云边任务，再从边缘设备确认 ${result.endpoint} 可达。`
        : `引擎与凭证校验通过。请从边缘设备确认 ${result.endpoint} 可达。`);
    } catch (reason) { setFailed(true); setStatus(errorMessage(reason)); }
    finally { setBusy(undefined); }
  };
  const start = async () => {
    if (cancel.current) return;
    let stopped = false;
    let next: ReturnType<typeof setTimeout> | undefined;
    let deadline: ReturnType<typeof setTimeout> | undefined;
    let first: Observation | undefined;
    const begin = performance.now();
    const cleanup = () => { stopped = true; clearTimeout(next); clearTimeout(deadline); cancel.current = undefined; };
    const finish = (message: string, error = false) => { cleanup(); setBusy(undefined); setStatus(message); setFailed(error); };
    cancel.current = cleanup;
    setBusy('watch'); setFailed(false);
    setStatus('正在读取任务当前接收量');
    deadline = setTimeout(() => finish('60 秒内未观察到新数据。这不代表连接失败。请确认文件有新内容，或检查端口和 Agent 日志。', true), 60_000);
    const observe = async () => {
      try {
        const result = await read();
        if (stopped) return;
        if (!result) throw new Error('未收到引擎检测结果');
        if (result.state === 'NO_ENGINE') return finish('此配置未绑定接收引擎集群', true);
        if (result.state === 'NO_RUNNING_TASK') return finish('请先启动关联的云边任务，再验证是否收到新数据。', true);
        if (result.receivedRows != null) {
          if (!first || first.jobId !== result.jobId || first.receivedRows == null || result.receivedRows < first.receivedRows) first = result;
          if (first.receivedRows != null && result.receivedRows > first.receivedRows) {
            return finish(`收到 ${result.receivedRows - first.receivedRows} 条新数据（${((performance.now() - begin) / 1000).toFixed(1)} 秒）`);
          }
        }
        setStatus(result.state === 'NO_METRICS' ? '任务已启动，正在等待引擎返回指标。' : `当前累计接收 ${result.receivedRows ?? 0} 行，正在等待新数据。`);
        next = setTimeout(observe, 2000);
      } catch (reason) {
        if (!stopped) finish(errorMessage(reason), true);
      }
    };
    await observe();
  };

  return <Space direction="vertical">
    <Space wrap>
      <Button loading={busy === 'check'} disabled={busy === 'watch'} onClick={check}>检查接入配置</Button>
      {busy === 'watch' ? <Button onClick={() => { cancel.current?.(); setBusy(undefined); setStatus('已取消收数验证'); }}>取消验证</Button>
        : <Button disabled={busy === 'check'} onClick={start}>验证是否收到新数据</Button>}
    </Space>
    {status && <span role={failed ? 'alert' : 'status'}>{status}</span>}
  </Space>;
}
