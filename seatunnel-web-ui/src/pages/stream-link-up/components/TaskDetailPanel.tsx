import React from "react";
import TaskConfigurationOverview from "@/pages/common/components/TaskConfigurationOverview";
import TaskHistoryDetail from "@/pages/common/components/TaskHistoryDetail";

import BasicInfoSection from "@/pages/batch-link-up/BasicInfoSection";
import TaskHeader from "@/pages/batch-link-up/TaskHeader";
import HoconTab from "./tabs/HoconTab";
import MetricsTab from "./tabs/MetricsTab";
import TableTab from "./tabs/TableTab";

interface TaskDetailPanelProps {
  instanceItem: any;
    jobItem?: any;
}

const TaskDetailPanel: React.FC<TaskDetailPanelProps> = ({ instanceItem, jobItem }) => {
  if (!instanceItem?.jobStatus) {
    return jobItem?.id ? <TaskConfigurationOverview key={jobItem.id} item={jobItem} kind="STREAMING" /> : null;
  }

  const showTableTab = ["GUIDE_SINGLE", "GUIDE_MULTI"].includes(
    instanceItem?.definitionMode
  );

  return (
    <div className="flex h-full min-h-0 flex-col bg-slate-50">
      <TaskHeader item={instanceItem} />

      {/* 高度由外层面板决定，不能用视口高度，否则底部内容会被裁切且无法滚动到 */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-slate-50">
        <div className="m-4 flex min-h-0 flex-1 flex-col rounded-lg bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
          <TaskHistoryDetail
            instanceItem={instanceItem}
            jobMode="STREAMING"
            basic={<BasicInfoSection item={instanceItem} />}
            metrics={<MetricsTab instanceItem={instanceItem} />}
            script={<HoconTab config={instanceItem.runtimeConfig} />}
            tables={showTableTab ? <TableTab instanceItem={instanceItem} /> : undefined}
          />
        </div>
      </div>
    </div>
  );
};

export default TaskDetailPanel;
