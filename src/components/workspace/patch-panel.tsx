"use client";

import { useState } from "react";
import { Bot, Check, CheckCircle2, CircleX, Clipboard, Download, FileDiff, FlaskConical, ShieldAlert, Wrench } from "lucide-react";
import type { IncidentAnalysis, PatchCritique } from "@/lib/contracts";
import { Badge } from "@/components/ui/badge";
import { DiffViewer } from "@/components/inspector/diff-viewer";
import { Button } from "@/components/ui/button";
import { buildPublicationPreview } from "@/lib/codehost/publication-preview";

export function PatchPanel({ analysis, critic }: { analysis: IncidentAnalysis; critic?: PatchCritique | null }) {
  const [copied, setCopied] = useState(false);
  const preview = buildPublicationPreview(analysis);
  async function copyBody() {
    await navigator.clipboard.writeText(preview.body);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1_500);
  }
  function downloadPlan() {
    const blob = new Blob([JSON.stringify({ title: preview.title, body: preview.body, check: preview.check, ready: preview.ready, blockers: preview.blockers }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${analysis.caseId ?? analysis.id}-publication-plan.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  }
  return (
    <div className="grid h-full min-h-0 grid-rows-[minmax(0,1fr)_auto] xl:grid-cols-[minmax(0,1fr)_280px] xl:grid-rows-1">
      <div className="m-3 flex min-h-0 flex-col gap-3 overflow-auto">
        {analysis.testPatch?.diff.trim() ? <DiffViewer diff={analysis.testPatch.diff} className="min-h-0" /> : null}
        <DiffViewer diff={analysis.patch.diff || "(no patch proposed)"} className="min-h-0" />
      </div>
      <aside className="min-h-0 overflow-auto border-t border-line p-3 xl:border-l xl:border-t-0">
        <div className="flex items-center gap-2">
          <Wrench className="size-3.5 text-amber" />
          <h3 className="text-[11px] font-medium uppercase tracking-[0.1em] text-faint">Repair proposal</h3>
        </div>
        <p className="mt-2 text-[12px] leading-5 text-ink">{analysis.patch.summary}</p>
        <p className="mt-2 text-[10px] leading-4 text-muted">{analysis.patch.rationale}</p>
        <div className="mt-3 flex items-center gap-2">
          <Badge variant={analysis.patch.risk === "low" ? "green" : analysis.patch.risk === "high" ? "red" : "amber"}>{analysis.patch.risk} risk</Badge>
          <Badge variant="outline">{analysis.patch.touchedFiles.length} files</Badge>
        </div>

        <div className="mt-4 border-t border-line pt-3">
          <div className="flex items-center justify-between gap-2">
            <h4 className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.08em] text-faint"><ShieldAlert className={preview.ready ? "size-3 text-green" : "size-3 text-amber"} /> Publication readiness</h4>
            <Badge variant={preview.ready ? "green" : "amber"}>{preview.ready ? "ready" : `${preview.blockers.length} blockers`}</Badge>
          </div>
          <div className="mono mt-2 rounded border border-line bg-[#0a0d12] p-2 text-[8px] leading-4 text-muted">
            <div className="text-ink">{preview.title}</div>
            <div className="mt-1 text-faint">check: {preview.check.name} · {preview.check.conclusion}</div>
          </div>
          {!preview.ready && <ul className="mt-2 space-y-1">{preview.blockers.map((blocker) => <li key={blocker} className="text-[9px] leading-3.5 text-amber">• {blocker}</li>)}</ul>}
          <div className="mt-2 flex gap-1.5">
            <Button variant="secondary" size="sm" onClick={copyBody}>{copied ? <Check className="text-green" /> : <Clipboard />} {copied ? "Copied" : "Copy PR body"}</Button>
            <Button variant="ghost" size="sm" onClick={downloadPlan}><Download /> Plan JSON</Button>
          </div>
        </div>

        <div className="mt-4 border-t border-line pt-3">
          <div className="flex items-center justify-between">
            <h4 className="text-[10px] uppercase tracking-[0.08em] text-faint">Check run preview</h4>
            <Badge variant={preview.check.conclusion === "success" ? "green" : preview.check.conclusion === "failure" ? "red" : "amber"}>{preview.check.conclusion}</Badge>
          </div>
          <div className="mt-2 rounded border border-line bg-[#0a0d12] p-2">
            <div className="flex items-center gap-1.5">
              {preview.check.conclusion === "success" ? <CheckCircle2 className="size-3 text-green" /> : <CircleX className="size-3 text-red" />}
              <span className="mono text-[9px] text-muted">{preview.check.name}</span>
            </div>
            <div className="mt-1 text-[10px] text-ink">{preview.check.title}</div>
            <p className="mt-1 text-[9px] leading-3.5 text-faint">{preview.check.summary}</p>
          </div>
        </div>

        <div className="mt-4 border-t border-line pt-3">
          <h4 className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.08em] text-faint"><FileDiff className="size-3" /> Touched files</h4>
          <div className="mt-2 space-y-1">
            {analysis.patch.touchedFiles.map((file) => (
              <div key={file} className="mono truncate rounded bg-white/[0.025] px-2 py-1 text-[9px] text-muted">{file}</div>
            ))}
          </div>
        </div>

        <div className="mt-4 border-t border-line pt-3">
          <h4 className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.08em] text-faint"><FlaskConical className="size-3" /> Regression tests</h4>
          <div className="mt-2 space-y-2">
            {analysis.regressionTests.map((test) => (
              <div key={`${test.filePath}-${test.name}`} className="rounded border border-line bg-[#0a0d12] p-2">
                <div className="flex items-center gap-1.5">
                  <CheckCircle2 className="size-3 text-green" />
                  <span className="text-[10px] text-muted">{test.name}</span>
                </div>
                <div className="mono mt-1 truncate text-[8px] text-faint">{test.filePath}</div>
                <p className="mt-1 text-[9px] leading-3.5 text-faint">{test.rationale}</p>
              </div>
            ))}
          </div>
        </div>

        {critic && (
          <div className="mt-4 border-t border-line pt-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.08em] text-faint"><Bot className="size-3 text-cyan" /> Independent model critic</h4>
              <Badge variant={critic.verdict === "accept" ? "green" : critic.verdict === "reject" ? "red" : "amber"}>{critic.verdict}</Badge>
            </div>
            <p className="mt-2 text-[10px] leading-4 text-muted">{critic.summary}</p>
            <div className="mono mt-2 flex items-center justify-between text-[8px] text-faint">
              <span>{critic.model} · {critic.provenance}</span>
              <span>{Math.round(critic.confidence * 100)}% confidence · {(critic.latencyMs / 1000).toFixed(1)}s</span>
            </div>
            {critic.risks.length > 0 && <div className="mt-2 space-y-1.5">{critic.risks.map((risk, index) => (
              <div key={`${risk.title}-${index}`} className="rounded border border-line bg-[#0a0d12] p-2">
                <div className="flex items-center gap-1.5"><Badge variant={risk.severity === "critical" || risk.severity === "high" ? "red" : "amber"}>{risk.severity}</Badge><span className="text-[9px] text-muted">{risk.title}</span></div>
                <p className="mt-1 text-[9px] leading-3.5 text-faint">{risk.detail}</p>
                {risk.filePath && <div className="mono mt-1 truncate text-[8px] text-cyan">{risk.filePath}{risk.startLine ? `:${risk.startLine}` : ""}</div>}
              </div>
            ))}</div>}
            {critic.missingTests.length > 0 && <div className="mt-2"><div className="text-[8px] uppercase text-faint">Missing tests</div>{critic.missingTests.map((item) => <div key={item} className="mt-1 text-[9px] leading-3.5 text-muted">• {item}</div>)}</div>}
            {critic.recommendedChanges.length > 0 && <div className="mt-2"><div className="text-[8px] uppercase text-faint">Recommended changes</div>{critic.recommendedChanges.map((item) => <div key={item} className="mt-1 text-[9px] leading-3.5 text-muted">• {item}</div>)}</div>}
          </div>
        )}

        {analysis.unknowns.length > 0 && (
          <div className="mt-4 border-t border-line pt-3">
            <h4 className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.08em] text-faint"><ShieldAlert className="size-3 text-amber" /> Unknowns</h4>
            <ul className="mt-2 space-y-1.5">
              {analysis.unknowns.map((unknown) => <li key={unknown} className="text-[9px] leading-3.5 text-faint">• {unknown}</li>)}
            </ul>
          </div>
        )}
      </aside>
    </div>
  );
}
