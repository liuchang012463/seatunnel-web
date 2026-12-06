import {
  Background,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useNodesState,
  type Edge,
  type Node,
} from 'reactflow';
import { useCallback, useEffect, useMemo, useRef, type ReactNode } from 'react';
import CanvasToolbar from '@/pages/common/workflow/CanvasToolbar';
import { useNodeCanvasControls, type NodePositionMap } from '@/pages/common/workflow/useNodeCanvasControls';
import CustomEdge from '@/pages/batch-link-up/workflow/edge';
import CustomNode from '@/pages/batch-link-up/workflow/nodes';
import PanelShell from '@/pages/batch-link-up/workflow/panel/components/PanelShell';
import 'reactflow/dist/style.css';

export type OfflineImportConfigNode = 'source' | 'sink';
type OfflineImportConfigPresentation = 'split' | 'graph' | 'inspector' | 'interactive';

interface OfflineImportConfigCanvasProps {
  presentation?: OfflineImportConfigPresentation;
  activeNode: OfflineImportConfigNode | null;
  onActiveNodeChange: (node: OfflineImportConfigNode | null) => void;
  sourceTitle: string;
  sourceSummary: string;
  sinkTitle: string;
  sinkSummary: string;
  sinkDbType: string;
  sourceConfig?: ReactNode;
  sinkConfig?: ReactNode;
}

const nodeTypes = { custom: CustomNode };
const edgeTypes = { custom: CustomEdge };
const DEFAULT_NODE_POSITIONS: NodePositionMap = {
  source: { x: 120, y: 210 },
  sink: { x: 500, y: 210 },
};

const OfflineImportGraphInner: React.FC<Pick<
  OfflineImportConfigCanvasProps,
  'activeNode' | 'onActiveNodeChange' | 'sourceTitle' | 'sourceSummary' | 'sinkTitle' | 'sinkSummary' | 'sinkDbType'
