import { SearchOutlined } from '@ant-design/icons';
import { Dropdown, Input } from 'antd';
import { Braces, Database } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import ReactFlow, {
  Background,
  type Edge,
  MiniMap,
  type Node,
  SelectionMode,
  useStoreApi,
} from 'reactflow';
import 'reactflow/dist/style.css';

import CanvasToolbar from '../../common/workflow/CanvasToolbar';
import {
  type InsertableTransformNode,
  insertableTransformNodes,
  TRANSFORM_NODE_DROP_OFFSET,
} from '../../common/workflow/graph';
import { getFriendlyDbName } from '../detail/constants';
import { ControlMode } from './config';
import CustomEdge from './edge';
import useFlowBuilder from './hooks/useFlowBuilder';
import useNodePlacement from './hooks/useNodePlacement';
import CustomNode from './nodes';
import { applyGovernanceMappings, type MappingHandle } from '@/pages/common/workflow/governanceGraph';
import { useImperativeHandle, type Ref } from 'react';
import WorkflowPanel from './panel';
import SavedNodePanel from './panel/SavedNodePanel';

const nodeTypesConfig = {
  custom: CustomNode,
};

const edgeTypes = {
  custom: CustomEdge,
};

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 1;
const EDGE_INSERT_MENU_WIDTH = 208;
const EDGE_INSERT_MENU_GAP = 12;
const EDGE_INSERT_INFO_CARD_WIDTH = 188;
const EDGE_INSERT_INFO_CARD_GAP = 10;

const insertNodeIconMap: Record<string, React.ReactNode> = {
  FIELDMAPPER: <Braces size={15} />,
  SQL: <Database size={15} />,
};

interface EdgeInsertMenuState {
  edgeId: string;
  flowPosition: { x: number; y: number };
  screenPosition: { x: number; y: number };
}

interface HoveredInsertNodeState {
  nodeConfig: InsertableTransformNode;
  itemRect: DOMRect;
}

interface FlowCanvasProps {
  form: any;
  params: any;
  goBack: () => void;
  sourceType?: any;
  targetType?: any;
  onWorkflowChange?: (value: { nodes: any[]; edges: any[] }) => void;
  scheduleConfig?: any;
  governanceRef?: Ref<MappingHandle>;
  isIncremental?: boolean;
  jobDefinitionId?: string | number;
  readOnly?: boolean;
}

