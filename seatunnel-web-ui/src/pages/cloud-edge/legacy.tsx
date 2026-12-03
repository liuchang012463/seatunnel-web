import { history } from '@umijs/max';
import { useEffect } from 'react';
export default function LegacyEdgeAccess() {
  useEffect(() => { history.replace('/sync/cloud-edge?tab=edge-agent'); }, []);
  return null;
}
