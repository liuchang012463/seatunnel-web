import {
  isAssetExplorationDbType,
  normalizeExplorationDbType,
} from '../assetExplorationStatus';

describe('asset exploration status', () => {
  it('recognizes the non-relational data source types', () => {
    ['KAFKA', 'ELASTICSEARCH', 'HTTP', 'MINIO', 'S3', 'FTP', 'SFTP', 'sftp']
      .forEach((dbType) => expect(isAssetExplorationDbType(dbType)).toBe(true));
    ['MYSQL', 'JDBC', 'DORIS', ''].forEach((dbType) => {
      expect(isAssetExplorationDbType(dbType)).toBe(false);
    });
    expect(normalizeExplorationDbType('s3-file')).toBe('S3_FILE');
  });
});
