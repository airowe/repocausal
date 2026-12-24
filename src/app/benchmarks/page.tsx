import Link from "next/link";
import { ArrowLeft, BarChart3, Github, ScanSearch } from "lucide-react";
import { loadBenchmarkReport } from "@/lib/demo/load-demo-data";
import { BenchmarkComparison } from "@/components/workspace/benchmark-comparison";
import { Badge } from "@/components/ui/badge";

export const dynamic = "force-dynamic";

export default async function BenchmarksPage() {
  const benchmarkReport = await loadBenchmarkReport();
  return (
    <div className="min-h-screen bg-canvas">
      <header className="flex h-12 items-center justify-between border-b border-line px-4">
        <div className="flex items-center gap-4">
          <Link href="/" className="flex items-center gap-2 text-[13px] font-semibold text-ink"><span className="flex size-6 items-center justify-center rounded border border-amber/30 bg-amber/10 text-amber"><ScanSearch className="size-3.5" /></span> Causehound</Link>
          <Link href="/" className="flex items-center gap-1.5 text-[11px] text-faint hover:text-muted"><ArrowLeft className="size-3" /> Investigation</Link>
        </div>
        <div className="flex items-center gap-2"><Badge variant="outline">Savant 1.4</Badge><Github className="size-4 text-faint" /></div>
      </header>
      <main id="main-content" tabIndex={-1}>
        <div className="border-b border-line px-4 py-8">
          <div className="mx-auto max-w-5xl">
            <div className="flex items-center gap-2 text-amber"><BarChart3 className="size-4" /><span className="text-[10px] uppercase tracking-[0.12em]">Evaluation</span></div>
            <h1 className="mt-2 text-2xl font-semibold tracking-[-0.03em] text-ink">Long context versus fragmented retrieval.</h1>
            <p className="mt-2 max-w-2xl text-[12px] leading-5 text-muted">Five deterministic debugging repositories, one shared Savant contract, and three context policies. Ground truth never enters the model input.</p>
          </div>
        </div>
        <div className="h-[calc(100vh-190px)] min-h-[600px]">
          <BenchmarkComparison report={benchmarkReport} />
        </div>
      </main>
    </div>
  );
}
