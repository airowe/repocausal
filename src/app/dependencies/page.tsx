import Link from "next/link";
import { ArrowLeft, Network } from "lucide-react";
import { DependencyExplorer } from "@/components/graph/dependency-explorer";
import { Badge } from "@/components/ui/badge";

export default function DependenciesPage() {
  return (
    <div className="min-h-screen bg-canvas">
      <header className="flex h-12 items-center justify-between border-b border-line px-4"><div className="flex items-center gap-4"><Link href="/" className="flex items-center gap-1.5 text-[11px] text-faint hover:text-muted"><ArrowLeft className="size-3" /> Investigation</Link><span className="flex items-center gap-1.5 text-[12px] font-medium text-ink"><Network className="size-3.5" /> Dependencies</span></div><Badge variant="outline">local manifest</Badge></header>
      <main id="main-content" tabIndex={-1} className="mx-auto max-w-6xl p-5"><div className="mb-5"><h1 className="text-xl font-semibold tracking-[-0.02em] text-ink">Cross-repository causal graph</h1><p className="mt-1 max-w-2xl text-[11px] leading-5 text-muted">Paste a service dependency manifest to detect cycles, trace a path and compute reverse blast radius. Nothing leaves this browser.</p></div><DependencyExplorer /></main>
    </div>
  );
}
