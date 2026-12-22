"use client";

import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  CircleHelp,
  FileCode2,
  GitBranch,
  Quote,
  XCircle
} from "lucide-react";
import type { IncidentAnalysis } from "@/lib/contracts";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

interface EvidencePanelProps {
  analysis: IncidentAnalysis;
  selectedEvidenceId: string | null;
  onSelectEvidence: (id: string) => void;
}

export function EvidencePanel({ analysis, selectedEvidenceId, onSelectEvidence }: EvidencePanelProps) {
  const rankedHypotheses = [...analysis.hypotheses].sort((left, right) =>
    hypothesisRank(left.status) - hypothesisRank(right.status) || right.confidence - left.confidence
  );
  return (
    <aside className="flex min-h-0 min-w-0 w-full flex-col border-l border-line bg-panel/70">
      <div className="border-b border-line px-3 py-3">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium uppercase tracking-[0.1em] text-faint">Root cause</span>
          <Badge variant={analysis.rootCause.verified ? "green" : "red"}>
            {analysis.rootCause.verified ? <Check className="size-2.5" /> : <AlertTriangle className="size-2.5" />}
            {analysis.rootCause.verified ? "citation checked" : "unverified"}
          </Badge>
        </div>
        <p className="mt-2 text-[13px] font-medium leading-5 text-ink">{analysis.rootCause.title}</p>
        <p className="mono mt-1 truncate text-[10px] text-amber">
          {analysis.rootCause.filePath}:{analysis.rootCause.startLine}-{analysis.rootCause.endLine}
        </p>
        <p className="mt-2 line-clamp-3 text-[11px] leading-4 text-muted">{analysis.rootCause.explanation}</p>
        <div className="mt-2 flex items-center gap-2">
          <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/[0.06]">
            <div className="h-full rounded-full bg-amber" style={{ width: `${analysis.rootCause.confidence * 100}%` }} />
          </div>
          <span className="mono text-[9px] text-faint">{Math.round(analysis.rootCause.confidence * 100)}% confidence</span>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        <section className="border-b border-line px-3 py-3">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-[10px] font-medium uppercase tracking-[0.1em] text-faint">Evidence chain</h3>
            <span className="mono text-[9px] text-faint">{analysis.evidence.filter(item => item.verified).length} checked</span>
          </div>
          <p className="mb-2 text-[9px] leading-3.5 text-faint">Checked means the cited path and line range resolve in the packed source. Causality is still a hypothesis to review.</p>
          <div className="space-y-1.5">
            {analysis.evidence.map((item, index) => (
              <button
                key={item.id}
                onClick={() => onSelectEvidence(item.id)}
                className={cn(
                  "w-full rounded border border-line bg-[#0a0d12] p-2 text-left transition-colors hover:border-line-strong",
                  item.id === selectedEvidenceId && "border-cyan/40 bg-cyan/[0.045]"
                )}
              >
                <div className="flex items-center gap-1.5">
                  <span className="mono flex size-4 items-center justify-center rounded bg-white/[0.045] text-[9px] text-faint">{index + 1}</span>
                  <FileCode2 className="size-3 text-cyan" />
                  <span className="mono min-w-0 flex-1 truncate text-[9px] text-muted">{item.filePath}</span>
                  {item.verified ? <CheckCircle2 className="size-3 text-green" /> : <AlertTriangle className="size-3 text-amber" />}
                </div>
                <p className="mt-1.5 line-clamp-2 text-[10px] leading-4 text-muted">{item.claim}</p>
                <div className="mt-1 flex items-center justify-between">
                  <Badge variant="outline" className="border-0 bg-transparent px-0 py-0 text-[8px]">{item.kind}</Badge>
                  <span className="mono text-[8px] text-faint">L{item.startLine}-{item.endLine}</span>
                </div>
              </button>
            ))}
          </div>
        </section>

        <section className="px-3 py-3">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-[10px] font-medium uppercase tracking-[0.1em] text-faint">Hypothesis tournament</h3>
            <div className="flex items-center gap-1"><span className="mono text-[8px] text-faint">{rankedHypotheses.length} ranked</span><GitBranch className="size-3 text-faint" /></div>
          </div>
          <p className="mb-2 text-[9px] leading-3.5 text-faint">Supported explanations rank first, then open hypotheses, then rejected alternatives. Confidence breaks ties.</p>
          <div className="space-y-2">
            {rankedHypotheses.map((hypothesis, rank) => {
              const Icon = hypothesis.status === "supported" ? CheckCircle2 : hypothesis.status === "rejected" ? XCircle : CircleHelp;
              return (
                <div key={hypothesis.id} className={cn("rounded border border-line bg-[#0a0d12] p-2", hypothesis.supportingEvidenceIds.includes(selectedEvidenceId ?? "") && "border-cyan/40")}>
                  <div className="flex items-start gap-1.5">
                    <span className="mono mt-0.5 flex size-4 shrink-0 items-center justify-center rounded bg-white/[0.045] text-[8px] text-faint">#{rank + 1}</span>
                    <Icon className={cn("mt-0.5 size-3 shrink-0", hypothesis.status === "supported" ? "text-green" : hypothesis.status === "rejected" ? "text-red" : "text-amber")} />
                    <p className="text-[10px] leading-4 text-muted">{hypothesis.statement}</p>
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <div className="h-0.5 flex-1 overflow-hidden rounded bg-white/[0.06]">
                      <div className={cn("h-full rounded", hypothesis.status === "supported" ? "bg-green" : hypothesis.status === "rejected" ? "bg-red" : "bg-amber")} style={{ width: `${hypothesis.confidence * 100}%` }} />
                    </div>
                    <span className="mono text-[8px] uppercase text-faint">{hypothesis.status}</span>
                  </div>
                  <div className="mt-2 flex items-start gap-1 border-t border-line pt-2">
                    <Quote className="mt-0.5 size-2.5 shrink-0 text-faint" />
                    <p className="text-[9px] leading-3.5 text-faint"><strong>Check</strong> {hypothesis.falsificationCheck}<br />{hypothesis.result}</p>
                  </div>
                  {hypothesis.supportingEvidenceIds.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-1">
                      <span className="text-[8px] text-faint">support</span>
                      {hypothesis.supportingEvidenceIds.map((evidenceId, index) => (
                        <button key={evidenceId} onClick={() => onSelectEvidence(evidenceId)} className="flex items-center gap-0.5 rounded border border-cyan/20 bg-cyan/[0.035] px-1 py-0.5 text-[8px] text-cyan hover:border-cyan/40 hover:text-ink">
                          E{index + 1}<ArrowUpRight className="size-2" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </aside>
  );
}

function hypothesisRank(status: "supported" | "open" | "rejected"): number {
  if (status === "supported") return 0;
  if (status === "open") return 1;
  return 2;
}
