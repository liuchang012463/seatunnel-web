import { useCallback, useRef, useState } from 'react';
import { type Node, useReactFlow } from 'reactflow';

export type NodePositionMap = Record<string, { x: number; y: number }>;

interface UseNodeCanvasControlsOptions {
  defaultPositions: NodePositionMap;
  getNodes: () => Node[];
  applyPositions: (positions: NodePositionMap) => void;
}

const snapshotPositions = (nodes: Node[]): NodePositionMap =>
  Object.fromEntries(
    nodes.map((node) => [
      node.id,
      { x: node.position?.x ?? 0, y: node.position?.y ?? 0 },
    ]),
  );

const positionsEqual = (a: NodePositionMap, b: NodePositionMap) => {
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  return keysA.every(
    (key) => a[key]?.x === b[key]?.x && a[key]?.y === b[key]?.y,
  );
};

/** 复用工作流画布的模式切换、位置撤销/重做、自动布局与自适应视野逻辑。 */
export function useNodeCanvasControls({
  defaultPositions,
  getNodes,
  applyPositions,
}: UseNodeCanvasControlsOptions) {
  const { fitView } = useReactFlow();
  const [controlMode, setControlMode] = useState<'hand' | 'pointer'>('pointer');
  const [history, setHistory] = useState<{
    past: NodePositionMap[];
    future: NodePositionMap[];
  }>({ past: [], future: [] });
  const dragStartRef = useRef<NodePositionMap | null>(null);

  const fitWorkflowView = useCallback(() => {
    fitView({ padding: 0.35, duration: 240 });
  }, [fitView]);

  const recordDragStart = useCallback(() => {
    dragStartRef.current = snapshotPositions(getNodes());
  }, [getNodes]);

  const commitDragEnd = useCallback(() => {
    const start = dragStartRef.current;
    dragStartRef.current = null;
    if (!start) return;
    const current = snapshotPositions(getNodes());
    if (positionsEqual(start, current)) return;
    setHistory((prev) => ({
      past: [...prev.past.slice(-29), start],
      future: [],
    }));
  }, [getNodes]);

  const undo = useCallback(() => {
    setHistory((prev) => {
      if (prev.past.length === 0) return prev;
      const target = prev.past[prev.past.length - 1];
      const current = snapshotPositions(getNodes());
      applyPositions(target);
      return {
        past: prev.past.slice(0, -1),
        future: [current, ...prev.future.slice(0, 29)],
      };
    });
  }, [applyPositions, getNodes]);

  const redo = useCallback(() => {
    setHistory((prev) => {
      if (prev.future.length === 0) return prev;
      const [target, ...rest] = prev.future;
      const current = snapshotPositions(getNodes());
      applyPositions(target);
      return {
        past: [...prev.past.slice(-29), current],
        future: rest,
      };
    });
  }, [applyPositions, getNodes]);

  const autoLayout = useCallback(() => {
    const current = snapshotPositions(getNodes());
    if (!positionsEqual(current, defaultPositions)) {
      setHistory((prev) => ({
        past: [...prev.past.slice(-29), current],
        future: [],
      }));
      applyPositions(defaultPositions);
    }
    window.requestAnimationFrame(() => fitWorkflowView());
  }, [applyPositions, defaultPositions, fitWorkflowView, getNodes]);

  return {
    controlMode,
    setControlMode,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    recordDragStart,
    commitDragEnd,
    undo,
    redo,
    autoLayout,
    fitWorkflowView,
  };
}
