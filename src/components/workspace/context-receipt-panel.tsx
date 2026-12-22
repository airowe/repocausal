"use client";

import { useMemo, useState } from "react";
import { ChevronDown, Download, FileWarning, Fingerprint, Gauge, Layers3, ShieldCheck } from "lucide-react";
import type { IncidentAnalysis } from "@/lib/contracts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { formatBytes, formatNumber } from "@/lib/utils";
import { projectContextBudget, projectContextExclusions } from "@/lib/analysis/comparison-insights";

const INITIAL_VISIBLE_FILES = 100;
const FILE_PAGE_SIZE = 200;

export function ContextReceiptPanel({ analysis }: { analysis: IncidentAnalysis }) {
  const [showExcluded, setShowExcluded] = useState(false);
  const [budgetPct, setBudgetPct] = useState(100);
  const [excludedPaths, setExcludedPaths] = useState<string[]>([]);
  const [visibleFileCount, setVisibleFileCount] = useState(INITIAL_VISIBLE_FILES);
  const receipt = analysis.contextReceipt;
  const excludedCounts = receipt.filesExcluded.reduce<Record<string, number>>((counts, file) => {
    counts[file.reason] = (counts[file.reason] ?? 0) + 1;
    return counts;
  }, {});
  const categoryTotals = receipt.filesIncluded.reduce<Record<string, { files: number; tokens: number }>>((totals, file) => {
    const current = totals[file.category] ?? { files: 0, tokens: 0 };
    totals[file.category] = { files: current.files + 1, tokens: current.tokens + file.estimatedTokens };
    return totals;
  }, {});
  const categoryEntries = Object.entries(categoryTotals).sort((left, right) => right[1].tokens - left[1].tokens);
  const totalEstimated = Math.max(1, categoryEntries.reduce((sum, [, value]) => sum + value.tokens, 0));
  const topFiles = [...receipt.filesIncluded].sort((left, right) => right.estimatedTokens - left.estimatedTokens).slice(0, 8);
  const knowledgeFiles = receipt.filesIncluded.filter((file) => file.category === "documentation" || /(?:^|\/)(?:adr|architecture|design|decision)/i.test(file.path)).slice(0, 10);
  const protectedPaths = useMemo(() => [...new Set([analysis.rootCause.filePath, ...analysis.evidence.map((item) => item.filePath)])], [analysis]);
  const projection = useMemo(() => projectContextBudget(receipt, receipt.estimatedTokens * budgetPct / 100, protectedPaths), [budgetPct, protectedPaths, receipt]);
  const protectedRetained = Object.values(projection.protectedRetained).filter(Boolean).length;
  const rootCauseRetained = projection.protectedRetained[analysis.rootCause.filePath] ?? false;
  const droppedByPath = new Map(receipt.filesIncluded.map((file) => [file.path, file]));
  const excludedSet = new Set(excludedPaths);
  const exclusionProjection = projectContextExclusions(receipt, excludedPaths, analysis.rootCause.filePath, analysis.evidence.map((item) => item.filePath));
  const importantPaths = new Set([analysis.rootCause.filePath, ...analysis.evidence.map((item) => item.filePath)]);
  const explorerFiles = [...receipt.filesIncluded]
    .sort((left, right) => Number(importantPaths.has(right.path)) - Number(importantPaths.has(left.path)) || right.estimatedTokens - left.estimatedTokens)
    .slice(0, 80);

  function exportReceipt() {
    download(`${analysis.caseId ?? analysis.id}-context-receipt.json`, JSON.stringify(receipt, null, 2), "application/json");
  }

  return (
    <div className="h-full overflow-auto p-4">
      <div className="mx-auto max-w-5xl space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="size-4 text-green" />
              <h2 className="text-[14px] font-medium text-ink">Auditable context receipt</h2>
              <Badge variant="green">deterministic</Badge>
            </div>
            <p className="mt-1 max-w-2xl text-[11px] leading-4 text-muted">
              A reproducible manifest of exactly what Savant could see, what was redacted, and why each file entered the single-request context.
            </p>
          </div>
          <Button variant="secondary" size="sm" onClick={exportReceipt}>
            <Download /> Export JSON
          </Button>
        </div>

        <div className="grid gap-3 md:grid-cols-4">
          <Metric label={analysis.provenance.usage.inputTokens ? "Provider input" : "Estimated tokens"} value={formatNumber(analysis.provenance.usage.inputTokens ?? receipt.estimatedTokens)} detail={`${formatNumber(receipt.estimatedTokens)} estimated locally`} />
          <Metric label="Context utilization" value={`${(receipt.utilization * 100).toFixed(3)}%`} detail={receipt.truncated ? "budget truncated" : "complete pack"} />
          <Metric label="Included bytes" value={formatBytes(receipt.totalBytes)} detail={`${receipt.filesIncluded.length} files`} />
          <Metric label="Secret redactions" value={formatNumber(receipt.redactions)} detail={`${excludedCounts.secret ?? 0} secret files excluded`} />
        </div>

        <section className="panel rounded-lg p-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-[12px] font-medium text-ink">Single-request context budget</h3>
              <p className="mt-1 text-[10px] text-faint">{receipt.packingStrategy}</p>
            </div>
            <span className="mono text-[11px] text-amber">{(receipt.utilization * 100).toFixed(3)}%</span>
          </div>
          <Progress value={Math.max(0.7, receipt.utilization * 100)} className="mt-4 h-2" />
          <div className="mono mt-2 flex justify-between text-[9px] text-faint">
            <span>0</span>
            <span>{formatNumber(receipt.contextWindowTokens)} token window</span>
          </div>
        </section>

        <section className="panel rounded-lg p-4" aria-label="Context pressure simulator">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 text-[12px] font-medium text-ink"><Gauge className="size-3.5 text-amber" /> Context pressure simulator</h3>
              <p className="mt-1 text-[10px] text-faint">Project what survives a smaller budget from this recorded manifest. This does not rerun Savant or claim accuracy at the reduced size.</p>
            </div>
            <Badge variant="outline">local projection</Badge>
          </div>
          <div className="mt-4 grid gap-4 md:grid-cols-[minmax(0,1fr)_270px]">
            <div>
              <div className="flex items-center justify-between text-[10px] text-faint">
                <label htmlFor="context-budget">Budget retained from this package</label>
                <span className="mono text-amber">{budgetPct}%</span>
              </div>
              <input
                id="context-budget"
                aria-label="Context budget percentage"
                type="range"
                min={5}
                max={100}
                step={5}
                value={budgetPct}
                onChange={(event) => setBudgetPct(Number(event.target.value))}
                className="mt-3 w-full accent-[#d9ad63]"
              />
              <div className="mt-3 grid grid-cols-3 gap-2">
                <ProjectionMetric label="files kept" value={`${projection.retained.length}/${receipt.filesIncluded.length}`} />
                <ProjectionMetric label="tokens" value={formatNumber(projection.retainedTokens)} />
                <ProjectionMetric label="protected" value={`${protectedRetained}/${protectedPaths.length}`} tone={protectedRetained === protectedPaths.length ? "green" : "red"} />
              </div>
              <div className={rootCauseRetained ? "mt-3 rounded border border-green/20 bg-green/[0.04] px-3 py-2 text-[10px] text-green" : "mt-3 rounded border border-red/20 bg-red/[0.04] px-3 py-2 text-[10px] text-red"}>
                {rootCauseRetained ? "The diagnosed root-cause file remains in the projected context." : "The diagnosed root-cause file is projected out. Accuracy at this budget is not claimed."}
              </div>
            </div>
            <div className="rounded border border-line bg-[#0a0d12] p-2">
              <div className="flex items-center justify-between text-[9px] text-faint"><span>Projected exclusions</span><span className="mono">{projection.dropped.length}</span></div>
              <div className="mt-1.5 max-h-28 space-y-1 overflow-auto">
                {projection.dropped.slice(0, 8).map((path) => (
                  <div key={path} className="mono flex items-center justify-between gap-2 text-[8px]">
                    <span className="truncate text-muted" title={path}>{path}</span>
                    <span className="shrink-0 text-faint">{formatNumber(droppedByPath.get(path)?.estimatedTokens ?? 0)}</span>
                  </div>
                ))}
                {projection.dropped.length === 0 && <div className="text-[8px] text-green">Nothing excluded at the recorded size.</div>}
              </div>
            </div>
          </div>
        </section>

        <section className="panel rounded-lg p-4" aria-label="Counterfactual explorer">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-[12px] font-medium text-ink">Counterfactual explorer</h3>
              <p className="mt-1 text-[10px] text-faint">Exclude individual files from the recorded manifest. This projects context composition only; it does not rerun Savant or claim counterfactual accuracy.</p>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant="outline">manifest only</Badge>
              <Button variant="ghost" size="sm" onClick={() => setExcludedPaths([])} disabled={excludedPaths.length === 0}>Reset</Button>
            </div>
          </div>
          <div className="mt-4 grid gap-4 md:grid-cols-[minmax(0,1fr)_260px]">
            <div className="max-h-64 overflow-auto rounded border border-line bg-[#0a0d12]">
              {explorerFiles.map((file) => (
                <label key={file.path} className="flex items-center gap-2 border-b border-line/60 px-2 py-1.5 last:border-0 hover:bg-white/[0.02]">
                  <input
                    type="checkbox"
                    aria-label={`Exclude ${file.path}`}
                    checked={excludedSet.has(file.path)}
                    onChange={(event) => setExcludedPaths((current) => event.target.checked ? [...current, file.path] : current.filter((item) => item !== file.path))}
                    className="accent-amber"
                  />
                  <span className="mono min-w-0 flex-1 truncate text-[8px] text-muted" title={file.path}>{file.path}</span>
                  {importantPaths.has(file.path) && <span className="size-1.5 rounded-full bg-cyan" />}
                  <span className="mono text-[8px] text-faint">{formatNumber(file.estimatedTokens)}</span>
                </label>
              ))}
            </div>
            <div>
              <div className="grid grid-cols-2 gap-2">
                <ProjectionMetric label="tokens kept" value={formatNumber(exclusionProjection.retainedTokens)} />
                <ProjectionMetric label="files kept" value={`${exclusionProjection.retainedFiles}/${receipt.filesIncluded.length}`} />
                <ProjectionMetric label="excluded" value={`${exclusionProjection.excludedFiles}`} tone={exclusionProjection.excludedFiles ? "red" : "green"} />
                <ProjectionMetric label="evidence" value={`${exclusionProjection.evidenceRetained}/${exclusionProjection.evidenceTotal}`} tone={exclusionProjection.evidenceRetained === exclusionProjection.evidenceTotal ? "green" : "red"} />
              </div>
              <div className={exclusionProjection.rootCauseRetained ? "mt-3 rounded border border-green/20 bg-green/[0.04] px-3 py-2 text-[10px] text-green" : "mt-3 rounded border border-red/20 bg-red/[0.04] px-3 py-2 text-[10px] text-red"}>
                {exclusionProjection.rootCauseRetained ? "The root-cause file remains in the projected manifest." : "The root-cause file is excluded from the projected manifest."}
              </div>
              <p className="mt-2 text-[9px] leading-4 text-faint">Files with a cyan marker are cited by the root cause or evidence chain.</p>
            </div>
          </div>
        </section>

        <section className="panel rounded-lg p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-[12px] font-medium text-ink">Context atlas</h3>
              <p className="mt-1 text-[10px] text-faint">Composition of the {receipt.filesIncluded.length}-file package by estimated tokens.</p>
            </div>
            <span className="mono text-[9px] text-faint">{formatNumber(totalEstimated)} tok</span>
          </div>
          <div className="mt-4 flex h-3 overflow-hidden rounded-full border border-line bg-[#080b0f]">
            {categoryEntries.map(([category, value]) => (
              <div key={category} className="h-full border-r border-black/20 last:border-0" style={{ width: `${(value.tokens / totalEstimated) * 100}%`, background: categoryColor(category) }} title={`${category}: ${formatNumber(value.tokens)} tokens`} />
            ))}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {categoryEntries.map(([category, value]) => (
              <div key={category} className="flex items-center gap-1.5 rounded border border-line bg-white/[0.02] px-2 py-1">
                <span className="size-1.5 rounded-full" style={{ background: categoryColor(category) }} />
                <span className="text-[9px] text-muted">{category}</span>
                <span className="mono text-[8px] text-faint">{value.files} · {((value.tokens / totalEstimated) * 100).toFixed(1)}%</span>
              </div>
            ))}
          </div>
          <div className="mt-4 grid gap-2 md:grid-cols-2">
            {topFiles.map((file) => (
              <div key={file.path} className="min-w-0 rounded border border-line bg-[#0a0d12] px-2 py-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="mono truncate text-[8px] text-muted" title={file.path}>{file.path}</span>
                  <span className="mono shrink-0 text-[8px] text-faint">{formatNumber(file.estimatedTokens)}</span>
                </div>
                <div className="mt-1 h-0.5 overflow-hidden rounded bg-white/[0.05]"><div className="h-full rounded bg-amber/70" style={{ width: `${(file.estimatedTokens / (topFiles[0]?.estimatedTokens || 1)) * 100}%` }} /></div>
              </div>
            ))}
          </div>
          <div className="mt-4 border-t border-line pt-3">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-medium text-ink">Documentation and ADR surfaces</span>
              <span className="mono text-[8px] text-faint">{knowledgeFiles.length} included</span>
            </div>
            <div className="mt-2 flex flex-wrap gap-1">
              {knowledgeFiles.length > 0 ? knowledgeFiles.map((file) => (
                <span key={file.path} className="mono max-w-[260px] truncate rounded border border-line bg-white/[0.02] px-1.5 py-1 text-[8px] text-muted" title={file.path}>{file.path}</span>
              )) : <span className="text-[9px] text-faint">No documentation or ADR file entered this context package.</span>}
            </div>
          </div>
        </section>

        <div className="grid gap-3 lg:grid-cols-2">
          <section className="panel rounded-lg p-4">
            <h3 className="flex items-center gap-2 text-[12px] font-medium text-ink"><Fingerprint className="size-3.5 text-cyan" /> Provenance hashes</h3>
            <dl className="mono mt-3 space-y-2 text-[10px]">
              <HashRow label="repository" value={receipt.repositoryHash} />
              <HashRow label="manifest" value={receipt.manifestSha256} />
              <HashRow label="response" value={analysis.provenance.responseHash} />
              <HashRow label="cache key" value={analysis.provenance.cacheKey ?? "not cached"} />
            </dl>
          </section>
          <section className="panel rounded-lg p-4">
            <h3 className="flex items-center gap-2 text-[12px] font-medium text-ink"><Layers3 className="size-3.5 text-amber" /> Pack metadata</h3>
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-[10px]">
              <Meta label="Schema" value={receipt.schemaVersion} />
              <Meta label="Generated" value={new Date(receipt.generatedAt).toLocaleString()} />
              <Meta label="Repository" value={receipt.repositoryName} />
              <Meta label="Truncated" value={receipt.truncated ? "yes" : "no"} />
              <Meta label="Model" value={analysis.provenance.model} />
              <Meta label="Prompt" value={analysis.provenance.promptVersion} />
            </dl>
          </section>
        </div>

        <section className="panel overflow-hidden rounded-lg">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <h3 className="text-[12px] font-medium text-ink">Included manifest</h3>
            <Badge variant="outline">{receipt.filesIncluded.length} files</Badge>
          </div>
          <div className="max-h-[340px] overflow-auto">
            <table className="w-full text-left text-[10px]">
              <thead className="sticky top-0 bg-panel-raised text-faint">
                <tr>
                  <th className="px-4 py-2 font-medium">Path</th>
                  <th className="px-3 py-2 font-medium">Category</th>
                  <th className="px-3 py-2 text-right font-medium">Tokens</th>
                  <th className="px-4 py-2 font-medium">Reason</th>
                </tr>
              </thead>
              <tbody>
                {receipt.filesIncluded.slice(0, visibleFileCount).map((file) => (
                  <tr key={file.path} className="border-t border-line/70">
                    <td className="mono max-w-[280px] truncate px-4 py-2 text-muted">{file.path}</td>
                    <td className="px-3 py-2 text-faint">{file.category}</td>
                    <td className="mono px-3 py-2 text-right text-faint">{formatNumber(file.estimatedTokens)}</td>
                    <td className="px-4 py-2 text-faint">{file.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {receipt.filesIncluded.length > visibleFileCount && (
              <div className="border-t border-line px-4 py-2 text-center">
                <Button variant="ghost" size="sm" onClick={() => setVisibleFileCount((count) => count + FILE_PAGE_SIZE)}>
                  Show more ({receipt.filesIncluded.length - visibleFileCount} remaining)
                </Button>
              </div>
            )}
          </div>
        </section>

        <section className="panel rounded-lg">
          <button onClick={() => setShowExcluded((value) => !value)} className="flex w-full items-center justify-between px-4 py-3 text-left">
            <span className="flex items-center gap-2 text-[12px] font-medium text-ink"><FileWarning className="size-3.5 text-red" /> Excluded material</span>
            <span className="flex items-center gap-2 text-[10px] text-faint">{receipt.filesExcluded.length} entries <ChevronDown className={showExcluded ? "size-3 rotate-180 transition" : "size-3 transition"} /></span>
          </button>
          {showExcluded && (
            <div className="grid gap-1 border-t border-line p-3 sm:grid-cols-2 lg:grid-cols-3">
              {Object.entries(excludedCounts).sort().map(([reason, count]) => (
                <div key={reason} className="flex items-center justify-between rounded border border-line bg-[#0a0d12] px-3 py-2 text-[10px]">
                  <span className="text-muted">{reason}</span>
                  <span className="mono text-faint">{count}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function categoryColor(category: string): string {
  if (category === "source") return "#d9ad63";
  if (category === "test") return "#72c99a";
  if (category === "config") return "#69b7d6";
  if (category === "schema") return "#b69ce8";
  if (category === "documentation") return "#8b95a7";
  if (category === "manifest") return "#df7d7d";
  return "#5d6676";
}

function ProjectionMetric({ label, value, tone }: { label: string; value: string; tone?: "green" | "red" }) {
  return <div className="rounded border border-line bg-[#0a0d12] px-2 py-1.5"><div className={`mono text-[11px] ${tone === "green" ? "text-green" : tone === "red" ? "text-red" : "text-ink"}`}>{value}</div><div className="text-[7px] uppercase text-faint">{label}</div></div>;
}

function Metric({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div className="panel rounded-lg p-3">
      <div className="text-[9px] uppercase tracking-[0.1em] text-faint">{label}</div>
      <div className="mono mt-1 text-[15px] text-ink">{value}</div>
      <div className="mt-0.5 text-[9px] text-faint">{detail}</div>
    </div>
  );
}

function HashRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start gap-3">
      <dt className="w-20 shrink-0 text-faint">{label}</dt>
      <dd className="min-w-0 break-all text-muted">{value}</dd>
    </div>
  );
}

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-faint">{label}</dt>
      <dd className="mt-0.5 truncate text-muted" title={value}>{value}</dd>
    </div>
  );
}

function download(filename: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}
