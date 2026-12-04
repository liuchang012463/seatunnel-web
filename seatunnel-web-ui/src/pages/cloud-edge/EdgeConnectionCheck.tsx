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
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const cancel = useRef<() => void>();
  useEffect(() => () => cancel.current?.(), [id]);

  const start = async () => {
    if (cancel.current) return;
    let stopped = false;
    let next: ReturnType<typeof setTimeout> | undefined;
    let deadline: ReturnType<typeof setTimeout> | undefined;
    let first: Observation | undefined;
    const begin = performance.now();
    const cleanup = () => { stopped = true; clearTimeout(next); clearTimeout(deadline); cancel.current = undefined; };
    const finish = (message: string) => { cleanup(); setBusy(false); setStatus(message); };
    cancel.current = cleanup;
    setBusy(true);
    setStatus('正在检查引擎与采集端凭证');
    deadline = setTimeout(() => finish('60 秒内未收到新的业务帧，请检查 Edge Agent 和端口映射'), 60_000);
    const observe = async () => {
      try {
        const result = await getData<Observation>(`${edgeBase}/configs/${id}/connection`);
        if (stopped) return;
        if (!result) throw new Error('未收到引擎检测结果');
        if (result.state === 'NO_ENGINE') return finish('此配置未绑定接收引擎集群');
        if (result.state === 'NO_RUNNING_TASK') return finish(`引擎与凭证校验通过。等待写入任务启动监听 ${result.endpoint}`);
        if (result.receivedRows != null) {
          if (!first || first.jobId !== result.jobId || first.receivedRows == null || result.receivedRows < first.receivedRows) first = result;
          if (first.receivedRows != null && result.receivedRows > first.receivedRows) {
            return finish(`连接成功，检测到新接收帧（${((performance.now() - begin) / 1000).toFixed(1)} 秒）`);
          }
        }
        setStatus(`等待 ${result.endpoint} 收到新业务帧`);
        next = setTimeout(observe, 2000);
      } catch (reason) {
        if (!stopped) finish(errorMessage(reason));
      }
    };
    await observe();
  };

  return <Space direction="vertical">
    {busy ? <Button onClick={() => { cancel.current?.(); setBusy(false); setStatus('检测已取消'); }}>取消测试</Button>
      : <Button onClick={start}>测试连接</Button>}
    {status && <span role="status">{status}</span>}
  </Space>;
}