function buildInitialGraph(
  params?: any,
  sourceType?: any,
  targetType?: any,
  isIncremental = false,
): {
  nodes: Node[];
  edges: Edge[];
} {
  if (params?.workflow?.nodes?.length) {
    return {
      nodes: params.workflow.nodes || [],
      edges: params.workflow.edges || [],
    };
  }

  const timestamp = Date.now();
  const sourceId = `source-${timestamp}`;
  const sinkId = `sink-${timestamp}`;

  const sourceDbType = sourceType?.dbType || 'DAMENG';
  const targetDbType = targetType?.dbType || 'KINGBASE';
  const sourceMode = String(sourceType?.sourceMode || '').toUpperCase();
  const isFileResourceSource =
    sourceType?.dbType === 'FILE_RESOURCE' || sourceMode === 'FILE_RESOURCE';
  const isWebUploadSource =
    !isFileResourceSource &&
    (sourceType?.dbType === 'WEB_UPLOAD' || sourceType?.sourceManaged === true);
  const isManagedFileSource = isFileResourceSource || isWebUploadSource;

  // 节点标题用中文短名，避免画布上显示 DAMENG / KINGBASE
  const sourceTitle =
    (isFileResourceSource ? '湖文件' : isWebUploadSource ? '本地文件' : getFriendlyDbName(sourceType)) ||
    '输入端';

  const sinkTitle = getFriendlyDbName(targetType) || '输出端';

  const nodes: Node[] = [
    {
      id: sourceId,
      type: 'custom',
      position: { x: 100, y: 180 },
      data: {
        nodeType: 'source',
        title: sourceTitle,
        description: '读取源端数据',
        dbType: isManagedFileSource ? 'MINIO' : sourceDbType,
        connectorType: isManagedFileSource ? 'S3File' : sourceType?.connectorType,
        pluginName: isManagedFileSource ? 'S3File' : sourceType?.pluginName,
        config: {
          ...(isFileResourceSource
            ? {
                sourceMode: 'FILE_RESOURCE',
                fileResourceId: undefined,
                fileResource: undefined,
                objectKey: undefined,
                path: undefined,
                fileFormatType: 'csv',
                dbType: 'MINIO',
                connectorType: 'S3File',
                pluginName: 'S3File',
                readMode: 'file',
              }
            : isWebUploadSource
            ? {
                sourceMode: 'WEB_UPLOAD',
                jobDefinitionId: params?.id,
                uploadSessionId: undefined,
                uploadedAssets: [],
                fileFormatType: 'csv',
                dbType: 'MINIO',
                connectorType: 'S3File',
                pluginName: 'S3File',
              }
            : {
                dataSourceId: params?.sourceDataSourceId || '',
                database: params?.sourceDatabase,
                schemaName: params?.sourceSchemaName,
                dbType: sourceType?.dbType,
                connectorType: sourceType?.connectorType,
                pluginName: sourceType?.pluginName,
                readMode: 'table',
                table: undefined,
                sql: '',
                extraParams: [],
              }),
          pluginOutput: sourceId,
        incrementalConfig: isIncremental
            && !isManagedFileSource
            ? {
                enabled: true,
                fieldName: '',
                startValue: '1970-01-01 00:00:00',
                ...(String(sourceDbType).toUpperCase() === 'HTTP'
                  ? { timeFormat: 'yyyy-MM-dd HH:mm:ss' }
                  : {}),
              }
            : undefined,
        },
        meta: {
          outputSchema: [],
          schemaStatus: 'idle',
          schemaError: '',
        },
      },
    },
    {
      id: sinkId,
      type: 'custom',
      position: { x: 460, y: 180 },
      data: {
        nodeType: 'sink',
        title: sinkTitle,
        description: '写入目标端数据',
        dbType: targetDbType,
        connectorType: targetType?.connectorType,
        pluginName: targetType?.pluginName,
        config: {
          dataSourceId: params?.targetDataSourceId || '',
          database: params?.targetDatabase,
          schemaName: params?.targetSchemaName,
          odsDatabaseBindingId: params?.odsDatabaseBindingId,
          autoCreateTable: false,
          targetMode: 'table',
          table: undefined,
          targetTableName: '',
          sql: '',
          writeMode: isIncremental ? 'upsert' : 'append',
          primaryKey: '',
          batchSize: '',
          pluginInput: sinkId,
          extraParams: [],
        },
      },
    },
  ];

  const edges: Edge[] = [
    {
      id: `${sourceId}-${sinkId}`,
      source: sourceId,
      target: sinkId,
      type: 'custom',
      data: {},
    },
  ];

  return { nodes, edges };
}

function hasPersistedGraph(params?: any) {
  if (Array.isArray(params?.workflow?.nodes) && params.workflow.nodes.length > 0) {
    return true;
  }

  if (params?.jobDefinitionInfo === undefined || params?.jobDefinitionInfo === null) {
    return false;
  }

  try {
    const contentInfo =
      typeof params.jobDefinitionInfo === 'string'
        ? JSON.parse(params.jobDefinitionInfo || '{}')
        : params.jobDefinitionInfo;
    return Array.isArray(contentInfo?.nodes) && contentInfo.nodes.length > 0;
  } catch {
    return false;
  }
}

