"use client";

import { useEffect, useState, type RefObject } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { AlertTriangle, CheckCircle2, Loader2, LockKeyhole, X } from "lucide-react";
import { AnalysisModeSchema, AnalysisStreamEventSchema, IncidentAnalysisSchema, type AnalysisMode, type AnalysisProgress, type IncidentAnalysis } from "@/lib/contracts";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

interface LiveAnalysisDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultBugReport: string;
  defaultRepositoryPath?: string;
  returnFocusRef?: RefObject<HTMLElement | null>;
  onComplete: (analysis: IncidentAnalysis, sources: Record<string,string>) => void;
}

export function LiveAnalysisDialog({ open, onOpenChange, defaultBugReport, defaultRepositoryPath = "", returnFocusRef, onComplete }: LiveAnalysisDialogProps) {
  const [repositoryPath, setRepositoryPath] = useState(defaultRepositoryPath);
  const [bugReport, setBugReport] = useState(defaultBugReport);
  const [mode, setMode] = useState<AnalysisMode>("full-context");
  const [authorize, setAuthorize] = useState(false);
  const [offline, setOffline] = useState(false);
  const [omitPath, setOmitPath] = useState("");
  const [verifyPatch, setVerifyPatch] = useState(false);
  const [runTests, setRunTests] = useState(false);
  const [testCommand, setTestCommand] = useState("");
  const [fullTestCommand, setFullTestCommand] = useState("");
  const [setupCommand, setSetupCommand] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [controller, setController] = useState<AbortController | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [progress, setProgress] = useState<AnalysisProgress[]>([]);

  useEffect(() => {
    if (!loading || !startedAt) return;
    const timer = window.setInterval(() => setElapsed(Date.now() - startedAt), 250);
    return () => window.clearInterval(timer);
  }, [loading, startedAt]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const nextController = new AbortController();
    setController(nextController);
    setStartedAt(Date.now());
    setElapsed(0);
    setProgress([]);
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/analyze/stream", {
        signal: nextController.signal,
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          repositoryPath,
          bugReport,
          mode: AnalysisModeSchema.parse(mode),
          authorizeRemoteAnalysis: authorize,
          offline,
          omitPath: mode === "counterfactual" ? omitPath.trim() : undefined,
          verifyPatch: runTests ? false : verifyPatch,
          runTests,
          testCommand: runTests ? testCommand.trim() : undefined,
          fullTestCommand: runTests && fullTestCommand.trim() ? fullTestCommand.trim() : undefined,
          setupCommand: runTests && setupCommand.trim() ? setupCommand.trim() : undefined
        })
      });
      if (!response.ok || !response.body) {
        const payload = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(payload.error ?? `Analysis failed with ${response.status}`);
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let final: { incident: unknown; sources: Record<string,string> } | null = null;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let newline = buffer.indexOf("\n");
        while (newline >= 0) {
          const line = buffer.slice(0, newline).trim();
          buffer = buffer.slice(newline + 1);
          newline = buffer.indexOf("\n");
          if (!line) continue;
          const event = AnalysisStreamEventSchema.parse(JSON.parse(line));
          if (event.type === "progress") setProgress((current) => [...current, { stage: event.stage, message: event.message, at: event.at }]);
          else if (event.type === "error") throw new Error(event.error);
          else final = { incident: event.incident, sources: event.sources };
        }
      }
      if (!final) throw new Error("Analysis stream ended without a result");
      const analysis = IncidentAnalysisSchema.parse(final.incident);
      onComplete(analysis, final.sources);
      onOpenChange(false);
    } catch (caught) {
      setError(caught instanceof Error && caught.name === "AbortError" ? "Analysis canceled before completion." : caught instanceof Error ? caught.message : String(caught));
    } finally {
      setLoading(false);
      setController(null);
      setStartedAt(null);
    }
  }

  function cancel() {
    controller?.abort();
  }

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm fade-in" />
        <Dialog.Content
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            returnFocusRef?.current?.focus();
          }}
          className="fixed left-1/2 top-1/2 z-50 flex max-h-[90dvh] w-[min(620px,calc(100vw-24px))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-line-strong bg-[#0b0f14] p-0 shadow-[0_30px_100px_rgba(0,0,0,0.65)] slide-up focus:outline-none"
        >
          <div className="flex shrink-0 items-start justify-between border-b border-line px-4 py-3">
            <div>
              <Dialog.Title className="text-[14px] font-medium text-ink">New causal analysis</Dialog.Title>
              <Dialog.Description className="mt-1 text-[10px] text-faint">Pack a repository and send one authorized model request, or replay a matching cache entry.</Dialog.Description>
            </div>
            <Dialog.Close aria-label="Close analysis" className="rounded p-1 text-faint hover:bg-white/[0.04] hover:text-ink"><X className="size-4" /></Dialog.Close>
          </div>
          <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
              <Field label="Repository path">
                <input value={repositoryPath} onChange={(event) => setRepositoryPath(event.target.value)} required placeholder="Path under CAUSEHOUND_ROOT" className={inputClass} />
              </Field>
              <Field label="Bug report, failing test, or incident">
                <textarea value={bugReport} onChange={(event) => setBugReport(event.target.value)} required rows={4} className={`${inputClass} resize-none leading-5`} />
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Analysis mode">
                  <select value={mode} onChange={(event) => setMode(event.target.value as AnalysisMode)} className={inputClass}>
                    <option value="full-context">Full context</option>
                    <option value="retrieval">Retrieval baseline</option>
                    <option value="counterfactual">Counterfactual</option>
                  </select>
                </Field>
                <Field label="File to omit for counterfactual">
                  <input value={omitPath} required disabled={mode !== "counterfactual"} onChange={(event) => setOmitPath(event.target.value)} placeholder="src/config.ts" className={inputClass} />
                </Field>
              </div>
              <div className="rounded border border-line bg-white/[0.02] p-3">
                <label className="flex items-start gap-2 text-[10px] leading-4 text-muted">
                  <input type="checkbox" checked={offline} onChange={(event) => setOffline(event.target.checked)} className="mt-0.5 accent-amber" />
                  Replay from cache only. Do not make an API request.
                </label>
                <label className="mt-2 flex items-start gap-2 text-[10px] leading-4 text-muted">
                  <input type="checkbox" checked={authorize} onChange={(event) => setAuthorize(event.target.checked)} disabled={offline} className="mt-0.5 accent-amber" />
                  I authorize sending the filtered, redacted repository context and this tenant operator memory to the configured model provider for this analysis.
                </label>
                <label className="mt-2 flex items-start gap-2 text-[10px] leading-4 text-muted">
                  <input type="checkbox" checked={verifyPatch} onChange={(event) => setVerifyPatch(event.target.checked)} disabled={runTests} className="mt-0.5 accent-amber" />
                  Check patch applicability in a disposable checkout. No project code will run.
                </label>
                <label className="mt-2 flex items-start gap-2 text-[10px] leading-4 text-muted">
                  <input type="checkbox" checked={runTests} onChange={(event) => setRunTests(event.target.checked)} className="mt-0.5 accent-amber" />
                  Run the repair loop after analysis.
                </label>
                {runTests && (
                  <div className="mt-3 space-y-2">
                    <Field label="Trusted test command">
                      <input value={testCommand} onChange={(event) => setTestCommand(event.target.value)} required placeholder="pnpm test -- path/to/regression" className={inputClass} />
                    </Field>
                    <Field label="Optional full-suite command">
                      <input value={fullTestCommand} onChange={(event) => setFullTestCommand(event.target.value)} placeholder="pnpm test" className={inputClass} />
                    </Field>
                    <Field label="Optional setup command">
                      <input value={setupCommand} onChange={(event) => setSetupCommand(event.target.value)} placeholder="pnpm install --frozen-lockfile" className={inputClass} />
                    </Field>
                    <p className="text-[9px] leading-3 text-faint">The operator supplies the command. Model output never becomes the test command.</p>
                  </div>
                )}
              </div>
              <div className="flex items-center gap-1.5 text-[9px] text-faint"><LockKeyhole className="size-3 text-green" /> The model API key is read server-side and never sent to the browser.</div>
              {loading && (
                <div className="rounded border border-line bg-[#080b0f] p-2.5">
                  <div className="flex items-center justify-between text-[9px] text-muted">
                    <span className="flex items-center gap-1.5"><Loader2 className="size-3 animate-spin text-amber" /> {runTests ? "Repair loop in flight" : "Analysis request in flight"}</span>
                    <span className="mono text-faint">{(elapsed / 1000).toFixed(1)}s</span>
                  </div>
                  <div className="mt-2 h-1 overflow-hidden rounded bg-white/[0.05]"><div className="h-full w-1/3 animate-pulse rounded bg-amber" /></div>
                  <div className="mt-2 space-y-1">
                    {progress.length > 0 ? progress.slice(-6).map((event, index, visible) => (
                      <div key={`${event.stage}-${event.at}`} className="flex items-center gap-1.5 text-[8px] text-muted">
                        {index === visible.length - 1 ? <Loader2 className="size-2.5 animate-spin text-amber" /> : <CheckCircle2 className="size-2.5 text-green" />}
                        <span className="mono w-28 shrink-0 text-faint">{event.stage}</span>
                        <span className="truncate">{event.message}</span>
                      </div>
                    )) : <p className="text-[8px] leading-3 text-faint">Connecting to the analysis stream…</p>}
                  </div>
                </div>
              )}
              {error && <div role="alert" className="flex items-start gap-2 rounded border border-red/25 bg-red/[0.06] p-2 text-[10px] leading-4 text-red"><AlertTriangle className="mt-0.5 size-3 shrink-0" /> {error}</div>}
            </div>
            <div className="flex shrink-0 items-center justify-between border-t border-line px-4 py-3">
              <Badge variant="outline">{offline ? "cache replay" : authorize ? "remote authorized" : "authorization required"}</Badge>
              <div className="flex items-center gap-2">
                {loading ? <Button type="button" variant="secondary" onClick={cancel}>Cancel request</Button> : <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>}
                <Button type="submit" variant="amber" disabled={loading || (!offline && !authorize) || !repositoryPath.trim() || (runTests && !testCommand.trim())}>
                  {loading ? <Loader2 className="animate-spin" /> : <CheckCircle2 />} {offline ? "Replay analysis" : runTests ? "Run repair loop" : "Run analysis"}
                </Button>
              </div>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

const inputClass = "mt-1 w-full rounded border border-line bg-[#080b0f] px-2.5 py-2 text-[11px] text-ink placeholder:text-faint focus:border-line-strong focus:outline-none";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block"><span className="text-[10px] font-medium uppercase tracking-[0.08em] text-faint">{label}</span>{children}</label>;
}
