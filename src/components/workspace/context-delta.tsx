import { AlertTriangle, Check, Files, GitCompareArrows, Layers3, X } from "lucide-react";
import type { AnalysisMode, IncidentAnalysis } from "@/lib/contracts";
import { buildContextDelta } from "@/lib/analysis/comparison-insights";
import { Badge } from "@/components/ui/badge";
import { cn, formatNumber } from "@/lib/utils";

export function ContextDelta({ incidents, onOpenMode }: { incidents: IncidentAnalysis[]; onOpenMode?: (mode: AnalysisMode) => void }) {
  const delta = buildContextDelta(incidents);
  if (!delta) return null;
  return (
    <section className="panel overflow-hidden rounded-lg" aria-label="Context delta">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-line px-3 py-2">
        <div>
          <div className="flex items-center gap-2">
            <GitCompareArrows className="size-3.5 text-cyan" />
            <h3 className="text-[11px] font-medium text-ink">Context delta</h3>
            <Badge variant="outline">{delta.differingFiles.length} differing files</Badge>
          </div>
          <p className="mt-0.5 text-[9px] text-faint">What each policy could see before it reasoned. Ground truth is not part of the comparison.</p>
        </div>
        <Badge variant={delta.fullOnlyCount > 0 ? "amber" : "green"}>{delta.fullOnlyCount} visible only with full context</Badge>
      </div>
      <div className="grid gap-px bg-line md:grid-cols-3">
        {delta.modes.map((mode) => (
          <article key={mode.id} className="bg-panel p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-medium text-ink">{modeLabel(mode.mode)}</span>
              <Badge variant={mode.decisivePresent ? "green" : "red"}>{mode.decisivePresent ? "decisive file present" : "decisive file missing"}</Badge>
            </div>
            <div className="mono mt-2 space-y-1 text-[9px] text-faint">
              <div className="flex items-center justify-between"><span className="flex items-center gap-1"><Files className="size-2.5" /> files</span><span className="text-muted">{mode.fileCount}</span></div>
              <div className="flex items-center justify-between"><span className="flex items-center gap-1"><Layers3 className="size-2.5" /> input</span><span className="text-muted">{mode.inputTokens ? `${formatNumber(mode.inputTokens)} tok` : "n/a"}</span></div>
              <div className="flex items-center justify-between"><span>repair</span><span className={mode.verifiedRepair ? "text-green" : "text-red"}>{mode.verifiedRepair ? "verified" : "not verified"}</span></div>
            </div>
            <div className="mono mt-2 truncate rounded border border-line bg-[#0a0d12] px-2 py-1 text-[8px] text-cyan" title={mode.diagnosedPath}>diagnosed · {mode.diagnosedPath}</div>
            {onOpenMode && <button onClick={() => onOpenMode(mode.mode)} className="mt-2 text-[8px] text-muted hover:text-ink">Open replay →</button>}
          </article>
        ))}
      </div>
      <div className="border-t border-line">
        <div className="flex items-center justify-between bg-panel-raised px-3 py-2">
          <span className="text-[9px] uppercase tracking-[0.1em] text-faint">File visibility matrix</span>
          <span className="mono truncate text-[8px] text-amber" title={delta.decisivePath}>decisive · {delta.decisivePath}</span>
        </div>
        <div className="max-h-64 overflow-auto">
          <table className="w-full min-w-[520px] text-left text-[9px]">
            <thead className="sticky top-0 bg-panel text-faint">
              <tr>
                <th className="px-3 py-1.5 font-medium">Path</th>
                {delta.modes.map((mode) => <th key={mode.mode} className="w-24 px-2 py-1.5 text-center font-medium">{modeLabel(mode.mode)}</th>)}
              </tr>
            </thead>
            <tbody>
              {delta.differingFiles.map((file) => (
                <tr key={file.path} className={cn("border-t border-line/70", file.decisive && "bg-amber/[0.035]")}>
                  <td className="mono max-w-[320px] truncate px-3 py-1.5 text-muted" title={file.path}>
                    <span className="flex items-center gap-1.5">{file.decisive && <AlertTriangle className="size-2.5 shrink-0 text-amber" />}<span className="truncate">{file.path}</span></span>
                  </td>
                  {delta.modes.map((mode) => (
                    <td key={mode.mode} className="px-2 py-1.5 text-center">
                      {file.present[mode.mode] ? <Check className="mx-auto size-3 text-green" /> : <X className="mx-auto size-3 text-faint" />}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

function modeLabel(mode: AnalysisMode): string {
  if (mode === "full-context") return "Full context";
  if (mode === "retrieval") return "Top two";
  return "Root file removed";
}
