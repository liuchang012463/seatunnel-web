import { Form, message } from "antd";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { seatunnelClientApi, type SeatunnelClientMetrics } from "../api";

type MetricsState = { nodeId: number; loading: boolean; data?: SeatunnelClientMetrics; error?: string };


export const useClientPageState = () => {
  const [form] = Form.useForm();

  const [clients, setClients] = useState<any[]>([]);
  const [selectedClientId, setSelectedClientId] = useState<number>();
  const [openAddModal, setOpenAddModal] = useState(false);
  const [editingClient, setEditingClient] = useState<any>();
  const [confirmLoading, setConfirmLoading] = useState(false);
  const [deleteLoadingId, setDeleteLoadingId] = useState<number>();
  const [metricsState, setMetricsState] = useState<MetricsState>();
  const metricsRequest = useRef(0);

  const selectedClient = useMemo(() => {
    return clients.find((item) => item.id === selectedClientId);
  }, [clients, selectedClientId]);

  const normalizePageRecords = (res: any) => {
    const data = res?.data || res;

    if (Array.isArray(data)) {
      return data;
    }

    if (Array.isArray(data?.records)) {
      return data.records;
    }

    if (Array.isArray(data?.data?.records)) {
      return data.data.records;
    }

    return [];
  };

  const loadClients = useCallback(
    async (nextSelectedId?: number) => {
      const res = await seatunnelClientApi.page({
        pageNo: 1,
        pageSize: 999,
      });

      const records = normalizePageRecords(res);
      setClients(records);

      if (!records.length) {
        setSelectedClientId(undefined);
        return records;
      }

      const targetId =
        nextSelectedId && records.some((item: any) => item.id === nextSelectedId)
          ? nextSelectedId
          : selectedClientId &&
              records.some((item: any) => item.id === selectedClientId)
            ? selectedClientId
            : records[0].id;

      setSelectedClientId(targetId);
      return records;
    },
    [selectedClientId]
  );

  const loadClientMetrics = useCallback(async (id?: number) => {
    // Do not let a slow response for the previous node overwrite the active panel.
    const requestId = ++metricsRequest.current;
    if (id == null) {
      setMetricsState(undefined);
      return;
    }

    setMetricsState({ nodeId: id, loading: true });
    try {
      const res = await seatunnelClientApi.metrics(id);
      if (res?.code !== 0 || !res.data || !Object.values(res.data).some(Number.isFinite)) {
        throw new Error("引擎未返回可用指标");
      }
      if (requestId === metricsRequest.current) {
        setMetricsState({ nodeId: id, loading: false, data: res.data });
      }
    } catch {
      if (requestId === metricsRequest.current) {
        setMetricsState({ nodeId: id, loading: false, error: "暂时无法获取指标，请检查引擎连接后重试。" });
      }
    }
  }, []);

  const handleOpenCreate = useCallback(() => {
    setEditingClient(undefined);
    form.resetFields();
    setOpenAddModal(true);
  }, [form]);

  const handleOpenEdit = useCallback(
    (client: any) => {
      setEditingClient(client);
      form.resetFields();
      setOpenAddModal(true);
    },
    [form]
  );

  const handleCancelModal = useCallback(() => {
    setOpenAddModal(false);
    setEditingClient(undefined);
    form.resetFields();
  }, [form]);

  const handleSaveClient = useCallback(async () => {
    const values = await form.validateFields();

    const payload = {
      ...values,
      id: editingClient?.id,
      clientPort: Number(values.clientPort),
    };

    setConfirmLoading(true);
    try {
      await seatunnelClientApi.saveOrUpdate(payload);

      message.success(editingClient ? "引接引擎修改成功" : "引接引擎创建成功");

      setOpenAddModal(false);
      setEditingClient(undefined);
      form.resetFields();

      await loadClients(editingClient?.id);
    } finally {
      setConfirmLoading(false);
    }
  }, [editingClient, form, loadClients]);

  const handleDeleteClient = useCallback(
    async (client: any) => {
      if (!client?.id) return;

      setDeleteLoadingId(client.id);
      try {
        await seatunnelClientApi.delete(client.id);
        message.success("引接引擎删除成功");

        const nextClients = await loadClients();

        if (selectedClientId === client.id) {
          const nextSelected = nextClients.find((item: any) => item.id !== client.id);
          setSelectedClientId(nextSelected?.id);
        }
      } finally {
        setDeleteLoadingId(undefined);
      }
    },
    [loadClients, selectedClientId]
  );

  useEffect(() => {
    loadClients();
  }, []);

  useEffect(() => {
    void loadClientMetrics(selectedClientId);
    return () => { metricsRequest.current += 1; };
  }, [selectedClientId, loadClientMetrics]);
  const currentMetrics = metricsState?.nodeId === selectedClientId ? metricsState : undefined;

  return {
    clients,
    selectedClientId,
    setSelectedClientId,
    selectedClient,

    openAddModal,
    setOpenAddModal,
    editingClient,

    confirmLoading,
    metricsLoading: currentMetrics?.loading ?? (selectedClientId != null),
    metricsError: currentMetrics?.error,
    deleteLoadingId,

    metrics: currentMetrics?.data,
    form,

    handleOpenCreate,
    handleOpenEdit,
    handleDeleteClient,
    handleSaveClient,
    handleCancelModal,
    loadClients,
    loadClientMetrics,
  };
};
