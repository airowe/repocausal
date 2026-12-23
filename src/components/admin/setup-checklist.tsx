import { CheckCircle2, CircleAlert, CircleDashed } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { SetupCheck } from "@/lib/runtime/setup-checks";

export type { SetupCheck } from "@/lib/runtime/setup-checks";

export function SetupChecklist({ checks }: { checks: SetupCheck[] }) {
  const ready = checks.filter((check) => check.status === "ready").length;
  return (
    <section aria-labelledby="setup-checklist-title" className="panel rounded-lg p-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 id="setup-checklist-title" className="text-[12px] font-medium text-ink">First-run checklist</h2>
          <p className="mt-1 text-[10px] text-faint">Configuration that changes whether the inbox, integrations and deployment are usable.</p>
        </div>
        <Badge variant={ready === checks.length ? "green" : "outline"}>{ready}/{checks.length} ready</Badge>
      </div>
      <div className="mt-3 grid gap-2 md:grid-cols-2">
        {checks.map((check) => (
          <div key={check.label} className="flex items-start gap-2 rounded border border-line bg-[#0a0d12] p-2.5">
            {check.status === "ready" ? <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-green" /> : check.status === "blocked" ? <CircleAlert className="mt-0.5 size-3.5 shrink-0 text-red" /> : <CircleDashed className="mt-0.5 size-3.5 shrink-0 text-amber" />}
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-medium text-ink">{check.label}</div>
              <p className="mt-0.5 text-[9px] leading-4 text-faint">{check.detail}</p>
              {check.status !== "ready" && check.action && (
                <div className="mt-1.5 space-y-1 border-t border-line/60 pt-1.5">
                  {check.action.env && (
                    <div className="mono break-all text-[8px] text-cyan">{check.action.env}{check.action.example ? `=${check.action.example}` : ""}</div>
                  )}
                  {check.action.command && (
                    <pre className="mono overflow-x-auto rounded bg-black/25 px-1.5 py-1 text-[8px] text-muted">{check.action.command}</pre>
                  )}
                  {check.action.docHref && (
                    <a href={check.action.docHref} target="_blank" rel="noreferrer" className="inline-block text-[8px] text-cyan hover:underline">
                      {check.action.docLabel ?? "Documentation"} ↗
                    </a>
                  )}
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
