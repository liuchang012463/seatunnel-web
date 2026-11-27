// 规划能力不是可操作业务。只有显式构建开关才发布规划页及其菜单入口。
export const SHOW_PLANNED_FEATURES = process.env.UMI_APP_SHOW_PLANNED_FEATURES === "true";

// 默认只开放已验收的引接去向，构建时可显式启用全部可写连接器。
export const ENABLE_ALL_TARGET_DATASOURCES = process.env.UMI_APP_ENABLE_ALL_TARGET_DATASOURCES === "true";
