"use client";

import { useState } from "react";
import { ChevronDown, Download, FileWarning, Fingerprint, Layers3, ShieldCheck } from "lucide-react";
import type { IncidentAnalysis } from "@/lib/contracts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { formatBytes, formatNumber } from "@/lib/utils";

export function ContextReceiptPanel({ analysis }: { analysis: IncidentAnalysis }) {
  const [showExcluded, setShowExcluded] = useState(false);
  const receipt = analysis.contextReceipt;
  const excludedCounts = receipt.filesExcluded.reduce<Record<string, number>>((counts, file) => {
    counts[file.reason] = (counts[file.reason] ?? 0) + 1;
    return counts;
  }, {});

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
                {receipt.filesIncluded.map((file) => (
                  <tr key={file.path} className="border-t border-line/70">
                    <td className="mono max-w-[280px] truncate px-4 py-2 text-muted">{file.path}</td>
                    <td className="px-3 py-2 text-faint">{file.category}</td>
                    <td className="mono px-3 py-2 text-right text-faint">{formatNumber(file.estimatedTokens)}</td>
                    <td className="px-4 py-2 text-faint">{file.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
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
