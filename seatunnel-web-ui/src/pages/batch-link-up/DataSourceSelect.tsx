import { FileOutlined, SendOutlined } from '@ant-design/icons';
import { Select } from 'antd';
import React from 'react';
import {
  DATA_SOURCE_REGISTRY,
  availableTargetDataSourceTypes,
} from '../data-source/dataSourceRegistry';
import DatabaseIcons from '../data-source/icon/DatabaseIcons';
import './index.less';

export interface DataSourceType {
  value: string;
  label: React.ReactNode;
  rawLabel?: string;
  icon?: React.ReactNode;
  disabled?: boolean;
  connectorType?: string;
  pluginName?: string;
  sourceManaged?: boolean;
}

const toOption = (item: (typeof DATA_SOURCE_REGISTRY)[number]): DataSourceType => ({
  value: item.dbType,
  connectorType: item.connectorType,
  pluginName: item.pluginName,
  rawLabel: item.label,
  label: (
    <div style={{ display: 'flex', alignItems: 'center' }}>
      <DatabaseIcons dbType={item.dbType} width="24px" height="24px" />
      <span style={{ marginLeft: 8 }}>{item.label}</span>
    </div>
  ),
});

const taskRegistry = () =>
  DATA_SOURCE_REGISTRY.filter((item) => item.taskSelector);

const WEB_UPLOAD_SOURCE_OPTION: DataSourceType = {
  value: 'WEB_UPLOAD',
  connectorType: 'S3File',
  pluginName: 'S3File',
  rawLabel: '本地文件',
  sourceManaged: true,
  label: (
    <div style={{ display: 'flex', alignItems: 'center' }}>
      <FileOutlined style={{ fontSize: 24, color: '#315EFB' }} />
      <span style={{ marginLeft: 8 }}>本地文件</span>
    </div>
  ),
};

export const generateSourceDataSourceOptions = (): DataSourceType[] =>
  taskRegistry().filter((item) => item.source).map(toOption);

/** 离线引接额外支持通过 Web 上传并托管到 MinIO 的本地文件。 */
export const generateOfflineSourceDataSourceOptions = (): DataSourceType[] => [
  WEB_UPLOAD_SOURCE_OPTION,
  ...generateSourceDataSourceOptions(),
];

/** Sink 与整库同步只展示支持写入的数据源。 */
export const generateDataSourceOptions = (): DataSourceType[] =>
  taskRegistry().filter((item) => item.sink).map(toOption);

/** 任务去向与数据源管理共用同一范围。 */
export const generateTaskTargetDataSourceOptions = (): DataSourceType[] =>
  availableTargetDataSourceTypes().filter((item) => item.taskSelector).map(toOption);

/** 保留历史任务的当前类型回显，但不把它加入可新选的范围。 */
export function withCurrentDataSourceType(options: DataSourceType[], dbType?: string): DataSourceType[] {
  if (!dbType || options.some((option) => option.value === dbType)) return options;
  const registered = DATA_SOURCE_REGISTRY.find((item) => item.dbType === dbType.toUpperCase());
  return registered ? [...options, { ...toOption(registered), value: dbType, disabled: true }] : options;
}

export const generateCDCDataSourceOptions = (): DataSourceType[] => [
  {
    value: 'MYSQL',
    // connectorType 同时是 HOCON 的插件块名，MySQL-CDC 不能写成 Jdbc。
    connectorType: 'MySQL-CDC',
    // 与后端 DataSourceHoconBuilderFactory 注册名保持一致，避免大小写查找失败。
    pluginName: 'MYSQL-CDC',
    rawLabel: 'MySQL-CDC',
    label: (
      <div style={{ display: 'flex', alignItems: 'center' }}>
        <DatabaseIcons dbType="MYSQL" width="24px" height="24px" />
        <span style={{ marginLeft: 8 }}>MySQL-CDC</span>
      </div>
    ),
  },
  {
    value: 'POSTGRE_SQL',
    connectorType: 'Postgres-CDC',
    // 与后端 PostgreSqlCdcSourceBuilder 注册名保持一致。
    pluginName: 'POSTGRESQL-CDC',
    rawLabel: 'PostgreSQL-CDC',
    label: (
      <div style={{ display: 'flex', alignItems: 'center' }}>
        <DatabaseIcons dbType="POSTGRE_SQL" width="24px" height="24px" />
        <span style={{ marginLeft: 8 }}>PostgreSQL-CDC</span>
      </div>
    ),
  },
];

export const generateRealtimeSourceOptions = (): DataSourceType[] => [
  ...generateCDCDataSourceOptions(),
  ...taskRegistry().filter((item) => item.realtime && item.source).map(toOption),
];

interface DataSourceSelectProps {
  value: any;
  onChange: (value: string, option: any) => void;
  placeholder: string;
  prefix: string;
  dataSourceOptions: DataSourceType[];
  width?: string;
}

export const DataSourceSelect: React.FC<DataSourceSelectProps> = ({
  value,
  onChange,
  placeholder,
  prefix,
  dataSourceOptions,
  width = '42%',
}) => (
  <Select
    showSearch
    className="custom-ant-select-selector"
    placeholder={placeholder}
    value={value?.dbType}
    optionFilterProp="rawLabel"
    onChange={onChange}
    suffixIcon={<SendOutlined />}
    style={{ width, borderRadius: 24 }}
    prefix={<span style={{ fontSize: 14, fontWeight: 500 }}>{prefix}</span>}
    filterOption={(input, option) =>
      String(option?.rawLabel || '')
        .toLowerCase()
        .includes(input.toLowerCase())
    }
    options={withCurrentDataSourceType(dataSourceOptions, value?.dbType)}
  />
);

export default DataSourceSelect;
