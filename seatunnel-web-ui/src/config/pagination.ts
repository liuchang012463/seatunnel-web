/** 桌面列表分页以行内容密度分档，不用于抽屉中的预览或选择器。 */
export const LIST_PAGINATION = {
  single: { pageSize: 15, pageSizeOptions: [10, 15, 20, 50, 100] },
  task: { pageSize: 10, pageSizeOptions: [10, 20, 50, 100] },
  card: { pageSize: 12, pageSizeOptions: [12, 24, 48, 96] },
} as const;

export type ListPaginationProfile = keyof typeof LIST_PAGINATION;
