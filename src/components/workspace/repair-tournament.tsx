import { ArrowUpRight, Crown, FlaskConical, GitCommitHorizontal, ShieldAlert } from "lucide-react";
import type { AnalysisMode, IncidentAnalysis } from "@/lib/contracts";
import { buildRepairTournament, type RepairVerdict } from "@/lib/analysis/comparison-insights";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export function RepairTournament({ incidents, onOpenMode }: { incidents: IncidentAnalysis[]; onOpenMode?: (mode: AnalysisMode) => void }) {
  const tournament = buildRepairTournament(incidents);
  if (!tournament) return null;
  return (
    <section className="panel overflow-hidden rounded-lg" aria-label="Repair tournament">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-line px-3 py-2">
        <div>
          <div className="flex items-center gap-2">
            <FlaskConical className="size-3.5 text-cyan" />
            <h3 className="text-[11px] font-medium text-ink">Repair tournament</h3>
            <Badge variant="outline">{tournament.candidates.length} proposals</Badge>
          </div>
          <p className="mt-0.5 text-[9px] text-faint">Ranked by verified behavior, root-cause agreement, patch scope, and whether the repair touches the decisive file.</p>
        </div>
        <Badge variant={tournament.verifiedCount > 1 ? "amber" : "green"}>{tournament.verifiedCount} verified</Badge>
      </div>
      {tournament.divergentVerifiedRepairs && (
        <div className="flex items-start gap-2 border-b border-amber/20 bg-amber/[0.045] px-3 py-2 text-[9px] leading-3.5 text-amber">
          <ShieldAlert className="mt-0.5 size-3 shrink-0" />
          More than one repair passes the regression with different patch sets. A green test does not identify the intended architectural layer by itself.
        </div>
      )}
      <div className="grid gap-px bg-line lg:grid-cols-3">
        {tournament.candidates.map((candidate, index) => (
          <article key={candidate.id} className="bg-panel p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="mono flex items-center gap-1 text-[9px] text-faint">#{index + 1} {modeLabel(candidate.mode)}</span>
              <Badge variant={verdictVariant(candidate.verdict)}>{candidate.verdict === "winner" ? <><Crown className="size-2.5" /> winner</> : candidate.verdict.replace("-", " ")}</Badge>
            </div>
            <div className={cn("mono mt-2 truncate rounded border px-2 py-1 text-[8px]", candidate.rootCauseMatchesReference ? "border-green/20 bg-green/[0.04] text-green" : "border-red/20 bg-red/[0.04] text-red")} title={candidate.rootCausePath}>
              {candidate.rootCausePath}
            </div>
            <div className="mt-2 grid grid-cols-2 gap-1.5">
              <Mini label="verified" value={candidate.verified ? "yes" : "no"} tone={candidate.verified ? "green" : "red"} />
              <Mini label="applies" value={candidate.patchApplicable ? "yes" : "no"} tone={candidate.patchApplicable ? "green" : "red"} />
              <Mini label="decisive" value={candidate.touchesDecisiveFile ? "touched" : "missed"} tone={candidate.touchesDecisiveFile ? "green" : "amber"} />
              <Mini label="risk" value={candidate.risk} tone={candidate.risk === "low" ? "green" : candidate.risk === "high" ? "red" : "amber"} />
            </div>
            <div className="mt-2 border-t border-line pt-2">
              <div className="text-[8px] uppercase tracking-[0.08em] text-faint">Patch surface</div>
              <div className="mt-1 space-y-1">
                {candidate.patchFiles.length > 0 ? candidate.patchFiles.map((file) => (
                  <div key={file} className="mono flex items-center gap-1 truncate text-[8px] text-muted" title={file}><GitCommitHorizontal className="size-2.5 shrink-0 text-faint" />{file}</div>
                )) : <div className="text-[8px] text-red">No parsed patch paths.</div>}
              </div>
            </div>
            <div className="mt-2 flex items-center justify-between">
              <span className="mono text-[8px] text-faint">rank score {candidate.score}</span>
              {onOpenMode && <button onClick={() => onOpenMode(candidate.mode)} className="flex items-center gap-1 text-[8px] text-muted hover:text-ink">Open repair <ArrowUpRight className="size-2.5" /></button>}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

function Mini({ label, value, tone }: { label: string; value: string; tone: "green" | "amber" | "red" }) {
  return <div className="rounded border border-line bg-[#0a0d12] px-1.5 py-1"><div className={cn("mono text-[8px]", tone === "green" ? "text-green" : tone === "amber" ? "text-amber" : "text-red")}>{value}</div><div className="text-[7px] uppercase text-faint">{label}</div></div>;
}

function verdictVariant(verdict: RepairVerdict) {
  if (verdict === "winner") return "green" as const;
  if (verdict === "verified-alternative") return "amber" as const;
  if (verdict === "applicable-review") return "cyan" as const;
  return "red" as const;
}

function modeLabel(mode: AnalysisMode): string {
  if (mode === "full-context") return "full";
  if (mode === "retrieval") return "retrieval";
  return "counterfactual";
}
