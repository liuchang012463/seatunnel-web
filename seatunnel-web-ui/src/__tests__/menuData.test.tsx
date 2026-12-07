import routes from '../../config/routes';
import zhCNMenu from '../locales/zh-CN/menu';
import { getMenuDataForAccess, menuData } from '../menuData';
import { resolveDocumentTitle } from '../utils/documentTitle';

const placeholderPaths = [
  '/reporting/forms', '/reporting/reports', '/sync/cloud-edge-tasks',
  '/sync/edge-access-tasks', '/sync/links', '/operations/diagnostics',
];

describe('application navigation menu', () => {
  it('matches the approved first-level order and second-level destinations', () => {
    expect(menuData.map(({ name, path, children }) =>
      [name, children ? children.map((child) => [child.name, child.path]) : path],
    )).toEqual([
      ['引接态势', [['态势大屏', '/bi'], ['运行效率分析', '/metrics']]],
      ['数据源管理', '/data-source'],
      ['数据探查', [
        ['探查任务', '/data-exploration/overview'],
        ['探查结果', '/data-exploration/results'],
      ]],
      ['数据引接', [
        ['在线数据引接', '/sync/online-ingestion'],
        ['离线文件导入', '/sync/file-ingest'],
        ['平台文件库', '/lake/file-resources'],
        ['云边协同接入', '/sync/cloud-edge'],
        ['数据拓扑', '/sync/topology'],
      ]],
      ['运行运维', [
        ['引接引擎管理', '/client'],
        ['探查引擎管理', '/operations/metadata-engine'],
        ['数据湖集群管理', '/lake/warehouse'],
        ['文件数据湖', '/operations/file-lake'],
        ['告警管理', '/alarm'],
        ['协议管理', '/operations/protocol'],
        ['安全加密', '/operations/security'],
      ]],
      ['入湖管理', [
        ['物理入湖管理', '/lake/resources'],
        ['逻辑入湖管理', '/lake/logical-access'],
        ['数据湖目录', '/lake/catalog'],
        ['数据生命周期管理', '/lake/lifecycle'],
      ]],
      ['系统管理', [
        ['统一用户', '/operations/unified-users'],
        ['参数与变量字典', '/knowledge-management'],
        ['开放接口', '/open-api'],
      ]],
    ]);
  });

  it('retains the hover panel and only shows unified users to administrators', () => {
    expect(menuData.filter((item) => !item.children)).toMatchObject([
      { path: '/data-source', disabledTooltip: true, collapsedHoverPanel: true },
    ]);
    const systemChildren = (access?: string) =>
      getMenuDataForAccess(access).find((item) => item.path === '/menu/system')?.children;
    expect(systemChildren('admin')).toEqual(expect.arrayContaining([
      expect.objectContaining({ path: '/operations/unified-users' }),
    ]));
    for (const access of ['user', undefined]) {
      expect(systemChildren(access)?.map((item) => item.path)).toEqual([
        '/knowledge-management', '/open-api',
      ]);
    }
  });

  it('provides zh-CN locale entries for every navigation level', () => {
    const localized: Record<string, string> = zhCNMenu;
    for (const item of menuData) {
      expect(localized[`menu.${item.name}`]).toBe(item.name);
      for (const child of item.children ?? []) {
        expect(localized[`menu.${item.name}.${child.name}`]).toBe(child.name);
      }
    }
    expect(localized['menu.系统管理.扩展能力规划']).toBe('扩展能力规划');
  });

  it('excludes placeholder routes and preserves titles for old links and iframe paths', () => {
    const paths = routes.map(({ path }) => path);
    for (const path of [...placeholderPaths, '/system/roadmap']) {
      expect(paths).not.toContain(path);
      expect(paths).not.toContain(`/iframe${path}`);
    }
    expect(resolveDocumentTitle('/bi')).toBe('态势大屏 - 数据采集引接软件');
    expect(resolveDocumentTitle('/sync/file-resources')).toBe(resolveDocumentTitle('/lake/file-resources'));
    expect(resolveDocumentTitle('/iframe/sync/stream-link-up/42/config/single')).toBe(
      '实时同步 - 数据采集引接软件',
    );
  });

  it('adds only the concentrated roadmap when the flag is on', () => {
    const flag = process.env.UMI_APP_SHOW_PLANNED_FEATURES;
    process.env.UMI_APP_SHOW_PLANNED_FEATURES = 'true';
    try {
      jest.isolateModules(() => {
        const enabledMenu: typeof menuData = require('../menuData').menuData;
        const enabledRoutes: typeof routes = require('../../config/routes').default;
        expect(enabledMenu).toHaveLength(7);
        expect(enabledMenu.filter((item) => item.children?.some((child) => child.path === '/system/roadmap'))
          .map((item) => item.name)).toEqual(['系统管理']);
        expect(enabledRoutes).toEqual(expect.arrayContaining([
          expect.objectContaining({ path: '/system/roadmap', component: './system/roadmap' }),
          expect.objectContaining({ path: '/operations/security', component: './operations/security' }),
          expect.objectContaining({ path: '/iframe/operations/security', component: './operations/security' }),
        ]));
        expect(enabledRoutes.some((route) => placeholderPaths.includes(route.path))).toBe(false);
      });
    } finally {
      if (flag === undefined) delete process.env.UMI_APP_SHOW_PLANNED_FEATURES;
      else process.env.UMI_APP_SHOW_PLANNED_FEATURES = flag;
    }
  });
});
