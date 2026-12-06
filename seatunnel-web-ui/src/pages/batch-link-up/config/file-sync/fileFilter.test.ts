import { getFileFilterCheck, getFileFilterMode, normalizeLegacyFileFilter } from './fileFilter';

describe('FILE_SYNC filter compatibility', () => {
  it('migrates a historically multi-value suffix to structured extension tags without mutating the task', () => {
    const old = { fileFilterPattern: '.*', filenameExtension: '.csv, xlsx', path: '/incoming', dataSourceId: '7' };
    const current = normalizeLegacyFileFilter(old);
    expect(old.filenameExtension).toBe('.csv, xlsx');
    expect(getFileFilterMode(current)).toBe('RULES');
    expect(current).toMatchObject({
      fileFilterMode: 'RULES', fileFilterRules: { extensions: ['.csv', 'xlsx'] }, filenameExtension: undefined,
    });
    expect(getFileFilterCheck(old)).toMatchObject({
      datasourceId: '7', path: '/incoming',
      config: { fileFilterMode: 'RULES', fileFilterRules: { extensions: ['.csv', 'xlsx'] } },
    });
  });

  it('preserves the unchanged native suffix and explicit legacy Java pattern', () => {
    const old = { fileFilterPattern: '^a.*', filenameExtension: '.txt' };
    expect(normalizeLegacyFileFilter(old)).toBe(old);
    expect(getFileFilterMode(old)).toBe('REGEX');
    expect(getFileFilterCheck(old, ['a.txt']).config).toMatchObject(old);
    expect(getFileFilterCheck(old, ['a.txt']).samples).toEqual(['a.txt']);
  });

  it('preserves a custom Java expression and migrates its multi-suffix constraint separately', () => {
    const old = { fileFilterPattern: '^a.*', filenameExtension: 'csv,xlsx' };
    const normalized = normalizeLegacyFileFilter(old);
    expect(getFileFilterMode(normalized)).toBe('REGEX');
    expect(normalized).toMatchObject({
      fileFilterMode: 'REGEX', fileFilterPattern: '^a.*',
      fileFilterRules: { extensions: ['csv', 'xlsx'] }, filenameExtension: undefined,
    });
  });

  it('does not use the storage datasource of a managed upload to browse a remote directory', () => {
    expect(getFileFilterMode({ fileFilterPattern: '.*' })).toBe('ALL');
    expect(getFileFilterMode({ recursiveFileScan: false })).toBe('RULES');
    expect(getFileFilterCheck({ dataSourceId: '7', path: '/incoming', sourceMode: 'WEB_UPLOAD' }))
      .toMatchObject({ datasourceId: undefined, path: undefined });
  });
});
