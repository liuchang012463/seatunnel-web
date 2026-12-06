import { Dropdown } from 'antd';
import React from 'react';
import StatusChip from '@/components/StatusChip';
import { dataSourceTypeLabel } from '../dataSourceRegistry';
import DatabaseIcons from '../icon/DatabaseIcons';
import type { DataSourceLifecycleStatus, DataSourceRecord } from '../types';
import CatalogText from './CatalogText';
import DataSourceLifecycleStatusTag from './DataSourceLifecycleStatus';
import DataSourceStatus from './DataSourceStatus';
import { explorationActionLabel, profileStatusConfig } from './profileStatus';
import { isAssetExplorationDbType } from '@/utils/assetExplorationStatus';
import { explorationMetadataStatus } from '@/utils/explorationStatus';

interface DataSourceCardProps {
  record: DataSourceRecord;
  onEdit: (record: DataSourceRecord) => void;
  onDelete: (record: DataSourceRecord) => void;
  onTestConnection: (record: DataSourceRecord) => void;
  onViewExploration: (record: DataSourceRecord) => void;
  onStatusChange: (record: DataSourceRecord, status: DataSourceLifecycleStatus) => void;
}

const DataSourceCard: React.FC<DataSourceCardProps> = ({
  record,
  onEdit,
  onDelete,
  onTestConnection,
  onViewExploration,
  onStatusChange,
}) => {
  const currentStatus = record.status || 'ENABLED';
  const isRevoked = currentStatus === 'REVOKED';
  const isDeleting = record.metadataSyncStatus === 'DELETING';
  const isActionDisabled = isRevoked || isDeleting;
  const nextStatus = currentStatus === 'DISABLED' ? 'ENABLED' : 'DISABLED';
  const statusActionLabel = currentStatus === 'DISABLED' ? '启用' : '停用';
  const assetStatus = isAssetExplorationDbType(record.dbType) || isDeleting || record.metadataSyncStatus === 'DELETE_PAUSED'
    ? explorationMetadataStatus(record) : undefined;
  const profileStatus = profileStatusConfig(record.profileStatus);

  return (
    <div className="datasource-card">
      <div className="datasource-card-logo" aria-hidden>
        <DatabaseIcons dbType={record.dbType} width="28" height="28" />
      </div>

      <div className="datasource-card-body">
        <div className="datasource-card-header">
          <CatalogText text={record.name || '-'} className="datasource-card-title" multiline />
          <button
            type="button"
            className="datasource-card-detail-link"
            disabled={isActionDisabled}
            onClick={() => onEdit(record)}
          >
            编辑
          </button>
        </div>

        <CatalogText text={record.jdbcUrl || '-'} className="datasource-card-jdbc-url" />

        <div className="datasource-card-owner">
          <CatalogText text={dataSourceTypeLabel(record.dbType)} />
          <CatalogText text={record.unitName || record.dataSourceUnit || '未绑定单位'} />
          <CatalogText text={record.businessSystemName || record.systemName || '未绑定业务系统'} />
        </div>

        <div className="datasource-card-status">
          <DataSourceStatus status={record.connStatus} />
          <DataSourceLifecycleStatusTag status={record.status} />
          <StatusChip
            tone={assetStatus
              ? (assetStatus.color === 'default' ? 'neutral' : assetStatus.color)
              : profileStatus.tone}
            label={assetStatus ? assetStatus.label : profileStatus.text}
            detail={assetStatus ? assetStatus.detail || '元数据同步状态' : profileStatus.detail}
          />
        </div>

        <div className="datasource-card-actions">
          <button
            type="button"
            className="datasource-card-action datasource-card-action--test"
            disabled={isActionDisabled}
            onClick={() => onTestConnection(record)}
          >
            测试连接
          </button>
          <button
            type="button"
            className="datasource-card-action datasource-card-action--primary"
            disabled={isActionDisabled}
            onClick={() => onViewExploration(record)}
          >
            {explorationActionLabel(record)}
          </button>

          <Dropdown
            trigger={['click']}
            menu={{
              items: [
                {
                  key: 'lifecycle',
                  label: statusActionLabel,
                  disabled: isActionDisabled,
                  onClick: () => onStatusChange(record, nextStatus),
                },
                {
                  key: 'revoke',
                  label: '注销',
                  disabled: isActionDisabled,
                  onClick: () => onStatusChange(record, 'REVOKED'),
                },
                { type: 'divider' },
                {
                  key: 'delete',
                  label: '删除',
                  danger: true,
                  disabled: isDeleting,
                  onClick: () => onDelete(record),
                },
              ],
            }}
          >
            <button
              type="button"
              className="datasource-card-action datasource-card-action--neutral"
              aria-haspopup="menu"
              aria-label={`更多数据源操作 ${record.name || ''}`}
              disabled={isDeleting}
            >
              更多
            </button>
          </Dropdown>
        </div>
      </div>
    </div>
  );
};

export default DataSourceCard;
