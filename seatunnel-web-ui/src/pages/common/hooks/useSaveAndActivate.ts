import { message } from 'antd';
import { useRef, useState } from 'react';

type TaskId = string | number;
type Stage = 'save' | 'online' | 'run';
type ApiResponse = { code?: number; data?: unknown; msg?: string; message?: string };
type NextStage = { stage: 'online' | 'run'; id: TaskId };

const stageLabels: Record<Stage, string> = { save: '保存配置', online: '上线', run: '启动' };

function verifyResponse(response: ApiResponse, stage: 'online' | 'run') {
  if (response?.code !== 0 || response.data === false) {
    throw new Error(response?.message || response?.msg || `任务${stageLabels[stage]}失败，请重试`);
  }
}

/** Keep the last successful stage so a retry never submits the save or release again. */
export default function useSaveAndActivate({
  save,
  online,
  run,
  onSuccess,
  isDirty,
}: {
  save: (combined?: boolean) => Promise<TaskId | void>;
  online: (id: TaskId) => Promise<ApiResponse>;
  run?: (id: TaskId) => Promise<ApiResponse>;
  onSuccess?: () => void;
  isDirty?: boolean;
}) {
  const busy = useRef(false);
  const pending = useRef<NextStage>();
  const [stage, setStage] = useState<Stage>();
  const [failure, setFailure] = useState<{ stage: Stage; reason: string }>();

  const submit = async (activate: boolean) => {
    if (busy.current || pending.current?.stage === 'run' && !activate) return;
    busy.current = true;
    setFailure(undefined);
    let activeStage: Stage = 'save';
    try {
      if (!activate || isDirty && pending.current?.stage === 'online') pending.current = undefined;
      if (!pending.current) {
        setStage('save');
        const id = await save(activate);
        if (id === undefined || id === null || id === '') {
          if (activate) throw new Error('请检查配置并重新保存');
          return;
        }
        if (!activate) return;
        pending.current = { stage: 'online', id };
      }
      const { id } = pending.current;
      if (pending.current.stage === 'online') {
        activeStage = 'online';
        setStage(activeStage);
        verifyResponse(await online(id), activeStage);
        if (run) pending.current = { stage: 'run', id };
      }
      if (run && pending.current.stage === 'run') {
        activeStage = 'run';
        setStage(activeStage);
        verifyResponse(await run(id), activeStage);
      }
      pending.current = undefined;
      message.success(run ? '配置已保存，任务已上线并提交运行' : '配置已保存，任务已上线');
      onSuccess?.();
    } catch (error) {
      const reason = error instanceof Error ? error.message : '操作未完成，请重试';
      setFailure({ stage: activeStage, reason });
    } finally {
      busy.current = false;
      setStage(undefined);
    }
  };

  return {
    submit,
    busy: stage !== undefined,
    saving: stage === 'save',
    canSave: pending.current?.stage !== 'run',
    failureText: failure && `${stageLabels[failure.stage]}未完成：${failure.reason}`,
    activateLabel: failure?.stage === 'run' ? '重试启动'
      : failure?.stage === 'online' && !isDirty ? '重试上线'
      : run ? '保存并立即运行' : '保存并上线',
  };
}
