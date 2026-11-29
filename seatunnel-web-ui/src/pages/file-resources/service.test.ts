import HttpUtils from '@/utils/HttpUtils';
import { FileResourceUploadError, uploadFileResources } from './service';

jest.mock('@/utils/HttpUtils', () => ({ post: jest.fn(), postForm: jest.fn(), delete: jest.fn() }));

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


it.each(['分片上传文件大小必须在 1 字节到 5 TiB 之间', '目录路径已被文件占用', '上传分片不完整'])(
  'preserves readable business validation: %s',
  async (message) => {
    jest.mocked(HttpUtils.post).mockResolvedValueOnce({ code: 400, msg: message, data: null });
    const file = new File(['data'], 'example.csv');
    await expect(uploadFileResources('/', [{ file }])).rejects.toMatchObject({ message, detail: message, cancelled: false });
  },
);

it.each(['文件上传已取消', '用户取消了上传'])('preserves cancellation without a failure summary: %s', (message) => {
  expect(new FileResourceUploadError(message)).toMatchObject({ message, detail: message, cancelled: true });
});

it('preserves both summary and sanitized diagnostic when wrapped again', () => {
  const original = new FileResourceUploadError('MinIO 返回 503 X-Amz-Credential=mocked&X-Amz-Security-Token=mocked');
  expect(new FileResourceUploadError(original)).toMatchObject({
    message: original.message,
    detail: 'MinIO 返回 503 X-Amz-Credential=[已隐藏]&X-Amz-Security-Token=[已隐藏]',
    cancelled: false,
  });
});

it.each([
  [undefined, '网络连接中断，未收到文件服务响应'],
  [{ status: 502 }, '文件服务请求失败（HTTP 502）'],
  [{}, '文件服务响应无效'],
  ['proxy error', '文件服务响应无效'],
])('preserves transport failure diagnostics for skipped global handling: %j', async (response, detail) => {
  jest.mocked(HttpUtils.post).mockResolvedValueOnce(response as never);
  const file = new File(['data'], 'example.csv');
  await expect(uploadFileResources('/', [{ file }])).rejects.toMatchObject({
    message: '文件服务上传失败，请稍后重试。',
    detail,
  });
});

it('guards the empty-file API and still cleans up an interrupted multipart session', async () => {
  jest.mocked(HttpUtils.postForm).mockResolvedValueOnce(undefined as never);
  await expect(uploadFileResources('/', [{ file: new File([], 'empty.csv') }]))
    .rejects.toMatchObject({ detail: '网络连接中断，未收到文件服务响应' });

  jest.mocked(HttpUtils.post)
    .mockResolvedValueOnce({ code: 0, msg: '', data: { uploadRecordId: 'fixture', partSizeBytes: 1024, totalParts: 1 } })
    .mockResolvedValueOnce({ status: 503 } as never);
  jest.mocked(HttpUtils.delete).mockRejectedValueOnce(new Error('cleanup failed'));
  await expect(uploadFileResources('/', [{ file: new File(['data'], 'example.csv') }]))
    .rejects.toMatchObject({ detail: '文件服务请求失败（HTTP 503）' });
  expect(HttpUtils.delete).toHaveBeenCalledWith('/api/v1/file-resources/multipart-uploads/fixture', undefined, { skipErrorHandler: true });
});
