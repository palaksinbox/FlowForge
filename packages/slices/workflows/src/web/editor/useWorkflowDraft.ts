import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { addEdge, useEdgesState, useNodesState, type Connection, type Edge, type XYPosition } from '@xyflow/react';
import { CATALOG, normalizeGraph, type Graph, type NodeType } from '@flowforge/engine';
import { useSaveWorkflow, useWorkflow } from '../workflows.queries';
import { canConnect, edgeFor, fromCanvas, nextId, nodesNamedIn, toCanvas, type CanvasNode } from './graph-mapping';

const STARTER: Graph = {
  nodes: [
    { id: 'manual1', type: 'manual', config: {}, pos: { x: 80, y: 160 } },
    { id: 'transform1', type: 'transform', config: { template: 'Hello {{trigger.name}}' }, pos: { x: 380, y: 160 } },
  ],
  edges: [{ from: 'manual1', to: 'transform1' }],
};
const NEW_NAME = 'Untitled workflow';

const snapshot = (name: string, nodes: CanvasNode[], edges: Edge[]) => JSON.stringify({ name, graph: fromCanvas(nodes, edges) });

/**
 * The editor's working copy of a workflow: canvas state, name, unsaved-change tracking, and save.
 * `workflowId` is null for a workflow that has not been saved yet.
 */
export function useWorkflowDraft(workflowId: string | null) {
  const query = useWorkflow(workflowId);
  const saveMutation = useSaveWorkflow();

  const [nodes, setNodes, onNodesChange] = useNodesState<CanvasNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [name, setName] = useState(NEW_NAME);
  const [savedSnapshot, setSavedSnapshot] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const loadedId = useRef<string | null | undefined>(undefined);

  // Load the draft once per workflow (a new workflow starts from a small example).
  useEffect(() => {
    if (loadedId.current === workflowId) return;
    if (workflowId === null) {
      const canvas = toCanvas(STARTER);
      setNodes(canvas.nodes);
      setEdges(canvas.edges);
      setName(NEW_NAME);
      setSavedSnapshot(null);
      loadedId.current = null;
    } else if (query.data) {
      const canvas = toCanvas(query.data.graph);
      setNodes(canvas.nodes);
      setEdges(canvas.edges);
      setName(query.data.name);
      setSavedSnapshot(snapshot(query.data.name, canvas.nodes, canvas.edges));
      loadedId.current = workflowId;
    }
  }, [workflowId, query.data, setNodes, setEdges]);

  const current = useMemo(() => snapshot(name, nodes, edges), [name, nodes, edges]);
  const dirty = savedSnapshot === null || current !== savedSnapshot;

  // Back to the saved version (for example after undoing a bad edit): an old save error no longer applies.
  useEffect(() => {
    if (dirty) return;
    setError(null);
    setNodes((ns) => (ns.some((n) => n.data.flagged) ? ns.map((n) => ({ ...n, data: { ...n.data, flagged: false } })) : ns));
  }, [dirty, setNodes]);

  const flag = useCallback(
    (message: string) => {
      const bad = new Set(nodesNamedIn(message, nodes.map((n) => n.id)));
      setNodes((ns) => ns.map((n) => (!!n.data.flagged === bad.has(n.id) ? n : { ...n, data: { ...n.data, flagged: bad.has(n.id) } })));
    },
    [nodes, setNodes],
  );

  /** Validates with the server's rules first, for instant feedback. Returns the saved id, or null on failure. */
  const save = useCallback(async (): Promise<string | null> => {
    setError(null);
    const graph = fromCanvas(nodes, edges);
    try {
      normalizeGraph(graph);
    } catch (e) {
      const message = (e as Error).message;
      setError(message);
      flag(message);
      return null;
    }
    try {
      const saved = await saveMutation.mutateAsync({ id: workflowId, name: name.trim() || NEW_NAME, graph });
      loadedId.current = saved.id; // the route will change to this id; do not reload the draft
      setSavedSnapshot(snapshot(saved.name, nodes, edges));
      setName(saved.name);
      flag('');
      return saved.id;
    } catch (e) {
      const message = (e as Error).message;
      setError(message);
      flag(message);
      return null;
    }
  }, [nodes, edges, name, workflowId, saveMutation, flag]);

  /** Saves only when needed. Used before starting a run. */
  const ensureSaved = useCallback(async () => (dirty || !workflowId ? save() : workflowId), [dirty, workflowId, save]);

  const addNode = useCallback(
    (type: NodeType, position?: XYPosition): string => {
      const id = nextId(type, nodes.map((n) => n.id));
      const fallback = { x: 120 + (nodes.length % 4) * 40, y: 80 + (nodes.length % 6) * 50 };
      setNodes((ns) => [...ns, { id, type: 'flow', position: position ?? fallback, data: { type, config: { ...CATALOG[type].defaults } } }]);
      return id;
    },
    [nodes, setNodes],
  );

  const updateNode = useCallback(
    (id: string, patch: { label?: string; config?: Record<string, unknown> }) =>
      setNodes((ns) => ns.map((n) => (n.id === id ? { ...n, data: { ...n.data, ...patch, flagged: false } } : n))),
    [setNodes],
  );

  const removeNode = useCallback(
    (id: string) => {
      setNodes((ns) => ns.filter((n) => n.id !== id));
      setEdges((es) => es.filter((e) => e.source !== id && e.target !== id));
    },
    [setNodes, setEdges],
  );

  const isValidConnection = useCallback((c: Connection | Edge) => canConnect(nodes, edges, c), [nodes, edges]);

  const connect = useCallback(
    (c: Connection) => {
      const branch = c.sourceHandle === 'true' || c.sourceHandle === 'false' ? c.sourceHandle : undefined;
      setEdges((es) => addEdge(edgeFor(c.source, c.target, branch), es));
    },
    [setEdges],
  );

  return {
    loading: workflowId !== null && query.isPending,
    loadError: query.error?.message ?? null,
    name,
    setName,
    nodes,
    edges,
    onNodesChange,
    onEdgesChange,
    isValidConnection,
    connect,
    addNode,
    updateNode,
    removeNode,
    dirty,
    saving: saveMutation.isPending,
    error,
    clearError: () => setError(null),
    save,
    ensureSaved,
  };
}

export type WorkflowDraft = ReturnType<typeof useWorkflowDraft>;
