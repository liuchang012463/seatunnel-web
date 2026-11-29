import { Button, Typography } from 'antd';
import type { FileResourceUploadError } from '../service';

export default function UploadFailureDetails({ failure, onDismiss }: {
  failure: FileResourceUploadError;
  onDismiss?: () => void;
}) {
  return (
    <div className="file-resource-upload-failure">
      <Typography.Text type={failure.cancelled ? 'secondary' : 'danger'}>{failure.message}</Typography.Text>
      {onDismiss && <Button type="link" onClick={onDismiss}>关闭提示</Button>}
      {failure.detail && failure.detail !== failure.message && (
        <details>
          <summary>查看失败详情</summary>
          <div>{failure.detail}</div>
        </details>
      )}
    </div>
  );
}
