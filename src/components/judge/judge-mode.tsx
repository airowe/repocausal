"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Download, Pause, Play, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import type { DemoInvestigation } from "@/lib/demo/types";
import { cn } from "@/lib/utils";

export const WORKSPACE_TABS = ["graph", "source", "patch", "verification", "context", "compare", "evidence", "review", "ownership"] as const;
export type WorkspaceTab = (typeof WORKSPACE_TABS)[number];

export function isWorkspaceTab(value: string | undefined): value is WorkspaceTab {
  return Boolean(value && (WORKSPACE_TABS as readonly string[]).includes(value));
}

export interface JudgeStep {
  title: string;
  narration: string;
  caseIndex: number;
  tab: WorkspaceTab;
  evidenceIndex?: number;
  revealCount?: number;
}

export function buildJudgeSteps(investigations: DemoInvestigation[]): JudgeStep[] {
  const index = investigations.findIndex(item => item.analysis.caseId === "ZOD-01");
  const caseIndex = Math.max(0, index);
  const { analysis, retrievalPaths } = investigations[caseIndex];
  const { rootCause, contextReceipt, provenance, verification } = analysis;
  const replay = provenance.mode === "fixture";
  const limited = investigations[caseIndex].alternatives?.find(item => item.provenance.analysisMode === "retrieval");
  const found = retrievalPaths.includes(rootCause.filePath);
  const fixed = verification?.patchApplied && verification.failingBefore && verification.passingAfter;
  const evidenceIndex = analysis.evidence.findIndex(item => item.filePath === rootCause.filePath && item.verified);
  if (analysis.caseId === "ZOD-01") return [
    { caseIndex, tab:"graph", title:"A repository-scale incident", narration:"We seeded one defect in Zod 4.6.7. An eight-character ID fails validation, nine characters pass, and the default still works. Where does the extra character come from?" },
    { caseIndex, tab:"context", title:"One Savant request", narration:`${provenance.usage.inputTokens?.toLocaleString("en-US")} input tokens across ${contextReceipt.filesIncluded.length} files. The receipt separates local estimates from provider usage. The original implementation stayed outside the request.` },
    { caseIndex, tab:"graph", title:"Follow the length argument", narration:"The public helper accepts eight. The schema initializer forwards eight to a pattern factory. Only the generated expression requires nine.", revealCount:1 },
    { caseIndex, tab:"source", title:"The extra character", narration:"Line 15 adds one to the requested length. The default validator uses a separate fixed expression on line 13. That explains why it still works.", evidenceIndex:Math.max(0,evidenceIndex) },
    { caseIndex, tab:"compare", title:"What two-file retrieval missed", narration:limited ? `The same model received the two highest-ranked files. It cited ${limited.rootCause.filePath}. The context delta shows which files disappeared, and the repair tournament shows which patch each policy produced.` : "Retrieval kept the caller but omitted the factory. Neither response passed validation. We excluded them from scoring. The context delta and repair tournament below make the difference inspectable." },
    { caseIndex, tab:"patch", title:"One expression changes", narration:"Savant proposed removing the extra increment. Neither the default length nor the public API needs to change." },
    { caseIndex, tab:"verification", title:fixed ? "The failing test turns green" : "Check the repair", narration:fixed ? "Eight now passes and nine fails. The default still passes. The repaired tree matches the upstream source byte for byte." : "Inspect the recorded verification status before accepting the proposal." },
    { caseIndex, tab:"context", title:"Export the evidence", narration:"Save the source citations, alternative explanations, proposed diff and test record. Explore RC-02 next to compare two different fixes that both pass." }
  ];
  return [
    { caseIndex, tab: "graph", title: "A repository-scale incident", narration: `${analysis.caseId ?? analysis.repositoryName} · ${contextReceipt.filesIncluded.length} files · ${replay ? "Synthetic diagnosis" : provenance.label}. ${analysis.bugReport}` },
    { caseIndex, tab: "context", title: replay ? "Inside the context package" : "One long-context request", narration: `The pack contains an estimated ${contextReceipt.estimatedTokens.toLocaleString()} tokens. Check the manifest and repository hashes to reproduce the input. ${replay ? "This fixture uses no API response." : provenance.model}` },
    { caseIndex, tab: "graph", title: "Trace the causal chain", narration: analysis.summary, revealCount: 1 },
    { caseIndex, tab: "source", title: "Decisive cross-file evidence", narration: rootCause.explanation, evidenceIndex: evidenceIndex >= 0 ? evidenceIndex : undefined },
    { caseIndex, tab: "compare", title: "What retrieval selected", narration: limited ? `With two files, Savant located the fault in ${limited.rootCause.filePath}. With all ${contextReceipt.filesIncluded.length}, it cited ${rootCause.filePath}. ${limited.verification?.status === "passed" && fixed ? "Both fixes pass the regression. They change different layers." : "Check the repair separately."} The context delta and repair tournament expose both the missing file and the competing patch.` : retrievalPaths.length ? `Lexical retrieval ${found ? "kept" : "omitted"} the diagnosed file. The file selection alone cannot establish whether the model diagnosed the bug.` : "No retrieval selection is available. Compare the recorded benchmark runs below." },
    { caseIndex, tab: "patch", title: "Inspect the repair", narration: analysis.patch.rationale },
    { caseIndex, tab: "verification", title: fixed ? "The failing test turns green" : "Check the repair", narration: fixed ? "The test failed before the isolated repair and passed afterward. Inspect the recorded command and output." : `Recorded status is ${verification?.status ?? "not run"}. A regression fix has not been demonstrated.` },
    { caseIndex, tab: "context", title: "Export the incident", narration: "Save the diagnosis, source citations, proposed diff and verification record in Markdown. The context receipt is available separately as JSON." }
  ];
}

