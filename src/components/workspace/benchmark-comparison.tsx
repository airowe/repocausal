import { AlertTriangle, ArrowUpRight, BarChart3, CheckCircle2, FlaskConical, Info, XCircle } from "lucide-react";
import type { BenchmarkReport, IncidentAnalysis } from "@/lib/contracts";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { variantLabel, variantRank } from "@/lib/analysis/comparison-insights";
import { ContextDelta } from "./context-delta";
import { RepairTournament } from "./repair-tournament";

export function BenchmarkComparison({ report, className, incidents, onOpenIncident }: { incidents?: IncidentAnalysis[]; report: BenchmarkReport | null; className?: string; onOpenIncident?: (incident: IncidentAnalysis) => void }) {
  if (!report || report.aggregates.length === 0) {
    return (
      <div className={cn("flex h-full items-center justify-center p-6", className)}>
        <div className="max-w-lg text-center">
          <BarChart3 className="mx-auto size-8 text-faint" />
          <h3 className="mt-3 text-[13px] font-medium text-ink">No measured benchmark report yet</h3>
          <p className="mt-1 text-[11px] leading-4 text-muted">
            Causehound will not invent a comparison. Run the benchmark harness to populate full-context, retrieval-limited, and counterfactual results from the same model and instruction contract.
          </p>
          <div className="mono mt-4 rounded border border-line bg-[#080b0f] px-3 py-2 text-[10px] text-faint">pnpm benchmark --live --verify-patches --max-calls 15</div>
        </div>
      </div>
    );
  }

  const caseChampions = report.cases.map((caseId) => {
    const runs = report.runs.filter((run) => run.caseId === caseId);
    const ranked = runs.map((run) => ({ run, score: compositeScore(run) })).sort((left, right) => right.score - left.score);
    return { caseId, best: ranked[0] ?? null, runs: ranked };
  }).filter((item) => item.best);
  const metrics = [
    { key: "rootCauseAccuracy", label: "Root cause" },
    { key: "evidenceRecall", label: "Evidence recall" },
    { key: "causalChainCoverage", label: "Causal coverage" },
    { key: "regressionPassRate", label: "Verified fixes" }
  ] as const;

  return (
    <div role="region" aria-label="Benchmark comparison results" tabIndex={0} className={cn("h-full overflow-auto p-4", className)}>
      <div className="mx-auto max-w-5xl space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <FlaskConical className="size-4 text-cyan" />
              <h2 className="text-[14px] font-medium text-ink">Measured context comparison</h2>
              <Badge variant="outline">{report.runs.length} runs</Badge>
            </div>
            <p className="mt-1 text-[11px] leading-4 text-muted">Results cover {new Set(report.runs.map(run => run.caseId)).size} distinct cases. Compare matching cases before drawing conclusions.</p>
          </div>
          <span className="mono text-[9px] text-faint">{new Date(report.generatedAt).toISOString().slice(0, 16).replace("T", " ") + " UTC"}</span>
        </div>

        {incidents?.[0]?.caseId === "ZOD-01" && incidents.length === 1 && <section className="panel space-y-3 rounded-lg p-4">
          <h3 className="text-sm font-medium">Zod · One expression outside the retrieval set</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded border border-amber/25 bg-amber/5 p-3 text-xs">
              <span className="mono text-amber">245 files · 750,300 input tokens</span>
              <p className="mt-2">Savant cited the pattern factory and removed the extra increment.</p>
              <p className="mono mt-2 text-green">core/regexes.ts:14–16 · verified</p>
            </div>
            <div className="rounded border border-line p-3 text-xs">
              <span className="mono text-cyan">Top two · lexical retrieval</span>
              <p className="mt-2">The selected files contain the caller, but omit the factory. Both attempts failed output validation.</p>
              <p className="mono mt-2 text-muted">core/compile.ts · core/schemas.ts</p>
            </div>
          </div>
          <p className="text-[11px] text-muted">The last response used line zero. We excluded it from scoring. The five smaller cases below are a separate experiment.</p>
        </section>}
        {incidents && incidents.length > 1 && <ContextArena incidents={incidents} onOpenIncident={onOpenIncident} />}
        {incidents && incidents.length > 1 && <ContextDelta incidents={incidents} onOpenIncident={onOpenIncident} />}
        {incidents && incidents.length > 1 && <RepairTournament incidents={incidents} onOpenIncident={onOpenIncident} />}
        <div className="grid gap-3 md:grid-cols-3">
          {report.aggregates.map((aggregate) => (
            <div key={aggregate.mode} className="panel rounded-lg p-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-ink">{labelMode(aggregate.mode)}</span>
                <span className="mono text-[9px] text-faint">{aggregate.runs} runs</span>
              </div>
              <div className="mt-3 space-y-2.5">
                {metrics.map((metric) => {
                  const value = aggregate[metric.key];
                  return (
                    <div key={metric.key}>
                      <div className="flex items-center justify-between text-[9px] text-faint">
                        <span>{metric.label}</span>
                        <span className="mono">{(value * 100).toFixed(1)}%</span>
                      </div>
                      <div className="mt-1 h-1 overflow-hidden rounded bg-white/[0.06]">
                        <div className={cn("h-full rounded", colorFor(aggregate.mode))} style={{ width: `${value * 100}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="mono mt-3 flex justify-between border-t border-line pt-2 text-[8px] text-faint">
                <span>{aggregate.averageInputTokens ? `${aggregate.averageInputTokens.toLocaleString()} tok` : "tokens n/a"}</span>
                <span>{aggregate.averageLatencyMs ? `${(aggregate.averageLatencyMs / 1000).toFixed(1)}s` : "latency n/a"}</span>
              </div>
            </div>
          ))}
        </div>

        <section className="panel rounded-lg p-3">
          <div className="flex items-center justify-between">
            <h3 className="text-[12px] font-medium text-ink">Case champions</h3>
            <span className="mono text-[9px] text-faint">composite = 35% root + 20% recall + 15% causal + 10% precision + 10% patch + 10% tests</span>
          </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
            {caseChampions.map(({ caseId, best }) => best && (
              <div key={caseId} className="rounded border border-line bg-[#0a0d12] p-2.5">
                <div className="flex items-center justify-between"><span className="mono text-[9px] text-amber">{caseId}</span><Badge variant={best.run.mode === "full-context" ? "amber" : best.run.mode === "retrieval" ? "cyan" : "red"}>{labelMode(best.run.mode)}</Badge></div>
                <div className="mono mt-2 text-[15px] text-ink">{(best.score * 100).toFixed(1)}</div>
                <div className="text-[8px] uppercase tracking-[0.08em] text-faint">composite score</div>
                <div className="mono mt-1 text-[8px] text-muted">root {pct(best.run.rootCauseAccuracy)} · recall {pct(best.run.evidenceRecall)}</div>
              </div>
            ))}
          </div>
        </section>

        <section className="panel overflow-hidden rounded-lg">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <h3 className="text-[12px] font-medium text-ink">Per-case results</h3>
            <span className="mono text-[9px] text-faint">{report.cases.join(" · ")}</span>
          </div>
          <div role="region" aria-label="Per-case benchmark metrics" tabIndex={0} className="overflow-auto">
            <table className="w-full min-w-[720px] text-left text-[10px]">
              <thead className="bg-panel-raised text-faint">
                <tr>
                  <th className="px-4 py-2 font-medium">Case</th>
                  <th className="px-3 py-2 font-medium">Mode</th>
                  <th className="px-3 py-2 text-right font-medium">Root cause</th>
                  <th className="px-3 py-2 text-right font-medium">Evidence P/R</th>
                  <th className="px-3 py-2 text-right font-medium">Causal</th>
                  <th className="px-3 py-2 text-right font-medium">Patch</th>
                  <th className="px-4 py-2 text-right font-medium">Verified fix</th>
                </tr>
              </thead>
              <tbody>
                {report.runs.map((run) => (
                  <tr key={run.runId} className="border-t border-line/70">
                    <td className="mono px-4 py-2 text-muted">{run.caseId}</td>
                    <td className="px-3 py-2 text-faint">{labelMode(run.mode)}</td>
                    <td className="mono px-3 py-2 text-right text-muted">{pct(run.rootCauseAccuracy)}</td>
                    <td className="mono px-3 py-2 text-right text-muted">{pct(run.evidencePrecision)} / {pct(run.evidenceRecall)}</td>
                    <td className="mono px-3 py-2 text-right text-muted">{pct(run.causalChainCoverage)}</td>
                    <td className="mono px-3 py-2 text-right text-muted">{run.patchApplicable ? "yes" : "no"}</td>
                    <td className="mono px-4 py-2 text-right text-muted">{pct(run.regressionTestPassRate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <div className="flex items-start gap-2 rounded border border-line bg-white/[0.02] p-3 text-[10px] leading-4 text-faint">
          <Info className="mt-0.5 size-3 shrink-0 text-cyan" />
          <div>{report.notes.join(" ")}</div>
        </div>
      </div>
    </div>
  );
}

function labelMode(mode: string): string {
  if (mode === "full-context") return "Full context";
  if (mode === "retrieval") return "Retrieval baseline";
  return "Counterfactual";
}

function colorFor(mode: string): string {
  if (mode === "full-context") return "bg-amber";
  if (mode === "retrieval") return "bg-cyan";
  return "bg-red";
}

function pct(value: number): string {
  return `${(value * 100).toFixed(0)}%`;
}

function ContextArena({ incidents, onOpenIncident }: { incidents: IncidentAnalysis[]; onOpenIncident?: (incident: IncidentAnalysis) => void }) {
  const ordered = [...incidents].sort((left, right) => variantRank(left) - variantRank(right));
  const reference = ordered.find((item) => item.provenance.analysisMode === "full-context") ?? ordered[0];
  return (
    <section className="panel overflow-hidden rounded-lg" aria-label="Context arena">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2">
        <div>
          <h3 className="text-[11px] font-medium text-ink">{reference.caseId ?? reference.repositoryName} · Context arena</h3>
          <p className="mt-0.5 text-[9px] text-faint">Same model and instructions, different amount of repository visible before reasoning.</p>
        </div>
        <Badge variant="outline">{ordered.length} recorded inputs</Badge>
      </div>
      <div className="grid gap-px bg-line md:grid-cols-3">
        {ordered.map((item) => {
          const missed = item.provenance.analysisMode !== "full-context" && item.rootCause.filePath !== reference.rootCause.filePath;
          const verified = item.verification?.status === "passed";
          return (
            <article key={item.id} className="min-w-0 bg-panel p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-medium text-ink">{variantLabel(item)}</span>
                <Badge variant={item.provenance.analysisMode === "full-context" ? "amber" : item.provenance.analysisMode === "retrieval" ? "cyan" : "red"}>{missed ? "missed" : "localized"}</Badge>
              </div>
              <div className="mono mt-2 truncate text-[9px] text-cyan" title={`${item.rootCause.filePath}:${item.rootCause.startLine}`}>{item.rootCause.filePath}:{item.rootCause.startLine}</div>
              <p className="mt-1 line-clamp-2 min-h-8 text-[10px] leading-4 text-muted">{item.rootCause.title}</p>
              <div className="mt-2 grid grid-cols-2 gap-1.5">
                <MiniStat label="files" value={`${item.contextReceipt.filesIncluded.length}`} />
                <MiniStat label="evidence" value={`${item.evidence.length}`} />
                <MiniStat label="input tok" value={item.provenance.usage.inputTokens?.toLocaleString() ?? "n/a"} />
                <MiniStat label="latency" value={item.provenance.latencyMs ? `${(item.provenance.latencyMs / 1000).toFixed(0)}s` : "n/a"} />
              </div>
              <div className={`mt-2 flex items-center gap-1.5 rounded border px-2 py-1.5 text-[9px] ${verified ? "border-green/20 bg-green/[0.04] text-green" : "border-red/20 bg-red/[0.04] text-red"}`}>
                {verified ? <CheckCircle2 className="size-3" /> : <XCircle className="size-3" />}
                {verified ? "red → green" : item.verification?.patchApplied ? "patch applied, fix unconfirmed" : "no verified repair"}
              </div>
              <div className="mt-2 flex items-center justify-between">
                <span className="mono text-[8px] text-faint">{Math.round(item.rootCause.confidence * 100)}% confidence</span>
                {onOpenIncident && <button onClick={() => onOpenIncident(item)} className="flex items-center gap-1 text-[9px] text-muted hover:text-ink">Open <ArrowUpRight className="size-2.5" /></button>}
              </div>
              {missed && <div className="mt-2 flex items-start gap-1 text-[8px] leading-3 text-amber"><AlertTriangle className="mt-0.5 size-2.5 shrink-0" /> Different root cause from the full-context replay.</div>}
            </article>
          );
        })}
      </div>
    </section>
  );
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return <div className="rounded border border-line bg-[#0a0d12] px-1.5 py-1"><div className="mono text-[9px] text-muted">{value}</div><div className="text-[7px] uppercase text-faint">{label}</div></div>;
}

function compositeScore(run: BenchmarkReport["runs"][number]): number {
  return run.rootCauseAccuracy * 0.35 + run.evidenceRecall * 0.2 + run.causalChainCoverage * 0.15 + run.evidencePrecision * 0.1 + (run.patchApplicable ? 1 : 0) * 0.1 + run.regressionTestPassRate * 0.1;
}
