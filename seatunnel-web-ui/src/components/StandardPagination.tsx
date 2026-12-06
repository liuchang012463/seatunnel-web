import { LIST_PAGINATION, type ListPaginationProfile } from '@/config/pagination';
import { Pagination, type PaginationProps } from 'antd';
import React from 'react';

interface StandardPaginationProps extends Pick<PaginationProps, 'className' | 'current' | 'disabled' | 'onChange' | 'pageSize' | 'showTotal' | 'total'> {
  profile?: ListPaginationProfile;
}

/** 列表分页占用独立底部槽，空结果保留禁用控件，避免页脚跳动。 */
export default function StandardPagination({
  className, current = 1, disabled, onChange, pageSize, profile = 'single', showTotal, total = 0,
}: StandardPaginationProps) {
  const config = LIST_PAGINATION[profile];
  const size = pageSize ?? config.pageSize;

  return (
    <div className={['st-list-pagination', className].filter(Boolean).join(' ')}>
      <Pagination
        current={current}
        pageSize={size}
        total={total}
        disabled={disabled || total === 0}
        showSizeChanger
        showQuickJumper
        pageSizeOptions={Array.from(config.pageSizeOptions)}
        showTotal={showTotal ?? ((count) => `共 ${count} 条`)}
        onChange={onChange && ((page, nextSize) => onChange(nextSize === size ? page : 1, nextSize))}
      />
    </div>
  );
}
