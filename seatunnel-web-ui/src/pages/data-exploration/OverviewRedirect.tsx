import { Navigate, useLocation } from '@umijs/max';
import { withLayoutPrefix } from '@/utils/iframeLayout';

export default function OverviewRedirect() {
  const { pathname, search, hash } = useLocation();
  // 兼容旧地址中的筛选条件与嵌入前缀。
  return <Navigate to={withLayoutPrefix(`/data-exploration/overview${search}${hash}`, pathname)} replace />;
}
