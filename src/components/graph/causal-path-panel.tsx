import { useMemo } from "react";
import { ArrowRight, GitBranch, Route } from "lucide-react";
import type { CausalEdge, CausalNode } from "@/lib/contracts";
import { buildCausalPaths } from "@/lib/analysis/comparison-insights";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export function CausalPathPanel({
  nodes,
  edges,
  selectedNodeId,
  onSelectNode
}: {
  nodes: CausalNode[];
  edges: CausalEdge[];
  selectedNodeId?: string | null;
  onSelectNode?: (node: CausalNode) => void;
}) {
  const paths = useMemo(() => buildCausalPaths(nodes, edges), [edges, nodes]);
  const nodeById = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes]);
  const edgeById = useMemo(() => new Map(edges.map((edge) => [edge.id, edge])), [edges]);
  return (
    <aside className="panel flex min-h-0 flex-col overflow-hidden rounded-md" aria-label="Causal paths">
      <div className="flex items-center justify-between border-b border-line px-3 py-2">
        <span className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.1em] text-faint"><Route className="size-3 text-cyan" /> Causal paths</span>
        <Badge variant="outline">{paths.length}</Badge>
      </div>
      <div className="min-h-0 flex-1 space-y-2 overflow-auto p-2">
        {paths.map((path, pathIndex) => (
          <section key={path.nodeIds.join(">")} className={cn("rounded border border-line bg-[#0a0d12] p-2", path.includesRootCause && "border-amber/25 bg-amber/[0.025]")}>
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1 text-[9px] font-medium text-ink"><GitBranch className="size-2.5 text-amber" /> {path.includesRootCause ? "Root-cause spine" : "Contributing path"} {pathIndex + 1}</span>
              <span className="mono text-[8px] text-faint">{Math.round(path.confidence * 100)}% chain</span>
            </div>
            <div className="mt-2">
              {path.nodeIds.map((nodeId, index) => {
                const node = nodeById.get(nodeId);
                const edge = path.edgeIds[index - 1] ? edgeById.get(path.edgeIds[index - 1]) : null;
                if (!node) return null;
                return (
                  <div key={nodeId}>
                    {edge && <div className="mono ml-3 flex items-center gap-1 py-0.5 text-[7px] uppercase tracking-[0.08em] text-faint"><ArrowRight className="size-2" /> {edge.relation}</div>}
                    <button onClick={() => onSelectNode?.(node)} className={cn("w-full rounded border border-transparent px-1.5 py-1 text-left hover:border-line hover:bg-white/[0.025]", selectedNodeId === node.id && "border-cyan/30 bg-cyan/[0.04]")}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[9px] text-muted">{node.label}</span>
                        <span className="mono shrink-0 text-[7px] text-faint">{Math.round(node.confidence * 100)}%</span>
                      </div>
                      <div className="mono mt-0.5 truncate text-[7px] text-faint">{node.kind}{node.filePath ? ` · ${node.filePath}${node.startLine ? `:${node.startLine}` : ""}` : ""}</div>
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </aside>
  );
}
