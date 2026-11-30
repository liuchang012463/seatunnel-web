import { withLayoutPrefix } from '@/utils/iframeLayout';

export const validAlarmInstanceId = (id: string) =>
  /^[1-9][0-9]{0,18}$/.test(id) && (id.length < 19 || id <= '9223372036854775807');

/** Keep Long instance IDs as strings from the monitoring view through the records API. */
export const alarmInstancePath = (id: string | number) =>
  withLayoutPrefix(`/alarm?${new URLSearchParams({ taskInstanceId: String(id) })}`);
