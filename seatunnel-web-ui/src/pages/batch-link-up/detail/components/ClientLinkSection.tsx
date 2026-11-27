import CommonClientLinkSection, {
  ConnectivityStatus,
} from "@/pages/common/components/CommonClientLinkSection";
import {
  generateOfflineSourceDataSourceOptions,
  generateSourceDataSourceOptions,
  generateTaskTargetDataSourceOptions,
} from "../../DataSourceSelect";

interface Props {
  activeStep: "base" | "client";
  sourceType: any;
  targetType: any;
  sourceLabel: string;
  targetLabel: string;
  clientId: any;
  setClientId: (ids: string) => void;
  handleSourceChange: (value: string, option: any) => void;
  handleTargetChange: (value: string, option: any) => void;

  sourceDataSourceId?: string;
  targetDataSourceId?: string;
  setSourceDataSourceId: (id?: string) => void;
  setTargetDataSourceId: (id?: string) => void;

  sourceTestStatus: ConnectivityStatus;
  targetTestStatus: ConnectivityStatus;
  setSourceTestStatus: (status: ConnectivityStatus) => void;
  setTargetTestStatus: (status: ConnectivityStatus) => void;
  sourceManaged?: boolean;

  showConnectivityGuard?: boolean;
  sectionRef?: React.RefObject<HTMLDivElement>;
}

const ClientLinkSection: React.FC<Props> = (props) => {
  const sourceOptions = props.sourceManaged
    ? generateOfflineSourceDataSourceOptions()
    : generateSourceDataSourceOptions();

  return (
    <CommonClientLinkSection
      {...props}
      scene="offline"
      clientLabel="数据引接引擎"
      clientPlaceholder="请选择数据引接引擎节点"
      sourceTitle="来源"
      targetTitle="去向"
      sourceCreateText="新建来源数据源"
      targetCreateText="新建去向数据源"
      sourceDataSourceTypeOptions={sourceOptions}
      targetDataSourceTypeOptions={generateTaskTargetDataSourceOptions()}
      sourceManaged={props.sourceManaged}
    />
  );
};

export default ClientLinkSection;
