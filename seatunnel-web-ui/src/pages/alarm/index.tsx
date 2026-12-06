import { history, useIntl, useLocation } from '@umijs/max';
import { Input } from 'antd';
import { motion } from 'framer-motion';
import React, { useMemo, useState } from 'react';
import ChannelTab from './components/ChannelTab';
import RecordTab from './components/RecordTab';
import RuleTab from './components/RuleTab';
import ScrollableFilter, {
  type FilterOption,
} from './components/ScrollableFilter';
import { PAGE_ANIMATION } from './constants';
import { validAlarmInstanceId } from './instanceRoute';
import './alarm.less';

type AlarmViewKey = 'channels' | 'rules' | 'records';

const AlarmPage: React.FC = () => {
  const intl = useIntl();
  const location = useLocation();
  const query = new URLSearchParams(location.search);
  const candidate = query.get('taskInstanceId') || '';
  const linkedInstanceId = validAlarmInstanceId(candidate) ? candidate : undefined;
  const clearLinkedInstance = () => {
    query.delete('taskInstanceId');
    history.replace({ ...location, search: query.size ? `?${query}` : '' });
  };

  const [activeKey, setActiveKey] =
    useState<AlarmViewKey>('records');
  const [channelKeyword, setChannelKeyword] = useState('');
  const [ruleKeyword, setRuleKeyword] = useState('');
  const [toolbarTarget, setToolbarTarget] = useState<HTMLDivElement | null>(null);

  /**
   * 首次访问时才挂载对应模块。
   * 挂载后保持状态，避免切换回来重新请求接口。
   */
  const [visited, setVisited] = useState<
    Record<AlarmViewKey, boolean>
  >({
    channels: false,
    rules: false,
    records: true,
  });

  const navigationOptions = useMemo(
    () =>
      [
        {
          label: intl.formatMessage({
            id: 'pages.alarm.tab.channels',
            defaultMessage: '告警通道',
          }),
          value: 'channels',
        },
        {
          label: intl.formatMessage({
            id: 'pages.alarm.tab.rules',
            defaultMessage: '告警规则',
          }),
          value: 'rules',
        },
        {
          label: intl.formatMessage({
            id: 'pages.alarm.tab.records',
            defaultMessage: '告警记录',
          }),
          value: 'records',
        },
      ] satisfies FilterOption<AlarmViewKey>[],
    [intl],
  );

  const handleViewChange = (key: AlarmViewKey) => {
    setActiveKey(key);

    setVisited((prev) => {
      if (prev[key]) {
        return prev;
      }

      return {
        ...prev,
        [key]: true,
      };
    });
  };

  return (
      <div className="alarm-page w-full">
        <motion.div
          className="flex h-full min-h-0 flex-col"
          initial="hidden"
          animate="visible"
          variants={PAGE_ANIMATION.sectionStagger}
        >
          <motion.div className="alarm-page__views" variants={PAGE_ANIMATION.fadeUp}>
            <div className="alarm-page__sticky">
              <ScrollableFilter
                value={activeKey}
                options={navigationOptions}
                onChange={handleViewChange}
                className="alarm-page__compact-navigation"
              />
              {activeKey === 'channels' && (
                <Input
                  aria-label="搜索告警通道"
                  placeholder="搜索告警通道"
                  allowClear
                  value={channelKeyword}
                  onChange={(event) => setChannelKeyword(event.target.value)}
                  className="alarm-page__management-search"
                />
              )}
              {activeKey === 'rules' && (
                <Input
                  aria-label="搜索告警规则"
                  placeholder="搜索告警规则"
                  allowClear
                  value={ruleKeyword}
                  onChange={(event) => setRuleKeyword(event.target.value)}
                  className="alarm-page__management-search"
                />
              )}
              {activeKey !== 'records' && <div className="alarm-page__toolbar-actions" ref={setToolbarTarget} />}
            </div>

            <div className="alarm-page__content mt-3">
              {visited.channels && (
                <div
                  className={
                    activeKey === 'channels'
                      ? 'block'
                      : 'hidden'
                  }
                >
                  <ChannelTab keyword={channelKeyword} toolbarTarget={activeKey === 'channels' ? toolbarTarget : null} />
                </div>
              )}

              {visited.rules && (
                <div
                  className={
                    activeKey === 'rules'
                      ? 'block'
                      : 'hidden'
                  }
                >
                  <RuleTab keyword={ruleKeyword} toolbarTarget={activeKey === 'rules' ? toolbarTarget : null} />
                </div>
              )}

              {visited.records && (
                <div
                  className={
                    activeKey === 'records'
                      ? 'alarm-record-view'
                      : 'hidden'
                  }
                >
                  <RecordTab key={linkedInstanceId || 'records'} linkedInstanceId={linkedInstanceId}
                    onClearLink={clearLinkedInstance} active={activeKey === 'records'}
                    onSetup={handleViewChange} />
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      </div>
  );
};

export default AlarmPage;
