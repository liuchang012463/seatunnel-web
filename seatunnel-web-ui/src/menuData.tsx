import {
  AlertOutlined,
  ApiOutlined,
  ApartmentOutlined,
  BarChartOutlined,
  CloudServerOutlined,
  ClusterOutlined,
  CompassOutlined,
  CodeOutlined,
  DashboardOutlined,
  DatabaseOutlined,
  FieldTimeOutlined,
  FileAddOutlined,
  FolderOpenOutlined,
  LinkOutlined,
  ProjectOutlined,
  ReadOutlined,
  SafetyCertificateOutlined,
  SearchOutlined,
  SettingOutlined,
  SwapOutlined,
  TableOutlined,
  ToolOutlined,
} from '@ant-design/icons';
import type { MenuDataItem } from '@ant-design/pro-components';
import React from 'react';
import { ONLINE_INGESTION_LABEL, ONLINE_INGESTION_PATH, onlineIngestionTabs } from '../config/onlineIngestion';
import { SHOW_PLANNED_FEATURES } from './config/featureFlags';

// ProLayout 用 key 匹配菜单项，可让旧列表和它们的详情/配置路由点亮同一个菜单。
const onlineIngestionMenuKey = `/sync/:onlineTask(${onlineIngestionTabs.map(({ path }) => path.slice('/sync/'.length)).join('|')})`;
const SYSTEM_MENU_PATH = '/menu/system';
const UNIFIED_USERS_PATH = '/operations/unified-users';

export const menuData: MenuDataItem[] = [
  {
    path: '/menu/situation',
    name: '引接态势',
    icon: <CompassOutlined />,
    children: [
      { path: '/bi', name: '态势大屏', icon: <DashboardOutlined /> },
      { path: '/metrics', name: '运行效率分析', icon: <BarChartOutlined /> },
    ],
  },
  {
    path: '/data-source',
    name: '数据源管理',
    icon: <DatabaseOutlined />,
    disabledTooltip: true,
    collapsedHoverPanel: true,
  },
  {
    path: '/menu/exploration',
    name: '数据探查',
    icon: <SearchOutlined />,
    children: [
      { path: '/data-exploration/overview', name: '探查任务', icon: <BarChartOutlined /> },
      { path: '/data-exploration/results', name: '探查结果', icon: <TableOutlined /> },
    ],
  },
  {
    path: '/menu/ingestion',
    name: '数据引接',
    icon: <SwapOutlined />,
    children: [
      {
        path: ONLINE_INGESTION_PATH,
        key: onlineIngestionMenuKey,
        name: ONLINE_INGESTION_LABEL,
        icon: <LinkOutlined />,
      },
      { path: '/sync/file-ingest', name: '离线文件导入', icon: <FileAddOutlined /> },
      {
        path: '/lake/file-resources',
        // 两个历史业务路径共用侧栏高亮，菜单仍指向规范路径。
        key: '/:fileResourceScope(lake|sync)/file-resources',
        name: '平台文件库',
        icon: <FolderOpenOutlined />,
      },
      { path: '/sync/cloud-edge', name: '云边协同接入', icon: <CloudServerOutlined /> },
      { path: '/sync/topology', name: '数据拓扑', icon: <ApartmentOutlined /> },
    ],
  },
  {
    path: '/menu/operations',
    name: '运行运维',
    icon: <ToolOutlined />,
    children: [
      { path: '/client', name: '引接引擎管理', icon: <ApiOutlined /> },
      { path: '/operations/metadata-engine', name: '探查引擎管理', icon: <SearchOutlined /> },
      { path: '/lake/warehouse', name: '数据湖集群管理', icon: <ClusterOutlined /> },
      { path: '/operations/file-lake', name: '文件数据湖', icon: <FolderOpenOutlined /> },
      { path: '/alarm', name: '告警管理', icon: <AlertOutlined /> },
      { path: '/operations/protocol', name: '协议管理', icon: <SwapOutlined /> },
      { path: '/operations/security', name: '安全加密', icon: <SafetyCertificateOutlined /> },
    ],
  },
  {
    path: '/menu/lake',
    name: '入湖管理',
    icon: <CloudServerOutlined />,
    children: [
      { path: '/lake/resources', name: '物理入湖管理', icon: <DatabaseOutlined /> },
      { path: '/lake/logical-access', name: '逻辑入湖管理', icon: <LinkOutlined /> },
      { path: '/lake/catalog', name: '数据湖目录', icon: <FolderOpenOutlined /> },
      { path: '/lake/lifecycle', name: '数据生命周期管理', icon: <FieldTimeOutlined /> },
    ],
  },
  {
    path: SYSTEM_MENU_PATH,
    name: '系统管理',
    icon: <SettingOutlined />,
    children: [
      { path: UNIFIED_USERS_PATH, name: '统一用户', icon: <SafetyCertificateOutlined /> },
      { path: '/knowledge-management', name: '参数与变量字典', icon: <ReadOutlined /> },
      { path: '/open-api', name: '开放接口', icon: <CodeOutlined /> },
      ...(SHOW_PLANNED_FEATURES
        ? [{ path: '/system/roadmap', name: '扩展能力规划', icon: <ProjectOutlined /> }]
        : []),
    ],
  },
];

export const getMenuDataForAccess = (access?: string) => access === 'admin'
  ? menuData
  : menuData.map((entry) => entry.path === SYSTEM_MENU_PATH
    ? { ...entry, children: entry.children?.filter((child) => child.path !== UNIFIED_USERS_PATH) }
    : entry);
