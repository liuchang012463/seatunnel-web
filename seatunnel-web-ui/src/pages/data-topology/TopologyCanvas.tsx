import type { DataExplorationTable } from '@/pages/data-source/types';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import ReactFlow, {
  Background,
  Controls,
  getNodesBounds,
  MarkerType,
  MiniMap,
  useNodesInitialized,
  useNodesState,
  useReactFlow,
  useStore,
  type Edge,
  type Node,
  type OnNodesChange,
  type XYPosition,
} from 'reactflow';
import { tableLineageRoutes, taskGroupId } from './graph';
import { topologyPositions } from './layout';
import type { FieldLink, LineageAsset, LineageLink, LineageSource, TaskSnapshot } from './service';
import { fieldHandle, tableNodeSize, taskNodeSize, taskStatusView, TopologyAssetNode, TopologyTaskNode, type FieldView } from './TopologyNodes';

const nodeTypes = { asset: TopologyAssetNode, task: TopologyTaskNode };
const tableEdgeColor = '#62a6d6';
const fieldEdgeColor = '#63c5a6';

interface Props {
  assets: LineageAsset[];
  links: LineageLink[];
  sources: LineageSource[];
  summaries: Map<string, DataExplorationTable>;
  taskSnapshots?: Map<string, TaskSnapshot>;
  taskSnapshotsLoading?: boolean;
  focusedId?: string;
  fitToCanvas: boolean;
  selectedId?: string;
  fields: Map<string, FieldView>;
  mappings: FieldLink[];
  onSelect: (id: string) => void;
  onFields: (id: string) => void;
}

type GraphBounds = { x: number; y: number; width: number; height: number };

function FitGraph({ ids, focusedId, boundsToFit }: {
  ids: string[]; focusedId?: string; boundsToFit?: GraphBounds;
}) {
  const initialized = useNodesInitialized();
  const width = useStore((state) => state.width);
  const height = useStore((state) => state.height);
  const { getNodes, setViewport } = useReactFlow();
  const fitted = useRef<{ ids: string[]; width: number; height: number; boundsToFit?: GraphBounds }>();
  useEffect(() => {
    if (!initialized || width <= 48 || height <= 48
      || (fitted.current?.ids === ids && fitted.current.width === width
        && fitted.current.height === height && fitted.current.boundsToFit === boundsToFit)) return;
    const frame = requestAnimationFrame(() => {
      const visible = new Set(ids);
      const nodes = getNodes().filter(({ id }) => visible.has(id));
      const bounds = boundsToFit ?? getNodesBounds(nodes);
      if (!bounds.width) return;
      if (boundsToFit) {
        // 保留大窗口的原始字号，仅在手动缩放前为窄画布或字段展开让出空间。
        const zoom = Math.min(1, (width - 48) / bounds.width, (height - 48) / Math.max(1, bounds.height));
        setViewport({ zoom, x: (width - bounds.width * zoom) / 2 - bounds.x * zoom, y: 24 - bounds.y * zoom });
        fitted.current = { ids, width, height, boundsToFit };
        return;
      }
      const focused = nodes.find(({ id }) => id === focusedId);
      const focusBounds = focused ? getNodesBounds([focused]) : undefined;
      const x = bounds.width <= width - 48
        ? (width - bounds.width) / 2 - bounds.x
        : focusBounds
          ? Math.min(24 - bounds.x, Math.max(
            width - 24 - bounds.x - bounds.width,
            (width - focusBounds.width) / 2 - focusBounds.x,
          ))
          : 24 - bounds.x;
      // Start at readable scale. Fit view and the minimap still expose the full layout on demand.
      setViewport({ zoom: 1, x, y: 24 - (focusBounds?.y ?? bounds.y) });
      fitted.current = { ids, width, height, boundsToFit };
    });
    return () => cancelAnimationFrame(frame);
  }, [boundsToFit, focusedId, getNodes, height, ids, initialized, setViewport, width]);
  return null;
}

function tableEdge(id: string, source: string, target: string, selected: boolean): Edge {
  const color = selected ? '#80c9f4' : tableEdgeColor;
  return {
    id, source, target, type: 'default', sourceHandle: 'out', targetHandle: 'in',
    markerEnd: { type: MarkerType.ArrowClosed, color, width: 14, height: 14 },
    style: { stroke: color, strokeWidth: selected ? 2 : 1.5 },
  };
}

