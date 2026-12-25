"use client";

import { useState } from "react";
import { AlertTriangle, Check, CheckCircle2, CircleDot, Download, FileJson2, FlaskConical, Layers3, Link2, Play } from "lucide-react";
import type { IncidentAnalysis } from "@/lib/contracts";
import type { DemoInvestigation } from "@/lib/demo/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn, formatNumber } from "@/lib/utils";

interface IncidentHeaderProps {
  investigations: DemoInvestigation[];
  selectedIndex: number;
  onSelectCase: (index: number) => void;
  onJudge: () => void;
  onExportMarkdown: () => void;
  onExportJson: () => void;
  onCopyLink: () => Promise<void>;
}

export function IncidentHeader({ investigations, selectedIndex, onSelectCase, onJudge, onExportMarkdown, onExportJson, onCopyLink }: IncidentHeaderProps) {
  const [copied, setCopied] = useState(false);
  const analysis = investigations[selectedIndex]?.analysis;
  async function copyLink() {
    try {
      await onCopyLink();
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }
  if (!analysis) return null;
  return (
    <section className="shrink-0 border-b border-line bg-panel/40 px-3 py-3">
      <div className="flex flex-col items-start justify-between gap-2 md:flex-row">
        <div className="min-w-0 w-full flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {investigations.map((investigation, index) => (
              <button
                key={investigation.analysis.id + index} aria-pressed={index === selectedIndex} title={investigation.analysis.title}
                onClick={() => onSelectCase(index)}
                className={cn(
                  "mono flex items-center gap-1 rounded border px-1.5 py-1 text-[9px] transition-colors",
                  index === selectedIndex
                    ? "border-amber/35 bg-amber/10 text-amber"
                    : "border-line bg-white/[0.02] text-faint hover:border-line-strong hover:text-muted"
                )}
              >
                <CircleDot className="size-2.5" />
                {investigation.analysis.caseId ?? investigation.analysis.id.slice(0, 8)}
              </button>
            ))}
            <span className="mono text-[10px] text-faint">{investigations.length} cases</span>
          </div>

          <div className="mt-2 flex min-w-0 items-center gap-2">
            <h1 className="truncate text-[16px] font-semibold tracking-[-0.015em] text-ink">{analysis.title}</h1>
            <ProvenanceBadge analysis={analysis} />
          </div>
          <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-faint">
            <span className="mono truncate text-muted">{analysis.rootCause.filePath}:{analysis.rootCause.startLine}-{analysis.rootCause.endLine}</span>
            <span className="flex items-center gap-1"><CheckCircle2 className="size-2.5 text-green" /> {analysis.evidence.filter(item => item.verified).length} citations checked</span>
            <span className="flex items-center gap-1"><Layers3 className="size-2.5 text-cyan" /> {formatNumber(analysis.provenance.usage.inputTokens ?? analysis.contextReceipt.estimatedTokens)} {analysis.provenance.usage.inputTokens ? "input" : "est."} tokens</span>
            <span className="flex items-center gap-1"><FlaskConical className="size-2.5" /> {analysis.verification?.status ?? "not verified"}</span>
          </div>
          <p className="mt-1.5 line-clamp-2 max-w-5xl text-[11px] leading-4 text-muted">{analysis.bugReport}</p>
        </div>

        <div className="flex w-full flex-wrap items-center gap-2 md:w-auto md:shrink-0">
          <div className="mr-1 hidden text-right md:block">
            <div className="mono text-[15px] text-ink">{Math.round(analysis.rootCause.confidence * 100)}%</div>
            <div className="text-[9px] uppercase tracking-[0.08em] text-faint">confidence</div>
          </div>
          <Button variant="secondary" size="sm" onClick={copyLink} title="Copy a shareable replay link" aria-label="Copy shareable replay link">
            {copied ? <Check className="text-green" /> : <Link2 />}<span className="hidden xl:inline">{copied ? "Copied" : "Link"}</span>
          </Button>
          <Button variant="secondary" size="sm" onClick={onExportMarkdown}><Download /> MD</Button>
          <Button variant="secondary" size="sm" onClick={onExportJson}><FileJson2 /> JSON</Button>
          <Button variant="amber" size="sm" aria-label="Guided replay" onClick={onJudge}><Play /> <span className="hidden sm:inline">Guided replay</span></Button>
        </div>
      </div>
    </section>
  );
}

function ProvenanceBadge({ analysis }: { analysis: IncidentAnalysis }) {
  if (analysis.provenance.mode === "fixture") {
    return <Badge variant="amber" className="shrink-0"><AlertTriangle className="size-2.5" /> synthetic fixture</Badge>;
  }
  if (analysis.provenance.mode === "cached") {
    return <Badge variant="cyan" className="shrink-0"><CheckCircle2 className="size-2.5" /> cached analysis</Badge>;
  }
  return <Badge variant="green" className="shrink-0"><CheckCircle2 className="size-2.5" /> live analysis</Badge>;
}
