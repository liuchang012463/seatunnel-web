import { PlusOutlined } from '@ant-design/icons';
import { history } from '@umijs/max';
import { App, Button } from 'antd';
import SyncTaskList from '../batch-link-up/components/SyncTaskList';
import { fileTransferTaskApi } from '../file-ingest/api';
import { FILE_RESOURCE_SOURCE, fileTaskDraftKey } from '../file-ingest/types';

const FileTransferPage: React.FC = () => {
  const { message } = App.useApp();

  const createTask = async () => {
    try {
      const response = await fileTransferTaskApi.getUniqueId();
      const id = response?.data as any;
      if (response?.code !== 0 || !id) {
        throw new Error(response?.message || '申请任务定义 ID 失败');
      }

      sessionStorage.setItem(
        fileTaskDraftKey('FILE_TRANSFER', String(id)),
        JSON.stringify({
          id,
          taskType: 'FILE_TRANSFER',
          mode: 'FILE_SYNC',
          sourceType: FILE_RESOURCE_SOURCE,
          targetType: { dbType: 'MINIO', connectorType: 'S3File', pluginName: 'S3File' },
        }),
      );
      history.push(`/sync/file-transfer/${id}/detail?scene=create`);
    } catch (error: any) {
      message.error(error?.message || '新建文件同步任务失败');
    }
  };

  const editTask = (id: string) => {
    if (!id) {
      message.warning('任务定义 ID 不能为空');
      return;
    }

    history.push(`/sync/file-transfer/${encodeURIComponent(id)}/config/file-sync?scene=edit`);
  };

  return (
    <div className="task-list-page-shell">
      <SyncTaskList
        taskType="FILE_TRANSFER"
        mode="FILE_SYNC"
        createAction={(
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => void createTask()}
            className="task-search-create"
          >
            创建任务
          </Button>
        )}
        goDetail={(id) => editTask(String(id))}
        emptyDescription="暂无文件同步任务"
      />
    </div>
  );
};

export default FileTransferPage;
