"use client";

import { useState } from "react";
import { AlertTriangle, ArrowRight, GitBranch, Network, RotateCcw } from "lucide-react";
import { blastRadius, buildCrossRepoGraph, findDependencyPath } from "@/lib/graph/cross-repo-graph";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

const EXAMPLE = JSON.stringify({ repositories: [
  { id: "mobile", service: "Mobile app", tenant: "acme", dependsOn: ["auth", "checkout"] },
  { id: "checkout", service: "Checkout API", tenant: "acme", dependsOn: ["auth", "payments"] },
  { id: "auth", service: "Identity", tenant: "acme", dependsOn: [] },
  { id: "payments", service: "Payments", tenant: "acme", dependsOn: ["ledger"] },
  { id: "ledger", service: "Ledger", tenant: "acme", dependsOn: [] }
] }, null, 2);

export function DependencyExplorer() {
  const [manifestText, setManifestText] = useState(EXAMPLE);
  const [tenant, setTenant] = useState("acme");
  const [from, setFrom] = useState("checkout");
  const [to, setTo] = useState("ledger");
  let graph = null;
  let parseError = "";
  try { graph = buildCrossRepoGraph(JSON.parse(manifestText), tenant || undefined); }
  catch (error) { parseError = error instanceof Error ? error.message : "Invalid manifest"; }
  const nodes = graph?.nodes ?? [];
  const activeFrom = nodes.some((node) => node.id === from) ? from : nodes[0]?.id ?? "";
  const activeTo = nodes.some((node) => node.id === to) ? to : nodes.at(-1)?.id ?? "";
  const path = graph && activeFrom && activeTo ? findDependencyPath(graph, activeFrom, activeTo) : null;
  const affected = graph && activeFrom ? blastRadius(graph, activeFrom) : [];

  return (
    <div className="grid gap-4 lg:grid-cols-[360px_minmax(0,1fr)]">
      <aside className="panel rounded-lg p-3">
        <div className="flex items-center justify-between"><h2 className="text-[11px] font-medium text-ink">Dependency manifest</h2><Button variant="ghost" size="sm" onClick={() => setManifestText(EXAMPLE)}><RotateCcw /> Reset</Button></div>
        <textarea aria-label="Dependency manifest" value={manifestText} onChange={(event) => setManifestText(event.target.value)} rows={18} className="mono mt-2 w-full resize-y rounded border border-line bg-[#080b0f] p-2 text-[9px] leading-4 text-muted focus:border-line-strong focus:outline-none" />
        <label className="mt-2 block text-[9px] uppercase tracking-[0.08em] text-faint">Tenant filter<input value={tenant} onChange={(event) => setTenant(event.target.value)} className="mt-1 h-8 w-full rounded border border-line bg-[#080b0f] px-2 text-[10px] text-ink focus:border-line-strong focus:outline-none" /></label>
        {parseError && <div role="alert" className="mt-2 flex items-start gap-1.5 rounded border border-red/25 bg-red/[0.05] p-2 text-[9px] text-red"><AlertTriangle className="mt-0.5 size-3 shrink-0" /> {parseError}</div>}
      </aside>
      <section aria-label="Dependency graph results" className="space-y-4">
        <section className="panel rounded-lg p-4">
          <div className="flex flex-wrap items-center justify-between gap-2"><div className="flex items-center gap-2"><Network className="size-4 text-cyan" /><h2 className="text-[13px] font-medium text-ink">Cross-repository graph</h2><Badge variant="outline">{nodes.length} nodes · {graph?.edges.length ?? 0} edges</Badge></div>{graph && graph.cycles.length > 0 && <Badge variant="amber">{graph.cycles.length} cycles</Badge>}</div>
          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {nodes.map((node) => <div key={node.id} className="rounded border border-line bg-[#0a0d12] p-2"><div className="flex items-center justify-between"><span className="mono text-[9px] text-amber">{node.id}</span><span className="mono text-[8px] text-faint">{node.tenant}</span></div><div className="mt-1 text-[10px] text-muted">{node.service}</div><div className="mono mt-1 truncate text-[8px] text-faint">{graph?.edges.filter((edge) => edge.from === node.id).map((edge) => edge.to).join(", ") || "no dependencies"}</div></div>)}
          </div>
        </section>
        <div className="grid gap-4 md:grid-cols-2">
          <section className="panel rounded-lg p-4">
            <h3 className="flex items-center gap-2 text-[11px] font-medium text-ink"><GitBranch className="size-3.5 text-green" /> Dependency path</h3>
            <div className="mt-2 flex gap-2"><select aria-label="Path from" value={activeFrom} onChange={(event) => setFrom(event.target.value)} className="h-8 min-w-0 flex-1 rounded border border-line bg-[#080b0f] px-2 text-[10px] text-muted">{nodes.map((node) => <option key={node.id} value={node.id}>{node.id}</option>)}</select><ArrowRight className="mt-2 size-3 text-faint" /><select aria-label="Path to" value={activeTo} onChange={(event) => setTo(event.target.value)} className="h-8 min-w-0 flex-1 rounded border border-line bg-[#080b0f] px-2 text-[10px] text-muted">{nodes.map((node) => <option key={node.id} value={node.id}>{node.id}</option>)}</select></div>
            <div className="mt-3 flex flex-wrap items-center gap-1.5">{path ? path.map((id, index) => <span key={id} className="flex items-center gap-1.5"><span className="mono rounded border border-green/25 bg-green/[0.05] px-1.5 py-1 text-[9px] text-green">{id}</span>{index < path.length - 1 && <ArrowRight className="size-3 text-faint" />}</span>) : <span className="text-[10px] text-faint">No dependency path between these services.</span>}</div>
          </section>
          <section className="panel rounded-lg p-4">
            <h3 className="text-[11px] font-medium text-ink">Reverse blast radius</h3>
            <p className="mt-1 text-[9px] text-faint">Repositories that depend on {activeFrom || "the selected service"} directly or transitively.</p>
            <div className="mt-3 flex flex-wrap gap-1.5">{affected.length > 0 ? affected.map((id) => <Badge key={id} variant="red">{id}</Badge>) : <span className="text-[10px] text-faint">Nothing depends on this service.</span>}</div>
          </section>
        </div>
        {graph && graph.cycles.length > 0 && <section className="rounded border border-amber/25 bg-amber/[0.04] p-3 text-[10px] text-amber"><div className="flex items-center gap-1.5 font-medium"><AlertTriangle className="size-3" /> Dependency cycles</div><div className="mono mt-1 text-[9px]">{graph.cycles.map((cycle) => cycle.join(" → ")).join(" · ")}</div></section>}
      </section>
    </div>
  );
}
