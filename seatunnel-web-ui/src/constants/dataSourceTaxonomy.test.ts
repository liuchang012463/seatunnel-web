import {
  aggregateByDataSourceCategory,
  buildCategoryFilterOptions,
  buildGroupedDataSourceOptions,
  DATA_SOURCE_CATEGORIES,
  DATA_SOURCE_REGISTRY,
  dataSourceCategoryLabel,
  dataSourceTypeLabel,
  getDataSourceCategory,
  groupDataSourcesByCategory,
  normalizeDataSourceType,
} from './dataSourceTaxonomy';

describe('dataSourceTaxonomy', () => {
  it('keeps the six active categories in management order and hides planned connectors', () => {
    expect(DATA_SOURCE_CATEGORIES.map(({ key, label }) => [key, label])).toEqual([
      ['RELATIONAL', '关系型数据库'], ['OLAP', 'OLAP 数据库'], ['MESSAGE_QUEUE', '消息队列'],
      ['FILE_TRANSFER', '文件与对象存储'], ['API', 'API 服务'], ['OTHER', '其他'],
    ]);
    expect(DATA_SOURCE_CATEGORIES.every(({ icon, color }) => icon && color.startsWith('#'))).toBe(true);
    expect(dataSourceCategoryLabel('GRAPH')).toBe('其他');
  });

  it.each([
    [' mysql ', 'MYSQL', 'MySQL', 'RELATIONAL'],
    ['POSTGRESQL', 'POSTGRE_SQL', 'PostgreSQL', 'RELATIONAL'],
    ['ZeoneDB-D', 'ZEONEDB', 'ZeoneDB-D', 'RELATIONAL'],
    ['Oracle', 'ORACLE', 'Oracle', 'RELATIONAL'],
    ['ES', 'ELASTICSEARCH', 'Elasticsearch', 'OLAP'],
    ['kafka', 'KAFKA', 'Kafka', 'MESSAGE_QUEUE'],
    ['MINIO', 'MINIO', 'MinIO', 'FILE_TRANSFER'],
    ['HTTPS', 'HTTP', 'HTTP / API', 'API'],
    ['EdgeSocket', 'EDGESOCKET', 'EdgeSocket', 'OTHER'],
    ['unregistered', 'UNREGISTERED', '未知类型', 'OTHER'],
  ])('normalizes %s without leaking internal codes', (input, normalized, label, category) => {
    expect(normalizeDataSourceType(input)).toBe(normalized);
    expect(dataSourceTypeLabel(input)).toBe(label);
    expect(getDataSourceCategory(input).key).toBe(category);
  });

  it('filters by supported use without changing a type’s category or the value sent to APIs', () => {
    const physical = DATA_SOURCE_REGISTRY.filter(({ physicalLakeSource }) => physicalLakeSource).map(({ dbType }) => dbType);
    const [all, relational, olap] = buildCategoryFilterOptions(physical);
    expect(all.key).toBe('ALL');
    expect(all.dbTypes).toEqual([...relational.dbTypes, ...olap.dbTypes]);
    expect(relational.dbTypes).toContain('ZEONEDB');
    expect(olap.dbTypes).toEqual(['DORIS']);
    expect(getDataSourceCategory('ELASTICSEARCH').key).toBe('OLAP');
    expect(buildCategoryFilterOptions([], false)).toEqual([]);
    expect(buildGroupedDataSourceOptions(['POSTGRESQL', 'POSTGRE_SQL', 'WEB_UPLOAD', 'FILE_RESOURCE'])).toEqual([
      { label: '关系型数据库', options: [{ value: 'POSTGRE_SQL', label: 'PostgreSQL' }] },
      { label: '文件与对象存储', options: [{ value: 'WEB_UPLOAD', label: '本地文件' }, { value: 'FILE_RESOURCE', label: '文件资源库' }] },
    ]);
    expect(DATA_SOURCE_REGISTRY.filter(({ cloudEdgeTarget }) => cloudEdgeTarget)).toHaveLength(11);
  });

  it('merges counts and places unknown or missing entries in 其他', () => {
    const sources = [
      { dbType: 'MYSQL', count: 4 }, { dbType: 'ZEONEDB', count: 2 }, { dbType: 'DORIS', count: 3 },
      { dbType: 'ELASTICSEARCH', count: 5 }, { dbType: 'FUTURE_CONNECTOR', count: 1 }, { dbType: null, count: 2 },
    ];
    expect(aggregateByDataSourceCategory(sources).map(({ key, count }) => [key, count])).toEqual([
      ['RELATIONAL', 6], ['OLAP', 8], ['OTHER', 3],
    ]);
    expect(groupDataSourcesByCategory(sources).map(({ records }) => records.length)).toEqual([2, 2, 2]);
  });
});
