import HttpUtils from '@/utils/HttpUtils';
import { FileResourceUploadError, uploadFileResources } from './service';

jest.mock('@/utils/HttpUtils', () => ({ post: jest.fn() }));

it('raises a readable upload failure without losing the diagnostic or showing it twice', async () => {
  const detail = 'MinIO 未返回 ETag，请检查跨域响应头配置';
  jest.mocked(HttpUtils.post).mockRejectedValueOnce(new Error(detail));
  const file = new File(['data'], 'example.csv', { type: 'text/csv' });

  const outcome = await uploadFileResources('/', [{ file }]).catch((error: unknown) => error);
  expect(outcome).toBeInstanceOf(FileResourceUploadError);
  expect(outcome).toMatchObject({
    message: expect.stringContaining('文件服务上传失败'),
    detail,
  });
  expect((outcome as Error).message).not.toContain('ETag');
  expect(HttpUtils.post).toHaveBeenCalledWith('/api/v1/file-resources/multipart-uploads', expect.any(Object), { skipErrorHandler: true });
});

it('hides signed URL parameters from upload diagnostics while keeping the failure reason', () => {
  const failure = new FileResourceUploadError(
    'MinIO 返回 403: https://storage.example.test/uploads/file?X-Amz-Signature=fixture-signature',
  );
  expect(failure.detail).toBe('MinIO 返回 403: https://storage.example.test/uploads/file');
});
