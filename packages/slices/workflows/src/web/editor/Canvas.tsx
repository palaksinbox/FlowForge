import { Background, BackgroundVariant, Controls, ReactFlow, useReactFlow, type Edge, type NodeTypes } from '@xyflow/react';
import { useEffect, useMemo, type DragEvent } from 'react';
import type { NodeState, NodeType } from '@flowforge/engine';
import { FlowNode } from './FlowNode';
import type { CanvasNode } from './graph-mapping';
import type { WorkflowDraft } from './useWorkflowDraft';
import styles from './Canvas.module.css';

const nodeTypes: NodeTypes = { flow: FlowNode };
export const DRAG_TYPE = 'application/x-flowforge-node';

const EDGE_COLOR = { idle: '#b9b1ac', done: '#2f7d5b', active: '#3e6a93', unused: '#d8d2ce' };

type CanvasProps = {
  draft: WorkflowDraft;
  /** Run states per node. When set, the canvas is read-only and shows the run. */
  runStates?: Record<string, NodeState>;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
};

export function Canvas({ draft, runStates, selectedId, onSelect }: CanvasProps) {
  const { screenToFlowPosition, fitView } = useReactFlow();
  const readOnly = !!runStates;

  // The run panel changes the canvas size, so re-fit when switching between edit and runs.
  useEffect(() => {
    const timer = setTimeout(() => void fitView({ padding: 0.2, maxZoom: 1, duration: 250 }), 80);
    return () => clearTimeout(timer);
  }, [readOnly, fitView]);

  // Run status is layered on at render time, so watching a run never marks the workflow as changed.
  const nodes = useMemo<CanvasNode[]>(
    () =>
      draft.nodes.map((n) => ({
        ...n,
        selected: n.id === selectedId,
        data: runStates ? { ...n.data, run: runStates[n.id] ?? { status: 'pending', attempts: 0 } } : n.data,
      })),
    [draft.nodes, runStates, selectedId],
  );

  const edges = useMemo<Edge[]>(() => (runStates ? draft.edges.map((e) => paintEdge(e, runStates)) : draft.edges), [draft.edges, runStates]);

  function onDrop(e: DragEvent) {
    const type = e.dataTransfer.getData(DRAG_TYPE) as NodeType;
    if (!type) return;
    e.preventDefault();
    const position = screenToFlowPosition({ x: e.clientX - 118, y: e.clientY - 30 });
    onSelect(draft.addNode(type, position));
  }

  return (
    <section className={styles.canvas} aria-label="Workflow canvas" onDrop={readOnly ? undefined : onDrop} onDragOver={(e) => e.preventDefault()}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={draft.onNodesChange}
        onEdgesChange={readOnly ? undefined : draft.onEdgesChange}
        onConnect={readOnly ? undefined : draft.connect}
        isValidConnection={draft.isValidConnection}
        onNodeClick={(_, n) => onSelect(n.id)}
        onPaneClick={() => onSelect(null)}
        nodesDraggable={!readOnly}
        nodesConnectable={!readOnly}
        edgesFocusable={!readOnly}
        deleteKeyCode={readOnly ? null : ['Backspace', 'Delete']}
        defaultEdgeOptions={{ type: 'smoothstep', style: { stroke: EDGE_COLOR.idle, strokeWidth: 1.75 } }}
        fitView
        fitViewOptions={{ maxZoom: 1, padding: 0.25 }}
        minZoom={0.25}
        onlyRenderVisibleElements
        proOptions={{ hideAttribution: true }}
      >
        <Background id="minor" variant={BackgroundVariant.Lines} gap={24} color="#e6ecf2" />
        <Background id="major" variant={BackgroundVariant.Lines} gap={120} color="#d3dde8" />
        <Controls showInteractive={false} className={styles.controls} position="bottom-left" />
      </ReactFlow>
      {draft.nodes.length === 0 && !readOnly && (
        <div className={styles.emptyHint}>Drag a trigger from the left onto the canvas to start.</div>
      )}
    </section>
  );
}

/** Edge colour shows how the run flowed: green when the source finished, blue when the target is running. */
function paintEdge(e: Edge, runStates: Record<string, NodeState>): Edge {
  const source = runStates[e.source];
  const target = runStates[e.target];
  const taken = source?.status === 'succeeded' && (!e.sourceHandle || (source.output as { result?: boolean })?.result === (e.sourceHandle === 'true'));
  const color = target?.status === 'running' && taken ? EDGE_COLOR.active : taken ? EDGE_COLOR.done : source?.status === 'succeeded' ? EDGE_COLOR.unused : EDGE_COLOR.idle;
  return { ...e, animated: taken && target?.status === 'running', style: { stroke: color, strokeWidth: taken ? 2.25 : 1.75 } };
}
