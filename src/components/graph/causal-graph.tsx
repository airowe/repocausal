"use client";

import { useMemo } from "react";
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps
} from "@xyflow/react";
import { AlertTriangle, Bug, CheckCircle2, FileCode2, GitBranch, Wrench } from "lucide-react";
import type { CausalNode } from "@/lib/contracts";
import { cn } from "@/lib/utils";

interface CausalGraphProps {
  nodes: CausalNode[];
  edges: Array<{ id: string; source: string; target: string; relation: string; rationale: string }>;
  selectedNodeId?: string | null;
  onSelectNode?: (node: CausalNode) => void;
  revealCount?: number;
  className?: string;
}

type CausalNodeData = {
  node: CausalNode;
  selected: boolean;
  onSelect: () => void;
};

type CausalFlowNode = Node<CausalNodeData, "causal">;

export function CausalGraph({ nodes, edges, selectedNodeId, onSelectNode, revealCount, className }: CausalGraphProps) {
  const visibleNodes = revealCount === undefined ? nodes : nodes.slice(0, revealCount);
  const visibleIds = new Set(visibleNodes.map((node) => node.id));
  const positions = useMemo(() => layoutNodes(nodes, edges), [nodes, edges]);

  const flowNodes: CausalFlowNode[] = nodes.map((node, index) => ({
    id: node.id,
    type: "causal",
    position: positions.get(node.id) ?? { x: index * 260, y: 0 },
    data: { node, selected: node.id === selectedNodeId, onSelect: () => onSelectNode?.(node) },
    style: { opacity: visibleIds.has(node.id) ? 1 : 0, transition: "opacity 360ms", pointerEvents: visibleIds.has(node.id) ? "auto" : "none" },
    focusable: visibleIds.has(node.id),
    draggable: false
  }));
  const flowEdges: Edge[] = edges
    .filter((edge) => visibleIds.has(edge.source) && visibleIds.has(edge.target))
    .map((edge) => ({
      id: edge.id,
      source: edge.source,
      target: edge.target,
      animated: edge.relation === "causes",
      label: edge.relation === "repairs" ? "repairs" : undefined,
      style: edgeStyle(edge.relation),
      markerEnd: { type: MarkerType.ArrowClosed, color: edgeStyle(edge.relation).stroke },
      labelStyle: { fill: "#8b95a7", fontSize: 10, fontFamily: "var(--font-mono)" },
      labelBgStyle: { fill: "#0b0e13" }
    }));

  return (
    <div className={cn("h-full min-h-[260px] w-full overflow-hidden rounded-md border border-line bg-panel", className)}>
      <ReactFlow
        key={nodes.map(node => node.id).join(":")}
        nodes={flowNodes}
        edges={flowEdges}
        nodeTypes={{ causal: CausalNodeCard }}
        fitView
        fitViewOptions={{ padding: "6%" }}
        minZoom={0.25}
        maxZoom={1.6}
        onNodeClick={(_, node) => {
          const causal = (node.data as CausalNodeData).node;
          onSelectNode?.(causal);
        }}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable
      >
        <Background color="#222934" gap={22} size={1} />
        <Controls showInteractive={false} position="bottom-left" />
        <MiniMap
          position="bottom-right"
          nodeColor={(node) => kindColor((node.data as CausalNodeData).node.kind)}
          maskColor="rgba(7,9,12,0.72)"
          pannable
          zoomable
        />
      </ReactFlow>
    </div>
  );
}

