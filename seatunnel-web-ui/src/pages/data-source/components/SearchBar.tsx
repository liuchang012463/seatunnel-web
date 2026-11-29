import { SearchOutlined } from '@ant-design/icons';
import { Input, Select } from 'antd';
import React from 'react';
import { DATA_SOURCE_STATUS_OPTIONS } from '../constants';
import type { BusinessSystemOption, DataSourceEntityId, DataSourceUnitOption } from '../types';

interface SearchBarProps {
  value: string;
  onChange: (value: string) => void;
  unitOptions: DataSourceUnitOption[];
  selectedUnit?: DataSourceEntityId;
  onUnitChange: (value?: string) => void;
  businessSystemOptions: BusinessSystemOption[];
  selectedBusinessSystem?: DataSourceEntityId;
  selectedBusinessSystemLabel: string;
  onBusinessSystemChange: (value?: string) => void;
  selectedStatus?: string;
  onStatusChange: (value?: string) => void;
}

const SearchBar: React.FC<SearchBarProps> = ({
  value,
  onChange,
  unitOptions,
  selectedUnit,
  onUnitChange,
  businessSystemOptions,
  selectedBusinessSystem,
  selectedBusinessSystemLabel,
  onBusinessSystemChange,
  selectedStatus,
  onStatusChange,
}) => {
  const systemOptions = businessSystemOptions.map((system) => ({
    label: system.systemName,
    value: String(system.id),
  }));
  if (selectedBusinessSystem !== undefined && !systemOptions.some(({ value }) => value === String(selectedBusinessSystem))) {
    systemOptions.unshift({ label: selectedBusinessSystemLabel, value: String(selectedBusinessSystem) });
  }

  return (
    <div className="datasource-search-bar">
      <div className="datasource-search-filter-row">
        <Input
          id="data-source-search-name"
          name="dataSourceName"
          allowClear
          prefix={<SearchOutlined className="datasource-search-control-icon" />}
          placeholder="根据数据源名称搜索"
          aria-label="根据数据源名称搜索"
          value={value}
          className="datasource-search-control"
          onChange={(e) => onChange(e.target.value)}
        />

        <Select
          id="data-source-filter-unit"
          allowClear
          showSearch
          value={selectedUnit === undefined ? undefined : String(selectedUnit)}
          options={unitOptions.map((unit) => ({
            label: unit.unitName,
            value: String(unit.id),
          }))}
          placeholder="按数据源单位筛选"
          aria-label="按数据源单位筛选"
          className="datasource-filter-select"
          optionFilterProp="label"
          onChange={onUnitChange}
        />

        <Select
          id="data-source-filter-business-system"
          allowClear
          showSearch
          value={selectedBusinessSystem === undefined ? undefined : String(selectedBusinessSystem)}
          options={systemOptions}
          placeholder={selectedUnit === undefined ? "请先选择单位" : "按业务系统筛选"}
          aria-label="按业务系统筛选"
          className="datasource-filter-select"
          optionFilterProp="label"
          disabled={selectedUnit === undefined && selectedBusinessSystem === undefined}
          onChange={onBusinessSystemChange}
        />

        <Select
          id="data-source-filter-status"
          allowClear
          value={selectedStatus}
          options={DATA_SOURCE_STATUS_OPTIONS}
          placeholder="按状态筛选"
          aria-label="按状态筛选"
          className="datasource-filter-select"
          onChange={onStatusChange}
        />
      </div>
    </div>
  );
};

export default SearchBar;