export default function FlowCanvas({
  form,
  params,
  goBack: _goBack,
  sourceType,
  targetType,
  onWorkflowChange,
  scheduleConfig,
  governanceRef,
  isIncremental = false,
  jobDefinitionId,
  readOnly = false,
}: FlowCanvasProps) {
  const store = useStoreApi();
  const flow = useFlowBuilder({ form, params });
  useImperativeHandle(governanceRef, () => ({
    apply: (mappings) => {
      const next = applyGovernanceMappings({ nodes: flow.nodes, edges: flow.edges }, mappings);
      flow.replaceWorkflow(next.nodes, next.edges);
      onWorkflowChange?.(next);
    },
  }), [flow.nodes, flow.edges, flow.replaceWorkflow, onWorkflowChange]);
  const placement = useNodePlacement({
    setNodes: flow.setNodes,
    setControlMode: flow.setControlMode,
  });
  const initializedRef = useRef(false);
  const [canvasReady, setCanvasReady] = useState(false);
  const [edgeInsertMenu, setEdgeInsertMenu] =
    useState<EdgeInsertMenuState | null>(null);
  const [edgeInsertSearchText, setEdgeInsertSearchText] = useState('');
  const [hoveredInsertNode, setHoveredInsertNode] =
    useState<HoveredInsertNodeState | null>(null);

  useLayoutEffect(() => {
    const element = placement.reactFlowWrapper.current;
    if (!element) return;

    const updateSize = () => {
      const rect = element.getBoundingClientRect();
      setCanvasReady(rect.width > 0 && rect.height > 0);
    };

    updateSize();
    if (typeof ResizeObserver === 'undefined') {
      const frame = window.requestAnimationFrame(updateSize);
      return () => window.cancelAnimationFrame(frame);
    }

    const observer = new ResizeObserver(updateSize);
    observer.observe(element);
    return () => observer.disconnect();
  }, [placement.reactFlowWrapper]);

  const closeEdgeInsertMenu = useCallback(() => {
    setEdgeInsertMenu(null);
    setEdgeInsertSearchText('');
    setHoveredInsertNode(null);
  }, []);

  const openEdgeInsertMenu = useCallback(
    (
      edgeId: string,
      payload: {
        flowPosition: { x: number; y: number };
        screenPosition: { x: number; y: number };
      },
    ) => {
      flow.selectEdge(edgeId);
      setEdgeInsertMenu({
        edgeId,
        flowPosition: payload.flowPosition,
        screenPosition: payload.screenPosition,
      });
    },
    [flow.selectEdge],
  );

  const handleInsertNodeFromMenu = useCallback(
    (nodeConfig: InsertableTransformNode) => {
      if (!edgeInsertMenu) return;

      flow.insertNodeOnEdge(
        edgeInsertMenu.edgeId,
        edgeInsertMenu.flowPosition,
        nodeConfig,
      );
      closeEdgeInsertMenu();
    },
    [closeEdgeInsertMenu, edgeInsertMenu, flow.insertNodeOnEdge],
  );

  const edgeInsertMenuNodes = useMemo(
    () => {
      const normalizedSearchText = edgeInsertSearchText.trim().toLowerCase();

      if (!normalizedSearchText) return insertableTransformNodes;

      return insertableTransformNodes.filter((nodeConfig) =>
        [
          nodeConfig.label,
          nodeConfig.description,
          nodeConfig.componentType,
          nodeConfig.nodeType,
        ]
          .filter((value): value is string => Boolean(value))
          .some((value) => value.toLowerCase().includes(normalizedSearchText)),
      );
    },
    [edgeInsertSearchText],
  );

  const edgeInsertMenuPosition = useMemo(
    () => {
      if (!edgeInsertMenu) return { left: 0, top: 0 };

      return {
        left: edgeInsertMenu.screenPosition.x + EDGE_INSERT_MENU_GAP,
        top: edgeInsertMenu.screenPosition.y,
      };
    },
    [edgeInsertMenu],
  );

  const edgeInsertInfoCardPosition = useMemo(
    () => {
      if (!hoveredInsertNode) return { left: 0, top: 0 };

      const rightSideLeft =
        hoveredInsertNode.itemRect.right + EDGE_INSERT_INFO_CARD_GAP;
      const leftSideLeft =
        hoveredInsertNode.itemRect.left -
        EDGE_INSERT_INFO_CARD_WIDTH -
        EDGE_INSERT_INFO_CARD_GAP;
      const hasRightSpace =
        rightSideLeft + EDGE_INSERT_INFO_CARD_WIDTH <= window.innerWidth - 8;

      return {
        left: hasRightSpace ? rightSideLeft : Math.max(8, leftSideLeft),
        top:
          hoveredInsertNode.itemRect.top +
          hoveredInsertNode.itemRect.height / 2,
      };
    },
    [hoveredInsertNode],
  );

  const interactiveEdges = useMemo(
    () =>
      flow.edges.map((edge) => ({
        ...edge,
        type: edge.type || 'custom',
        selected: edge.id === flow.selectedEdgeId,
        data: readOnly ? {} : {
          ...(edge.data || {}),
          onEdgeClick: flow.onEdgeClick,
          onEdgeMouseEnter: flow.onEdgeMouseEnter,
          onEdgeMouseLeave: flow.onEdgeMouseLeave,
          onOpenInsertMenu: openEdgeInsertMenu,
        },
      })),
    [
      flow.edges,
      flow.onEdgeClick,
      flow.onEdgeMouseEnter,
      flow.onEdgeMouseLeave,
      openEdgeInsertMenu,
      readOnly,
    ],
  );
  const canvasNodes = useMemo(() => readOnly
    ? flow.nodes.map((node) => ({ ...node, draggable: false, connectable: false, deletable: false }))
    : flow.nodes, [flow.nodes, readOnly]);
  const sourceNode = flow.nodes.find((node: any) => node?.data?.nodeType === 'source');

  useEffect(() => {
    if (!initializedRef.current) return;

    onWorkflowChange?.({
      nodes: flow.nodes,
      edges: flow.edges,
    });
  }, [flow.nodes, flow.edges, onWorkflowChange]);

  useEffect(() => {
    if (!params || initializedRef.current) return;

    const hasNodes = Array.isArray(flow.nodes) && flow.nodes.length > 0;
    if (hasNodes) {
      initializedRef.current = true;
      return;
    }

    // useFlowBuilder loads an existing workflow in its own effect. Do not let
    // the new-task fallback race that effect and overwrite the saved node
    // configuration while opening an edit page.
    if (readOnly || hasPersistedGraph(params)) {
      initializedRef.current = true;
      return;
    }

    const { nodes, edges } = buildInitialGraph(
      params,
      sourceType,
      targetType,
      isIncremental,
    );

    flow.setNodes(nodes);
    flow.setEdges(edges);
    initializedRef.current = true;
  }, [
    params,
    sourceType,
    targetType,
    isIncremental,
    readOnly,
    flow.nodes,
    flow.setNodes,
    flow.setEdges,
  ]);

  const onDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    closeEdgeInsertMenu();
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  };

  const onDrop = (event: React.DragEvent<HTMLDivElement>) => {
    closeEdgeInsertMenu();
    event.preventDefault();

    const raw = event.dataTransfer.getData('application/reactflow');
    if (!raw) return;

    const data = JSON.parse(raw);

    const pointerPosition = flow.screenToFlowPosition({
      x: event.clientX,
      y: event.clientY,
    });

    flow.addNode({
      position: {
        x: pointerPosition.x - TRANSFORM_NODE_DROP_OFFSET.x,
        y: pointerPosition.y - TRANSFORM_NODE_DROP_OFFSET.y,
      },
      nodeType: data.nodeType,
      componentType: data.componentType,
      iconType: data.iconType,
      label: data.label,
    });
  };

  const handlePaneClick = useCallback(
    () => {
      closeEdgeInsertMenu();
      flow.onPaneClick();
    },
    [closeEdgeInsertMenu, flow.onPaneClick],
  );

  const clearSelectionRect = useCallback(() => {
    store.setState({
      userSelectionActive: false,
      userSelectionRect: null,
    });

    requestAnimationFrame(() => {
      store.setState({
        userSelectionActive: false,
        userSelectionRect: null,
      });
    });
  }, [store]);

  useEffect(() => {
    if (!edgeInsertMenu) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeEdgeInsertMenu();
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [closeEdgeInsertMenu, edgeInsertMenu]);

  return (
    <div
      className="relative h-full w-full min-w-[960px] generic-workflow-canvas"
      style={{
        height: '100%',
        width: '100%',
        cursor: readOnly || flow.controlMode === ControlMode.Hand ? 'grab' : 'default',
      }}
      ref={placement.reactFlowWrapper}
      onDragOver={readOnly ? undefined : onDragOver}
      onDrop={readOnly ? undefined : onDrop}
    >
      {!readOnly && <CanvasToolbar
        canDeleteEdge={flow.canDeleteEdge}
        canRedo={flow.canRedo}
        canUndo={flow.canUndo}
        controlMode={flow.controlMode}
        onAutoLayout={flow.autoLayout}
        onControlModeChange={flow.toggleControlMode}
        onDeleteEdge={flow.deleteActiveEdge}
        onFitView={flow.fitWorkflowView}
        onRedo={flow.redo}
        onUndo={flow.undo}
      />}

      {canvasReady ? (
        <ReactFlow
          nodes={canvasNodes}
          edges={interactiveEdges}
          nodeTypes={nodeTypesConfig}
          edgeTypes={edgeTypes}
          onNodesChange={flow.onNodesChange}
          onEdgesChange={flow.onEdgesChange}
          onConnect={readOnly ? undefined : flow.onConnect}
          onNodeClick={flow.onNodeClick}
          onEdgeClick={readOnly ? undefined : flow.onEdgeClick}
          onNodeContextMenu={readOnly ? undefined : flow.onNodeContextMenu}
          onPaneClick={handlePaneClick}
          onSelectionChange={flow.onSelectionChange}
          onSelectionEnd={clearSelectionRect}
          onSelectionContextMenu={readOnly ? undefined : flow.onSelectionContextMenu}
          onNodeMouseEnter={flow.onNodeMouseEnter}
          onNodeMouseLeave={flow.onNodeMouseLeave}
          onPaneContextMenu={readOnly ? undefined : flow.onPaneContextMenu}
          isValidConnection={flow.isValidConnection}
          selectionMode={SelectionMode.Partial}
          multiSelectionKeyCode={null}
          deleteKeyCode={null}
          minZoom={MIN_ZOOM}
          maxZoom={MAX_ZOOM}
          nodesDraggable={
            !readOnly && !flow.nodesReadOnly && flow.controlMode === ControlMode.Pointer
          }
          nodesConnectable={!readOnly && !flow.nodesReadOnly}
          nodesFocusable={!flow.nodesReadOnly}
          edgesFocusable={!flow.nodesReadOnly}
          panOnDrag={readOnly || flow.controlMode === ControlMode.Hand}
          zoomOnPinch={!flow.workflowReadOnly}
          zoomOnScroll={!flow.workflowReadOnly}
          zoomOnDoubleClick={!flow.workflowReadOnly}
          selectionOnDrag={
            !readOnly && flow.controlMode === ControlMode.Pointer && !flow.workflowReadOnly
          }
          fitView
          fitViewOptions={{
            padding: 0.2,
            minZoom: 0.25,
            maxZoom: 0.75,
          }}
          proOptions={{ hideAttribution: true }}
          className={`reactflow-wrapper ${
            flow.controlMode === ControlMode.Hand ? 'hand-mode' : 'pointer-mode'
          }`}
        >
          <Background gap={[14, 14]} size={2} color="#8585ad26" />

          <MiniMap
            className="workflow-minimap"
            position="bottom-left"
            style={{ width: 102, height: 72 }}
            maskColor="rgba(0, 25, 34, 0.72)"
          />
        </ReactFlow>
      ) : (
        <div className="flex h-full items-center justify-center text-sm text-slate-400">
          正在加载画布…
        </div>
      )}

      {edgeInsertMenu && (
        <div
          className="edge-insert-menu nodrag nopan"
          onMouseDown={(event) => event.stopPropagation()}
          onClick={(event) => event.stopPropagation()}
          style={{
            position: 'fixed',
            left: edgeInsertMenuPosition.left,
            top: edgeInsertMenuPosition.top,
            width: EDGE_INSERT_MENU_WIDTH,
            maxHeight: 520,
            padding: 8,
            background: 'var(--st-color-bg-panel)',
            border: '1px solid var(--st-color-border)',
            borderRadius: 8,
            boxShadow: '0 10px 30px rgba(0, 0, 0, 0.32)',
            transform: 'translateY(-50%)',
            zIndex: 1000,
          }}
        >
          <Input
            allowClear
            autoFocus
            className="edge-insert-search"
            prefix={<SearchOutlined style={{ color: "var(--st-color-text-muted)" }} />}
            placeholder="搜索节点"
            value={edgeInsertSearchText}
            onChange={(event) => setEdgeInsertSearchText(event.target.value)}
          />

          <div className="edge-insert-divider" />

          <div style={{ maxHeight: 456, overflowY: 'auto' }}>
            {edgeInsertMenuNodes.map((nodeConfig) => (
              <div
                key={nodeConfig.componentType}
                className="edge-insert-node-item"
                onClick={() => handleInsertNodeFromMenu(nodeConfig)}
                onMouseEnter={(event) => {
                  setHoveredInsertNode({
                    nodeConfig,
                    itemRect: event.currentTarget.getBoundingClientRect(),
                  });
                }}
                onMouseLeave={() => setHoveredInsertNode(null)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  height: 32,
                  padding: '0 8px',
                  borderRadius: 6,
                  cursor: 'pointer',
                }}
              >
                <div className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-[color:var(--st-color-divider)] bg-[color:var(--st-color-bg-control)] text-[color:var(--st-color-accent)]">
                  {insertNodeIconMap[nodeConfig.componentType]}
                </div>
                <div
                  className="truncate text-[14px] leading-[20px] text-[color:var(--st-color-text-primary)]"
                  style={{ minWidth: 0 }}
                >
                  {nodeConfig.label}
                </div>
              </div>
            ))}

            {edgeInsertMenuNodes.length === 0 && (
              <div
                style={{
                  padding: '16px 0',
                  textAlign: 'center',
                  color: "var(--st-color-text-muted)",
                  fontSize: 14,
                }}
              >
                暂无匹配节点
              </div>
            )}
          </div>
        </div>
      )}

      {hoveredInsertNode && (
        <div
          className="edge-insert-info-card nodrag nopan"
          style={{
            position: 'fixed',
            left: edgeInsertInfoCardPosition.left,
            top: edgeInsertInfoCardPosition.top,
            width: EDGE_INSERT_INFO_CARD_WIDTH,
            transform: 'translateY(-50%)',
            zIndex: 1001,
          }}
        >
          <div className="edge-insert-info-icon">
            {insertNodeIconMap[hoveredInsertNode.nodeConfig.componentType]}
          </div>
          <div className="edge-insert-info-title">
            {hoveredInsertNode.nodeConfig.label}
          </div>
          <div className="edge-insert-info-desc">
            {hoveredInsertNode.nodeConfig.description}
          </div>
        </div>
      )}

      <Dropdown
        popupRender={() => flow.renderContextMenu()}
        open={flow.menuVisible}
        onOpenChange={flow.closeContextMenu}
        trigger={['contextMenu']}
      >
        <div
          style={{
            position: 'fixed',
            left: flow.menuPosition.x,
            top: flow.menuPosition.y,
            width: '1px',
            height: '1px',
          }}
        />
      </Dropdown>

      {flow.drawerVisible && (readOnly ? (
        <SavedNodePanel node={flow.selectedNode} onClose={flow.onCloseDrawer} />
      ) : (
        <WorkflowPanel
          selectedNode={flow.selectedNode}
          onClose={flow.onCloseDrawer}
          onNodeDataChange={flow.handleNodeDataChange}
          getDirectUpstreamSchema={flow.getDirectUpstreamSchema}
          getFieldMapperLinkedNodeIds={flow.getFieldMapperLinkedNodeIds}
          refreshNodeSchema={flow.refreshNodeSchema}
          refreshDownstreamSchemas={flow.refreshDownstreamSchemas}
          syncTransformPluginConfig={flow.syncTransformPluginConfig}
          scheduleConfig={scheduleConfig}
          isIncremental={isIncremental}
          jobDefinitionId={jobDefinitionId}
          sourceDataSourceId={String(
            sourceNode?.data?.config?.dataSourceId || ''
          )}
          sourceDbType={String(sourceNode?.data?.dbType || sourceNode?.data?.config?.dbType || '')}
        />
      ))}
    </div>
  );
}