function CausalNodeCard({ data }: NodeProps<CausalFlowNode>) {
  const { node, selected, onSelect } = data;
  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={`Open causal node: ${node.label}`}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onSelect();
        }
      }}
      className={cn(
        "w-[230px] rounded-lg border bg-[#0d1117] p-3 shadow-[0_8px_24px_rgba(0,0,0,0.28)] transition",
        selected ? "border-amber/70 ring-1 ring-amber/20" : "border-line hover:border-line-strong"
      )}
    >
      <Handle type="target" position={Position.Left} className="!size-1.5 !border-0 !bg-faint" />
      <Handle type="source" position={Position.Right} className="!size-1.5 !border-0 !bg-faint" />
      <div className="flex items-start gap-2">
        <span className={cn("mt-0.5 flex size-6 shrink-0 items-center justify-center rounded border", kindBadge(node.kind))}>
          <NodeIcon kind={node.kind} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] uppercase tracking-[0.1em] text-faint">{node.kind.replace("-", " ")}</span>
            <span className="mono text-[9px] text-faint">{Math.round(node.confidence * 100)}%</span>
          </div>
          <p className="mt-1 text-[12px] font-medium leading-4 text-ink">{node.label}</p>
        </div>
      </div>
      <p className="mt-2 line-clamp-3 text-[11px] leading-4 text-muted">{node.summary}</p>
      {node.filePath && (
        <div className="mono mt-2 flex items-center gap-1 truncate border-t border-line pt-2 text-[9px] text-faint">
          <FileCode2 className="size-3 shrink-0" />
          <span className="truncate">{node.filePath}{node.startLine ? `:${node.startLine}` : ""}</span>
        </div>
      )}
    </div>
  );
}

function layoutNodes(nodes: CausalNode[], edges: CausalGraphProps["edges"]) {
  const ranks = new Map<string, number>();
  const pending = new Set(nodes.map(node => node.id));
  while (pending.size) {
    const ready = [...pending].filter(id => !edges.some(e => e.target === id && pending.has(e.source)));
    // A cycle has no first node. Break it in stable input order for display only.
    if (!ready.length) ready.push([...pending][0]);
    for (const id of ready) {
      const parents = edges.filter(e => e.target === id).map(e => ranks.get(e.source) ?? -1);
      ranks.set(id, Math.max(-1, ...parents) + 1);
      pending.delete(id);
    }
  }
  const columns = new Map<number, string[]>();
  for (const node of nodes) {
    const rank = node.kind === "repair" && !edges.some(e => e.target === node.id || e.source === node.id)
      ? Math.max(0, ...ranks.values()) : ranks.get(node.id) ?? 0;
    columns.set(rank, [...(columns.get(rank) ?? []), node.id]);
  }
  const positions = new Map<string, { x: number; y: number }>();
  columns.forEach((ids, rank) => ids.forEach((id, i) => {
    positions.set(id, { x: rank * 296, y: (i - (ids.length - 1) / 2) * 216 });
  }));
  return positions;
}

function NodeIcon({ kind }: { kind: CausalNode["kind"] }) {
  if (kind === "symptom") return <Bug className="size-3.5" />;
  if (kind === "root-cause") return <AlertTriangle className="size-3.5" />;
  if (kind === "repair") return <Wrench className="size-3.5" />;
  if (kind === "evidence") return <FileCode2 className="size-3.5" />;
  if (kind === "contributor") return <GitBranch className="size-3.5" />;
  return <CheckCircle2 className="size-3.5" />;
}

function kindBadge(kind: CausalNode["kind"]): string {
  if (kind === "root-cause") return "border-red/30 bg-red/10 text-red";
  if (kind === "repair") return "border-green/30 bg-green/10 text-green";
  if (kind === "symptom") return "border-cyan/30 bg-cyan/10 text-cyan";
  return "border-amber/25 bg-amber/10 text-amber";
}

function kindColor(kind: CausalNode["kind"]): string {
  if (kind === "root-cause") return "#df7d7d";
  if (kind === "repair") return "#72c99a";
  if (kind === "symptom") return "#69b7d6";
  return "#d9ad63";
}

function edgeStyle(relation: string): { stroke: string; strokeWidth: number; strokeDasharray?: string } {
  if (relation === "contradicts") return { stroke: "#df7d7d", strokeWidth: 1.4, strokeDasharray: "4 4" };
  if (relation === "repairs") return { stroke: "#72c99a", strokeWidth: 1.4 };
  if (relation === "correlates") return { stroke: "#69b7d6", strokeWidth: 1.1, strokeDasharray: "3 4" };
  return { stroke: "#6f7888", strokeWidth: 1.2 };
}
