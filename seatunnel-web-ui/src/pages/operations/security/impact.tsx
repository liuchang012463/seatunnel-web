import { App } from 'antd';
import { getData, type Id, type Reference } from '@/services/protocol';

/** 凭据变更不会重配已运行的引擎作业，明确列出需要重启的任务。 */
export function useSecurityImpact() {
  const { modal } = App.useApp();
  return async (path: string, title: string, perform: () => Promise<unknown>) => {
    const [references, tasks] = await Promise.all([
      getData<Reference[]>(path + '/references'),
      getData<{ id: Id; name: string; status: string }[]>('/api/v1/cloud-edge/tasks'),
    ]);
    const ids = new Set(references?.filter((r) => r.jobType === 'CLOUD_EDGE').map((r) => String(r.jobId)));
    const affected = tasks?.filter((t) => ids.has(String(t.id)) && ['STARTING', 'RUNNING', 'STOPPING', 'UNKNOWN'].includes(t.status)) || [];
    return new Promise<void>((resolve, reject) => modal.confirm({ title, okText: '确认', cancelText: '取消',
      content: affected.length ? `受影响的运行中云边任务：${affected.map((t) => t.name).join('、')}。需重启云边协同任务并更新边缘端配置后生效。` : '确认更新此安全配置？',
      onCancel: () => resolve(), onOk: async () => { try { await perform(); resolve(); } catch (error) { reject(error); throw error; } },
    }));
  };
}
