// 规划能力不是可操作业务。只有显式构建开关才发布规划页及其菜单入口。
export const SHOW_PLANNED_FEATURES = process.env.UMI_APP_SHOW_PLANNED_FEATURES === "true";