interface JudgeModeProps {
  investigations: DemoInvestigation[];
  onClose: () => void;
  onStep: (step: JudgeStep) => void;
  onExport: () => void;
}

const STEP_SECONDS = 9;

export function JudgeMode({ investigations, onClose, onStep, onExport }: JudgeModeProps) {
  const [stepIndex, setStepIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const elapsedRef = useRef(0);
  const steps = useMemo(() => buildJudgeSteps(investigations), [investigations]);
  const step = steps[stepIndex];
  const investigation = investigations[step?.caseIndex ?? 0];

  const goToStep = useCallback((nextIndex: number) => {
    const clamped = Math.max(0, Math.min(steps.length - 1, nextIndex));
    elapsedRef.current = 0;
    setElapsed(0);
    setStepIndex(clamped);
    onStep(steps[clamped]);
  }, [onStep, steps]);

  useEffect(() => {
    if (paused || stepIndex >= steps.length - 1) return;
    const startedAt = Date.now() - elapsedRef.current * 1000;
    const interval = window.setInterval(() => {
      const next = Math.min(STEP_SECONDS, (Date.now() - startedAt) / 1000);
      elapsedRef.current = next;
      setElapsed(next);
    }, 100);
    const timeout = window.setTimeout(() => goToStep(stepIndex + 1), Math.max(0, (STEP_SECONDS - elapsedRef.current) * 1000));
    return () => {
      window.clearInterval(interval);
      window.clearTimeout(timeout);
    };
  }, [goToStep, paused, stepIndex, steps.length]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      if (event.key === "ArrowRight") goToStep(stepIndex + 1);
      if (event.key === "ArrowLeft") goToStep(stepIndex - 1);
      if (event.key === " ") {
        event.preventDefault();
        setPaused((value) => !value);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [goToStep, onClose, stepIndex]);

  const finished = stepIndex === steps.length - 1;
  const progress = finished ? 100 : ((stepIndex + elapsed / STEP_SECONDS) / steps.length) * 100;
  const count = investigation.analysis.causalChain.nodes.length;
  const revealCount = Math.min(count, 1 + Math.floor(elapsed * count / 6));
  useEffect(() => {
    if (step.revealCount && !paused) {
      onStep({ ...step, revealCount: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? count : revealCount });
    }
  }, [count, onStep, paused, revealCount, step]);
  const remaining = Math.max(0, STEP_SECONDS - elapsed);
  if (!step) return null;

  return (
    <>
      <div className="fixed inset-x-0 top-0 z-50 h-0.5 bg-white/[0.05]">
        <div className="h-full bg-amber transition-[width] duration-100" style={{ width: `${progress}%` }} />
      </div>
      <div role="region" aria-label="Guided replay" className="fixed bottom-4 left-1/2 z-50 w-[min(760px,calc(100vw-24px))] -translate-x-1/2 slide-up">
        <div className="overflow-hidden rounded-xl border border-line-strong bg-[#0c1016]/95 shadow-[0_24px_80px_rgba(0,0,0,0.6)] backdrop-blur-xl">
          <div className="flex items-start justify-between gap-4 px-4 pt-3">
            <div className="min-w-0" aria-live="polite">
              <div className="flex items-center gap-2">
                <span className="mono rounded bg-amber/10 px-1.5 py-0.5 text-[9px] text-amber">JUDGE {stepIndex + 1}/{steps.length}</span>
                <h3 className="truncate text-[13px] font-medium text-ink">{step.title}</h3>
              </div>
              <p className="mt-1.5 max-h-24 overflow-auto max-w-2xl text-[11px] leading-4 text-muted">{step.narration}</p>
              {stepIndex === 4 && investigation && (
                <div className="mono mt-2 grid gap-1 text-[9px] sm:grid-cols-2">
                  <div className="rounded border border-line bg-white/[0.02] p-1.5 text-faint">Retrieval: {investigation.retrievalPaths.join(" · ") || "none"}</div>
                  <div className="rounded border border-amber/20 bg-amber/[0.04] p-1.5 text-amber">Decisive: {investigation.analysis.rootCause.filePath}</div>
                </div>
              )}
            </div>
            <button onClick={onClose} className="rounded p-1 text-faint hover:bg-white/[0.04] hover:text-ink" aria-label="Close judge mode"><X className="size-4" /></button>
          </div>
          <div className="mt-3 flex flex-wrap gap-2 items-center justify-between border-t border-line px-3 py-2">
            <div className="flex items-center gap-1.5">
              <Button variant="ghost" size="sm" onClick={() => goToStep(stepIndex - 1)} disabled={stepIndex === 0}><ChevronLeft /> Prev</Button>
              <Button variant="ghost" size="sm" disabled={finished} onClick={() => setPaused((value) => !value)}>
                {paused ? <Play /> : <Pause />} {paused ? "Resume" : "Pause"}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => goToStep(stepIndex + 1)} disabled={stepIndex === steps.length - 1}>Next <ChevronRight /></Button>
            </div>
            <div className="flex items-center gap-2">
              {stepIndex === steps.length - 1 && <Button variant="secondary" size="sm" onClick={onExport}><Download /> Export report</Button>}
              <span className="mono hidden text-[9px] text-faint sm:inline"><Kbd>←</Kbd> <Kbd>→</Kbd> navigate · <Kbd>space</Kbd> pause</span>
              <div className={cn("mono w-7 text-right text-[10px]", remaining < 3 ? "text-amber" : "text-faint")}>{finished ? "End" : `${remaining.toFixed(0)}s`}</div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
