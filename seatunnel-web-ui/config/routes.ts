import { SHOW_PLANNED_FEATURES } from '../src/config/featureFlags';
import { HIDDEN_LAYOUT_ROUTE_PREFIX } from './routePrefix';
import { findOnlineIngestionTab, ONLINE_INGESTION_PATH } from './onlineIngestion';

const hiddenLayoutRoutePrefix = HIDDEN_LAYOUT_ROUTE_PREFIX;
const withHiddenLayoutPrefix = (path: string) =>
  path === '/'
    ? hiddenLayoutRoutePrefix
    : `${hiddenLayoutRoutePrefix}${path.startsWith('/') ? path : `/${path}`}`;

/** Prefix redirect targets (may include ?query / #hash) for the /iframe mirror. */
const withHiddenLayoutRedirect = (redirect: string) => {
  const match = redirect.match(/^([^?#]*)(.*)$/);
  const path = match?.[1] ?? redirect;
  const rest = match?.[2] ?? '';
  return `${withHiddenLayoutPrefix(path)}${rest}`;
};

/**
 * 现有业务路径与侧栏分组独立维护，改菜单不改变页面链接。
 */
const businessRoutes = [
  ['/data-source', './data-source'],
  ['/data-source/source-connection', './data-source'],
  ['/data-source/target-connection', './data-source'],
  ['/data-source/master-data', './master-data'],
  ['/data-exploration/overview', './data-exploration/tasks'],
  ['/data-exploration/results', './data-exploration/results'],
  ['/client', './client'],
  ['/operations/metadata-engine', './operations/metadata-engine'],
  ['/operations/unified-users', './operations/unified-users'],
  [ONLINE_INGESTION_PATH, './batch-link-up'],
  ['/sync/batch-link-up', './batch-link-up'],
  ['/sync/file-ingest', './file-ingest'],
  ['/sync/file-transfer', './file-transfer'],
  ['/lake/file-resources', './file-resources'],
  ['/sync/file-link-up', './file-link-up'],
  ['/sync/stream-link-up', './stream-link-up'],
  ['/sync/topology', './data-topology'],
  ['/bi', './bi'],
  ['/metrics', './metrics'],
  ['/alarm', './alarm'],
  ['/lake/resources', './lake/physical'],
  ['/lake/catalog', './lake/catalog'],
  ['/lake/warehouse', './lake/warehouse'],
  ['/lake/lifecycle', './lake/lifecycle'],
  ['/lake/logical-access', './lake/logical'],
  ['/knowledge-management', './knowledge-management'],
  ['/open-api', './open-api'],
].map(([path, routeComponent]) => ({
  path,
  component: routeComponent,
  wrappers: [
    ...(path === ONLINE_INGESTION_PATH || findOnlineIngestionTab(path)
      ? ['@/wrappers/OnlineIngestionTabs']
      : []),
  ],
  hideInMenu: true,
  ...(path === '/data-source/source-connection' || path === '/data-source/target-connection'
    ? { parentKeys: ['/data-source'] }
    : {}),
}));

const hiddenRoutes = [
  ['/operations/metadata-engine/config', './operations/metadata-engine/config', '/operations/metadata-engine'],
  ['/lake/warehouse/config', './lake/warehouse/config', '/lake/warehouse'],
  ['/lake/resources/table/create', './lake/physical/wizard', '/lake/resources'],
  ['/lake/resources/table/:mappingId', './lake/physical/table-detail', '/lake/resources'],
  ['/lake/resources/:sourceDataSourceId', './lake/physical/detail', '/lake/resources'],
  ['/lake/logical-access/:catalogId', './lake/logical/detail', '/lake/logical-access'],
  ['/sync/batch-link-up/:id/detail', './batch-link-up/detail', '/sync/batch-link-up'],
  ['/sync/batch-link-up/:id/config/single', './batch-link-up/config/single', '/sync/batch-link-up'],
  [
    '/sync/batch-link-up/:id/config/single-incremental',
    './batch-link-up/config/single-incremental',
    '/sync/batch-link-up',
  ],
  ['/sync/batch-link-up/:id/config/file-sync', './batch-link-up/config/file-sync', '/sync/batch-link-up'],
  ['/sync/batch-link-up/:id/config/multi', './batch-link-up/config/multi', '/sync/batch-link-up'],
  ['/sync/batch-link-up/:id/config/script', './batch-link-up/config/script', '/sync/batch-link-up'],
  ['/sync/file-link-up/:id/detail', './file-link-up/detail', '/sync/file-link-up'],
  ['/sync/file-link-up/:id/config/file-sync', './batch-link-up/config/file-sync', '/sync/file-link-up'],
  ['/sync/file-ingest/select', './file-ingest/select', '/sync/file-ingest'],
  ['/sync/file-ingest/import/create', './file-ingest/import/create', '/sync/file-ingest'],
  ['/sync/file-ingest/import/config/:id', './file-ingest/import/config', '/sync/file-ingest'],
  ['/sync/file-ingest/import/detail/:id', './file-ingest/import/detail', '/sync/file-ingest'],
  ['/sync/file-ingest/:id/detail', './file-ingest/detail', '/sync/file-ingest'],
  ['/sync/file-ingest/:id/config/single', './file-ingest/config/single', '/sync/file-ingest'],
  ['/sync/file-transfer/:id/detail', './file-transfer/detail', '/sync/file-transfer'],
  ['/sync/file-transfer/:id/config/file-sync', './file-transfer/config/file-sync', '/sync/file-transfer'],
  ['/sync/stream-link-up/:id/detail', './stream-link-up/detail', '/sync/stream-link-up'],
  ['/sync/stream-link-up/:id/config/single', './stream-link-up/config/single', '/sync/stream-link-up'],
  ['/sync/stream-link-up/:id/config/multi', './stream-link-up/config/multi', '/sync/stream-link-up'],
  ['/sync/stream-link-up/:id/config/script', './stream-link-up/config/script', '/sync/stream-link-up'],
].map(([path, existing, parentPath]) => ({
  path,
  component: existing,
  hideInMenu: true,
  parentKeys: [findOnlineIngestionTab(parentPath) ? ONLINE_INGESTION_PATH : parentPath],
}));

const framedRoutes = [
  ...businessRoutes,
  ...hiddenRoutes,
  ...['/data-exploration/tasks', '/resources/data-discovery'].map((path) => ({
    path,
    component: './data-exploration/OverviewRedirect',
    hideInMenu: true,
  })),
  {
    path: '/sync/file-resources',
    component: './file-resources',
    parentKeys: ['/lake/file-resources'],
    hideInMenu: true,
  },
  // 安全规划旧占位页不再独立存在，规划模式下只跳到集中规划卡片。
  ...(SHOW_PLANNED_FEATURES ? [
    { path: '/system/roadmap', component: './system/roadmap', hideInMenu: true },
    { path: '/operations/security', redirect: '/system/roadmap#security', hideInMenu: true },
  ] : []),
];

const hiddenLayoutRoutes = [
  {
    path: hiddenLayoutRoutePrefix,
    redirect: withHiddenLayoutPrefix('/data-source'),
    hideInMenu: true,
  },
  ...framedRoutes.map((route) => ({
    ...route,
    path: withHiddenLayoutPrefix(route.path),
    hideInMenu: true,
    ...('redirect' in route && typeof route.redirect === 'string'
      ? { redirect: withHiddenLayoutRedirect(route.redirect) }
      : {}),
  })),
];

export default [
  {
    path: '/login',
    layout: false,
    component: './login',
    hideInMenu: true,
  },
  {
    path: '/',
    redirect: '/bi',
  },
  ...framedRoutes,
  ...hiddenLayoutRoutes,
  {
    path: '*',
    layout: false,
    component: './404',
  },
];
