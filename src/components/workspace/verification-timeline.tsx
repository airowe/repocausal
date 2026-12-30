import { CheckCircle2, CircleDashed, FlaskConical, FileCheck2, TerminalSquare, XCircle } from "lucide-react";
import type { IncidentAnalysis } from "@/lib/contracts";
import { Badge } from "@/components/ui/badge";

export function VerificationTimeline({ analysis }: { analysis: IncidentAnalysis }) {
  const verification = analysis.verification;
  if (!verification) {
    return (
      <div className="flex h-full items-center justify-center p-6">
        <div className="max-w-md text-center">
          <CircleDashed className="mx-auto size-8 text-faint" />
          <h3 className="mt-3 text-[13px] font-medium text-ink">Patch verification has not run</h3>
          <p className="mt-1 text-[11px] leading-4 text-muted">The proposed diff can still be inspected. Run the repair loop with a trusted test command, or use --verify-patch to check applicability in a temporary checkout.</p>
        </div>
      </div>
    );
  }
  const steps = [
    {
      title: "Failing behavior reproduced",
      detail: verification.failingBefore === null ? "No pre-patch test run was recorded." : verification.failingBefore ? "The regression test failed before the repair." : "The test did not fail before the repair, so the patch may not address the reported symptom.",
      state: verification.failingBefore === null ? "neutral" : verification.failingBefore ? "pass" : "warn",
      icon: FlaskConical
    },
    {
      title: "Patch applied in isolation",
      detail: verification.patchApplied ? `Unified diff applied cleanly in ${verification.isolatedPath}.` : verification.status === "not-run" ? "The diff was not tried, because an earlier step failed." : "The diff did not apply cleanly.",
      state: verification.patchApplied ? "pass" : verification.status === "not-run" ? "neutral" : "fail",
      icon: FileCheck2
    },
    {
      title: "Regression suite after repair",
      detail: verification.passingAfter ? "The trusted test command exited successfully." : verification.testsRun ? "The test command still fails after the patch." : "No reviewed test run was recorded.",
      state: verification.passingAfter ? "pass" : verification.testsRun ? "fail" : "neutral",
      icon: CheckCircle2
    }
  ];

  return (
    <div className="h-full overflow-auto p-4">
      <div className="mx-auto max-w-4xl">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-[14px] font-medium text-ink">Patch verification</h2>
              <Badge variant={verification.status === "passed" ? "green" : verification.status === "failed" || verification.status === "patch-invalid" ? "red" : "outline"}>{verification.status}</Badge>
            </div>
            <p className="mono mt-1 text-[10px] text-faint">{verification.command ?? "patch applicability only"}</p>
          </div>
          <div className="mono text-right text-[10px] text-faint">
            <div>{verification.durationMs.toLocaleString()} ms</div>
            <div>{new Date(verification.checkedAt).toLocaleString()}</div>
          </div>
        </div>

        <div className="mt-5 space-y-0">
          {steps.map((step, index) => {
            const Icon = step.icon;
            return (
              <div key={step.title} className="grid grid-cols-[28px_minmax(0,1fr)] gap-3">
                <div className="flex flex-col items-center">
                  <div className={`flex size-7 items-center justify-center rounded-full border ${stateClasses(step.state)}`}><Icon className="size-3.5" /></div>
                  {index < steps.length - 1 && <div className="min-h-10 w-px flex-1 bg-line" />}
                </div>
                <div className="pb-6 pt-0.5">
                  <div className="flex items-center gap-2">
                    <h3 className="text-[12px] font-medium text-ink">{step.title}</h3>
                    <StatusIcon state={step.state} />
                  </div>
                  <p className="mt-1 text-[11px] leading-4 text-muted">{step.detail}</p>
                </div>
              </div>
            );
          })}
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          <Terminal title="stdout" content={verification.stdout || "(empty)"} />
          <Terminal title="stderr" content={verification.stderr || "(empty)"} />
        </div>
      </div>
    </div>
  );
}

function Terminal({ title, content }: { title: string; content: string }) {
  return (
    <section className="overflow-hidden rounded border border-line bg-[#080b0f]">
      <div className="flex items-center gap-2 border-b border-line bg-panel px-3 py-2 text-[10px] text-faint"><TerminalSquare className="size-3" /> {title}</div>
      <pre className="mono max-h-56 overflow-auto whitespace-pre-wrap p-3 text-[10px] leading-4 text-muted">{content}</pre>
    </section>
  );
}

function stateClasses(state: string): string {
  if (state === "pass") return "border-green/30 bg-green/10 text-green";
  if (state === "fail") return "border-red/30 bg-red/10 text-red";
  if (state === "warn") return "border-amber/30 bg-amber/10 text-amber";
  return "border-line bg-white/[0.03] text-faint";
}

function StatusIcon({ state }: { state: string }) {
  if (state === "pass") return <CheckCircle2 className="size-3 text-green" />;
  if (state === "fail") return <XCircle className="size-3 text-red" />;
  return null;
}