export default function TopologyCanvas({
  assets, links, sources, summaries, taskSnapshots, taskSnapshotsLoading, focusedId, fitToCanvas, selectedId, fields, mappings, onSelect, onFields,
}: Props) {
  const [nodes, setNodes, changeNodes] = useNodesState([]);
  const dragged = useRef(new Map<string, XYPosition>());
  const { taskNodes, paths } = useMemo(() => tableLineageRoutes(links), [links]);
  const fitIds = useMemo(() => [
    ...assets.map(({ id }) => id),
    ...taskNodes.map(({ id }) => id),
  ], [assets, taskNodes]);

  const edges = useMemo<Edge[]>(() => [
    ...paths.map(({ id, source, target, taskId }) =>
      tableEdge(id, source, target, taskId !== undefined && taskId === selectedId)),
    ...mappings.map((mapping) => ({
      id: JSON.stringify([mapping.sourceId, mapping.fromColumn, mapping.targetId, mapping.toColumn]),
      source: mapping.sourceId,
      target: mapping.targetId,
      sourceHandle: fieldHandle(mapping.fromColumn, 'from'),
      targetHandle: fieldHandle(mapping.toColumn, 'to'),
      markerEnd: { type: MarkerType.ArrowClosed, color: fieldEdgeColor },
      style: { stroke: fieldEdgeColor, strokeWidth: 1.4 },
    })),
  ], [mappings, paths, selectedId]);

  const { positions, boundsToFit } = useMemo(() => {
    const cards = [
    ...assets.map(({ id, type }) => {
      const view = fields.get(id);
      const height = type === 'table' ? tableNodeSize.height : 58;
      const fieldHeight = view ? Math.max(1, view.rows.length + Number(Boolean(view.loading || view.failed))) * 27 : 0;
      return { id, width: tableNodeSize.width, height: height + fieldHeight };
    }),
    ...taskNodes.map(({ id, link }) => ({ id, ...taskNodeSize, offsetY: 4, tablePair: link })),
    ];
    const positions = topologyPositions(cards, paths);
    if (!fitToCanvas || !cards.length) return { positions };
    // Layout positions are ready before React Flow has measured the expanded cards.
    const bounds = cards.map(({ id, width, height }) => ({ ...positions.get(id)!, width, height }));
    const x = Math.min(...bounds.map((node) => node.x));
    const y = Math.min(...bounds.map((node) => node.y));
    return {
      positions,
      boundsToFit: {
        x, y, width: Math.max(...bounds.map((node) => node.x + node.width)) - x,
        height: Math.max(...bounds.map((node) => node.y + node.height)) - y,
      },
    };
  }, [assets, fields, fitToCanvas, paths, taskNodes]);

  useEffect(() => {
    const sourceTypes = new Map(sources.map(({ id, dbType }) => [id, dbType]));
    const assetNames = new Map(assets.map(({ id, name }) => [id, name]));
    const next: Node[] = assets.map((asset) => ({
      id: asset.id,
      type: 'asset',
      ariaLabel: asset.name,
      position: dragged.current.get(asset.id) ?? positions.get(asset.id)!,
      dragHandle: '.data-topology-node-heading',
      selected: asset.id === selectedId,
      data: {
        asset, fields: fields.get(asset.id), dbType: sourceTypes.get(asset.dataSourceId), focused: asset.id === focusedId,
        summary: summaries.get(asset.id), onFields,
      },
    }));
    for (const { id, task, link } of taskNodes) {
      const snapshot = taskSnapshots?.get(taskGroupId(task));
      next.push({
        id,
        type: 'task',
        ariaLabel: `${snapshot?.jobName || task.name || `任务 ${task.id}`}，${assetNames.get(link.sourceId)} → ${assetNames.get(link.targetId)}，${taskStatusView(task, snapshot, taskSnapshotsLoading).label}`,
        position: dragged.current.get(id) ?? positions.get(id)!,
        dragHandle: '.data-topology-node-heading',
        selected: id === selectedId,
        data: { task, snapshot, loading: taskSnapshotsLoading },
      });
    }
    setNodes(next);
  }, [assets, fields, focusedId, onFields, positions, selectedId, setNodes, sources, summaries, taskNodes, taskSnapshots, taskSnapshotsLoading]);

  const onNodesChange = useCallback<OnNodesChange>((changes) => {
    for (const change of changes) {
      if (change.type === 'position' && change.position) dragged.current.set(change.id, change.position);
    }
    changeNodes(changes);
  }, [changeNodes]);

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      proOptions={{ hideAttribution: true }}
      nodesConnectable={false}
      edgesFocusable={false}
      deleteKeyCode={null}
      multiSelectionKeyCode={null}
      selectionKeyCode={null}
      selectNodesOnDrag={false}
      zoomOnDoubleClick={false}
      minZoom={0.05}
      maxZoom={2}
      onNodesChange={onNodesChange}
      onNodeClick={(_, node) => onSelect(node.id)}
    >
      <Background color="var(--st-color-divider)" gap={20} />
      <Controls showInteractive={false} />
      <MiniMap pannable zoomable style={{ width: 126, height: 86 }}
        nodeColor="var(--st-color-line-strong)" maskColor="rgb(9 24 43 / 55%)" />
      <FitGraph ids={fitIds} focusedId={focusedId} boundsToFit={boundsToFit} />
    </ReactFlow>
  );
}
