import { CheckCircle2, CircleAlert, CircleDashed } from "lucide-react";
import { Badge } from "@/components/ui/badge";

export interface SetupCheck {
  label: string;
  detail: string;
  status: "ready" | "recommended" | "blocked";
}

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
            <div className="min-w-0">
              <div className="text-[10px] font-medium text-ink">{check.label}</div>
              <p className="mt-0.5 text-[9px] leading-4 text-faint">{check.detail}</p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