>> = ({
  activeNode,
  onActiveNodeChange,
  sourceTitle,
  sourceSummary,
  sinkTitle,
  sinkSummary,
  sinkDbType,
}) => {
  // 通过 useNodesState 保留 ReactFlow 测量出的节点宽高，否则受控 nodes 缺少尺寸会保持 visibility: hidden。
  const [nodes, setNodes, onNodesChange] = useNodesState<any>([
    {
      id: 'source',
      type: 'custom',
      position: DEFAULT_NODE_POSITIONS.source,
      selected: activeNode === 'source',
      data: {
        nodeType: 'source',
        sourceMode: 'FILE_RESOURCE',
        title: sourceTitle,
        description: sourceSummary,
        dbType: 'FILE_RESOURCE',
        config: { sourceMode: 'FILE_RESOURCE' },
      },
    },
    {
      id: 'sink',
      type: 'custom',
      position: DEFAULT_NODE_POSITIONS.sink,
      selected: activeNode === 'sink',
      data: {
        nodeType: 'sink',
        title: sinkTitle,
        description: sinkSummary,
        dbType: sinkDbType,
        config: { targetMode: 'database' },
      },
    },
  ]);

  useEffect(() => {
    setNodes((prev) => {
      let changed = false;
      const next = prev.map((node) => {
        if (node.id === 'source') {
          const nextSelected = activeNode === 'source';
          if (
            node.selected === nextSelected &&
            node.data?.title === sourceTitle &&
            node.data?.description === sourceSummary
          ) {
            return node;
          }
          changed = true;
          return {
            ...node,
            selected: nextSelected,
            data: {
              ...node.data,
              title: sourceTitle,
              description: sourceSummary,
            },
          };
        }
        if (node.id === 'sink') {
          const nextSelected = activeNode === 'sink';
          if (
            node.selected === nextSelected &&
            node.data?.title === sinkTitle &&
            node.data?.description === sinkSummary &&
            node.data?.dbType === sinkDbType
          ) {
            return node;
          }
          changed = true;
          return {
            ...node,
            selected: nextSelected,
            data: {
              ...node.data,
              title: sinkTitle,
              description: sinkSummary,
              dbType: sinkDbType,
            },
          };
        }
        return node;
      });
      return changed ? next : prev;
    });
  }, [activeNode, setNodes, sinkDbType, sinkSummary, sinkTitle, sourceSummary, sourceTitle]);

  const nodesRef = useRef<Node[]>(nodes);
  nodesRef.current = nodes;

  const edges = useMemo<Edge[]>(() => [{
    id: 'source-sink',
    source: 'source',
    target: 'sink',
    type: 'custom',
    data: {},
  }], []);

  const applyPositions = useCallback((nextPositions: NodePositionMap) => {
    setNodes((prev) =>
      prev.map((node) =>
        nextPositions[node.id] ? { ...node, position: nextPositions[node.id] } : node,
      ),
    );
  }, [setNodes]);

  const controls = useNodeCanvasControls({
    defaultPositions: DEFAULT_NODE_POSITIONS,
    getNodes: () => nodesRef.current,
    applyPositions,
  });

  useEffect(() => {
    const timer = window.setTimeout(() => controls.fitWorkflowView(), 80);
    return () => window.clearTimeout(timer);
    // 仅在首次挂载时自适应视口，保留用户拖拽后的视图与节点位置。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      className="offline-import-config-canvas__graph relative h-full w-full"
      aria-label="导入任务画布"
      style={{ cursor: controls.controlMode === 'hand' ? 'grab' : 'default' }}
    >
      <CanvasToolbar
        canDeleteEdge={false}
        canRedo={controls.canRedo}
        canUndo={controls.canUndo}
        controlMode={controls.controlMode}
        onAutoLayout={controls.autoLayout}
        onControlModeChange={controls.setControlMode}
        onDeleteEdge={() => {}}
        onFitView={controls.fitWorkflowView}
        onRedo={controls.redo}
        onUndo={controls.undo}
      />
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onNodeDragStart={controls.recordDragStart}
        onNodeDragStop={controls.commitDragEnd}
        onNodeClick={(_, node) => {
          if (node.id === 'source' || node.id === 'sink') onActiveNodeChange(node.id);
        }}
        nodesDraggable={controls.controlMode === 'pointer'}
        nodesConnectable={false}
        nodesFocusable
        edgesFocusable={false}
        elementsSelectable
        panOnDrag={controls.controlMode === 'hand'}
        deleteKeyCode={null}
        fitView
        fitViewOptions={{ padding: 0.3, minZoom: 0.35, maxZoom: 0.85 }}
        minZoom={0.25}
        maxZoom={1}
        proOptions={{ hideAttribution: true }}
        className={`offline-import-config-canvas__flow reactflow-wrapper ${
          controls.controlMode === 'hand' ? 'hand-mode' : 'pointer-mode'
        }`}
      >
        <Background gap={14} size={2} color="var(--st-color-divider)" />
        <MiniMap
          className="workflow-minimap"
          position="bottom-left"
          style={{ width: 102, height: 72 }}
          maskColor="rgba(0, 25, 34, 0.72)"
        />
      </ReactFlow>
    </div>
  );
};

/** 离线导入任务与在线同步共用 CanvasToolbar 与节点拖拽机制。 */
const OfflineImportConfigCanvas: React.FC<OfflineImportConfigCanvasProps> = ({
  presentation = 'split',
  activeNode,
  onActiveNodeChange,
  sourceTitle,
  sourceSummary,
  sinkTitle,
  sinkSummary,
  sinkDbType,
  sourceConfig,
  sinkConfig,
}) => {
  const graph = (
    <ReactFlowProvider>
      <OfflineImportGraphInner
        activeNode={activeNode}
        onActiveNodeChange={onActiveNodeChange}
        sourceTitle={sourceTitle}
        sourceSummary={sourceSummary}
        sinkTitle={sinkTitle}
        sinkSummary={sinkSummary}
        sinkDbType={sinkDbType}
      />
    </ReactFlowProvider>
  );

  const nodePanel = activeNode ? (
    <PanelShell
      eyebrow={activeNode === 'source' ? 'Source Config' : 'Sink Config'}
      title={activeNode === 'source' ? '来源配置' : '目标配置'}
      badge={activeNode === 'source' ? '输入节点' : '输出节点'}
      desc={activeNode === 'source' ? '选择导入文件并配置解析参数。' : '选择目标数据源和 Schema。'}
      heroTitle={activeNode === 'source' ? sourceTitle : sinkTitle}
      statusText={activeNode === 'source' ? sourceSummary : sinkSummary}
      heroTag={activeNode === 'source' ? 'SOURCE' : 'SINK'}
      dbType={activeNode === 'source' ? 'FILE_RESOURCE' : sinkDbType}
      onClose={() => onActiveNodeChange(null)}
      footer={(
        <button
          type="button"
          className="workflow-panel__btn workflow-panel__btn--ghost"
          onClick={() => onActiveNodeChange(null)}
        >
          关闭
        </button>
      )}
    >
      {activeNode === 'source' ? sourceConfig : sinkConfig}
    </PanelShell>
  ) : null;

  const inspector = (
    <aside className="offline-import-config-canvas__inspector" aria-label={activeNode === 'source' ? '来源配置' : '目标配置'}>
      <div className="offline-import-config-canvas__inspector-title">
        <span>{activeNode === 'source' ? '来源配置' : '目标配置'}</span>
      </div>
      <div className="offline-import-config-canvas__inspector-body">
        {activeNode === 'source' ? sourceConfig : sinkConfig}
      </div>
    </aside>
  );

  if (presentation === 'graph') return graph;
  if (presentation === 'interactive') {
    return <div className="offline-import-config-canvas offline-import-config-canvas--interactive">{graph}{nodePanel}</div>;
  }
  if (presentation === 'inspector') return inspector;

  return <div className="offline-import-config-canvas">{graph}{inspector}</div>;
};

export default OfflineImportConfigCanvas;
