import StandardPagination from '@/components/StandardPagination';
import React from 'react';

type TaskPaginationProps = Pick<React.ComponentProps<typeof StandardPagination>, 'total' | 'current' | 'pageSize' | 'onChange'>;

export default function CustomPagination(props: TaskPaginationProps) {
  return <StandardPagination profile="task" {...props} />;
}
