import { DatabaseOutlined, FileOutlined } from '@ant-design/icons';
import type { CSSProperties } from 'react';

import CacheIcon from './CacheIcon';
import ClickhouseIcon from './ClickhouseIcon';
import DaMengIcon from './DamengIcon';
import DB2Icon from './DB2Icon';
import DorisIcon from './DorisIcon';
import ElasticSearchIcon from './ElasticSearchIcon';
import HiveIcon from './HiveIcon';
import KingBaseIcon from './KingBaseIcon';
import MongoDBIcon from './MongoDBIcon';
import MysqlIcon from './MysqlIcon';
import OpenGaussIcon from './OpenGaussIcon';
import OracleIcon from './OracleIcon';
import PsSqlIcon from './PsSqlIcon';
import SQLite from './SQLite';
import SQLServer from './SQLServer';
import StarRocksIcon from './StarRocksIcon';
import TiDBIcon from './TiDBIcon';
import ConnectorIcon from './ConnectorIcon';
import VastbaseIcon from './VastbaseIcon';
import zeoneDbIcon from './zeonedb.png';

interface DatabaseIconsProps {
  dbType?: string;
  width?: string;
  height?: string;
}

const DatabaseIcons = ({
  dbType,
  width = '20px',
  height = '20px',
}: DatabaseIconsProps) => {
  const normalizedType = String(dbType || '').trim().toLowerCase().replace(/-/g, '_');
  const fallbackStyle: CSSProperties = {
    fontSize: width,
    width,
    height,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
  };

  switch (normalizedType) {
    case 'mysql':
      return <MysqlIcon width={width} height={height} />;
    case 'oracle':
      return <OracleIcon width={width} height={height} />;
    case 'doris':
      return <DorisIcon width={width} height={height} />;
    case 'elasticsearch':
      return <ElasticSearchIcon width={width} height={height} />;
    case 'postgre_sql':
    case 'postgresql':
      return <PsSqlIcon width={width} height={height} />;
    case 'zeonedb':
    case 'zeonedb_d':
      return (
        <img
          src={zeoneDbIcon}
          alt=""
          width={width}
          height={height}
          style={{ display: 'block', objectFit: 'contain' }}
        />
      );
    case 'opengauss':
      return <OpenGaussIcon width={width} height={height} />;
    case 'sqlite':
      return <SQLite width={width} height={height} />;
    case 'sqlserver':
      return <SQLServer width={width} height={height} />;
    case 'cache':
      return <CacheIcon width={width} height={height} />;
    case 'hive3':
      return <HiveIcon width={width} height={height} />;
    case 'dameng':
      return <DaMengIcon width={width} height={height} />;
    case 'kingbase':
      return <KingBaseIcon width={width} height={height} />;
    case 'vastbase':
      return <VastbaseIcon width={width} height={height} />;
    case 'mongodb':
      return <MongoDBIcon width={width} height={height} />;
    case 'db2':
      return <DB2Icon width={width} height={height} />;
    case 'starrocks':
      return <StarRocksIcon width={width} height={height} />;
    case 'clickhouse':
      return <ClickhouseIcon width={width} height={height} />;
    case 'tidb':
      return <TiDBIcon width={width} height={height} />;
    case 'file_resource':
    case 'web_upload':
      return <FileOutlined style={{ ...fallbackStyle, color: 'var(--st-color-accent, #4dd2ff)' }} />;
    case 'kafka':
    case 'kafka_source':
    case 'ftp':
    case 'ftpfile':
    case 'sftp':
    case 'sftpfile':
    case 's3':
    case 's3file':
    case 'minio':
    case 'http':
    case 'h2':
      return <ConnectorIcon dbType={normalizedType} width={width} height={height} />;
    default:
      return <DatabaseOutlined style={fallbackStyle} />;
  }
};

export default DatabaseIcons;
