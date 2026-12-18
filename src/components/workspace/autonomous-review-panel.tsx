"use client";

import { useMemo } from "react";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  CircleDashed,
  Download,
  FileSearch,
  FlaskConical,
  GitBranch,
  ShieldCheck,
  XCircle
} from "lucide-react";
import type { DemoInvestigation } from "@/lib/demo/types";
import type { IncidentAnalysis } from "@/lib/contracts";
import { buildAutonomousReview, type ReviewDecision, type ReviewStatus } from "@/lib/analysis/autonomous-review";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn, formatPercent } from "@/lib/utils";

interface AutonomousReviewPanelProps {
  investigations: DemoInvestigation[];
  activeIndex: number;
  activeAnalysis?: IncidentAnalysis;
  onSelectCase: (index: number) => void;
}

export function AutonomousReviewPanel({ investigations, activeIndex, activeAnalysis, onSelectCase }: AutonomousReviewPanelProps) {
  const reviews = useMemo(() => investigations.map((investigation, index) => ({
    investigation,
    review: buildAutonomousReview(index === activeIndex && activeAnalysis ? activeAnalysis : investigation.analysis)
  })), [activeAnalysis, activeIndex, investigations]);
  const active = reviews[activeIndex] ?? reviews[0];
  if (!active) return null;
  const { review, investigation } = active;
  const critic = investigation.critic ?? null;
  const consensus = critic
    ? critic.verdict === "accept" && review.decision === "accept"
      ? "aligned"
      : critic.verdict === "reject" && review.decision === "reject"
        ? "aligned"
        : "divergent"
    : "local only";
  const queue = [...reviews].sort((left, right) =>
    decisionRank(left.review.decision) - decisionRank(right.review.decision) || right.review.riskScore - left.review.riskScore
  );

  return (
    <div className="h-full overflow-auto p-4">
      <div className="mx-auto max-w-6xl space-y-4">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="flex size-7 items-center justify-center rounded border border-cyan/25 bg-cyan/10 text-cyan"><Bot className="size-4" /></span>
              <h2 className="text-[14px] font-medium text-ink">Huse</h2>
              <span className="text-[11px] text-muted">Autonomous local review</span>
              <Badge variant={decisionVariant(review.decision)}>{review.decision}</Badge>
              <Badge variant="outline">no API call</Badge>
            </div>
            <p className="mt-1 max-w-3xl text-[11px] leading-4 text-muted">{review.summary}</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-4 rounded border border-line bg-white/[0.02] px-3 py-2">
              <Metric label="confidence" value={formatPercent(review.confidence)} />
              <Metric label="risk" value={`${review.riskScore}`} tone={review.riskScore >= 60 ? "red" : review.riskScore >= 20 ? "amber" : "green"} />
              <Metric label="case" value={investigation.analysis.caseId ?? "local"} />
            </div>
            <Button variant="secondary" size="sm" onClick={() => exportAuditBundle(investigation.analysis, review, critic)}><Download /> Audit bundle</Button>
          </div>
        </header>

        {critic && (
          <section className="panel flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2">
            <div className="flex min-w-0 items-center gap-2">
              <Bot className="size-3.5 text-cyan" />
              <span className="text-[10px] font-medium text-ink">Savant critic</span>
              <Badge variant={critic.verdict === "accept" ? "green" : critic.verdict === "reject" ? "red" : "amber"}>{critic.verdict}</Badge>
              <span className="mono text-[9px] text-faint">{formatPercent(critic.confidence)} confidence · {critic.risks.length} risks</span>
            </div>
            <Badge variant={consensus === "aligned" ? "green" : consensus === "divergent" ? "red" : "outline"}>{consensus}</Badge>
          </section>
        )}

        <section className="panel overflow-hidden rounded-lg">
          <div className="flex items-center justify-between border-b border-line px-3 py-2">
            <span className="text-[10px] uppercase tracking-[0.1em] text-faint">Huse autonomy trace</span>
            <span className="mono text-[9px] text-faint">deterministic critic · {analysisLabel(investigation)}</span>
          </div>
          <div className="grid gap-px bg-line sm:grid-cols-2 lg:grid-cols-6">
            {review.trace.map((step, index) => (
              <div key={step.id} className="bg-panel p-3">
                <div className="flex items-center gap-1.5">
                  <StatusIcon status={step.status} />
                  <span className="mono text-[9px] text-faint">{String(index + 1).padStart(2, "0")}</span>
                  <span className="text-[10px] font-medium text-ink">{step.label}</span>
                </div>
                <p className="mt-1.5 line-clamp-2 text-[9px] leading-3.5 text-faint">{step.detail}</p>
              </div>
            ))}
          </div>
        </section>

        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(280px,0.75fr)]">
          <section className="panel rounded-lg">
            <div className="flex items-center justify-between border-b border-line px-3 py-2">
              <span className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.1em] text-faint"><ShieldCheck className="size-3 text-green" /> Checks</span>
              <span className="mono text-[9px] text-faint">{review.checks.filter((item) => item.status === "pass").length}/{review.checks.length} pass</span>
            </div>
            <div className="divide-y divide-line">
              {review.checks.map((check) => (
                <div key={check.id} className="flex items-start gap-2 px-3 py-2">
                  <StatusIcon status={check.status} className="mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-medium text-ink">{check.label}</span>
                      <span className={cn("mono text-[8px] uppercase", statusText(check.status))}>{check.status}</span>
                    </div>
                    <p className="mt-0.5 text-[9px] leading-3.5 text-faint">{check.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="panel rounded-lg">
            <div className="flex items-center justify-between border-b border-line px-3 py-2">
              <span className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.1em] text-faint"><FlaskConical className="size-3 text-cyan" /> Test impact map</span>
              <Badge variant={review.testImpact.coverageStatus === "verified" ? "green" : review.testImpact.coverageStatus === "proposed" ? "amber" : "red"}>{review.testImpact.coverageStatus}</Badge>
            </div>
            <div className="space-y-3 p-3">
              <div className="grid grid-cols-3 gap-2">
                <ImpactMetric label="blast radius" value={`${review.testImpact.blastRadius}`} />
                <ImpactMetric label="tests" value={`${review.testImpact.testFiles.length}`} />
                <ImpactMetric label="confidence" value={formatPercent(review.testImpact.confidence)} />
              </div>
              <div>
                <div className="text-[9px] uppercase tracking-[0.08em] text-faint">Impacted areas</div>
                <div className="mt-1 flex flex-wrap gap-1">
                  {review.testImpact.impactedAreas.map((area) => <Badge key={area} variant="outline">{area}</Badge>)}
                </div>
              </div>
              <div>
                <div className="text-[9px] uppercase tracking-[0.08em] text-faint">Test files</div>
                <div className="mt-1 space-y-1">
                  {review.testImpact.testFiles.length > 0 ? review.testImpact.testFiles.map((file) => <PathRow key={file} path={file} />) : <p className="text-[9px] text-red">No protective test identified.</p>}
                </div>
              </div>
              <div>
                <div className="text-[9px] uppercase tracking-[0.08em] text-faint">Recommended command</div>
                <div className="mono mt-1 overflow-x-auto rounded border border-line bg-[#080b0f] px-2 py-1.5 text-[9px] text-muted">{review.testImpact.recommendedCommand ?? "No command recorded"}</div>
              </div>
            </div>
          </section>
        </div>

        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <section className="panel rounded-lg">
            <div className="flex items-center justify-between border-b border-line px-3 py-2">
              <span className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.1em] text-faint"><AlertTriangle className="size-3 text-amber" /> Findings</span>
              <span className="mono text-[9px] text-faint">{review.findings.length}</span>
            </div>
            <div className="divide-y divide-line">
              {review.findings.length > 0 ? review.findings.map((finding) => (
                <div key={finding.id} className="p-3">
                  <div className="flex items-center gap-2">
                    <Badge variant={severityVariant(finding.severity)}>{finding.severity}</Badge>
                    <span className="text-[10px] font-medium text-ink">{finding.title}</span>
                  </div>
                  <p className="mt-1 text-[9px] leading-3.5 text-muted">{finding.detail}</p>
                  <p className="mt-1.5 flex items-start gap-1 text-[9px] leading-3.5 text-faint"><GitBranch className="mt-0.5 size-2.5 shrink-0" /> {finding.recommendation}</p>
                </div>
              )) : <div className="p-4 text-center text-[10px] text-green">No review findings.</div>}
            </div>
          </section>

          <section className="panel rounded-lg">
            <div className="flex items-center justify-between border-b border-line px-3 py-2">
              <span className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.1em] text-faint"><FileSearch className="size-3 text-amber" /> Triage queue</span>
              <span className="mono text-[9px] text-faint">{queue.length} incidents</span>
            </div>
            <div className="divide-y divide-line">
              {queue.map(({ investigation: item, review: itemReview }, index) => {
                const itemIndex = investigations.findIndex((candidate) => candidate.analysis.id === item.analysis.id);
                return (
                  <button key={item.analysis.id} onClick={() => onSelectCase(itemIndex)} className={cn("flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-white/[0.025]", itemIndex === activeIndex && "bg-cyan/[0.035]")}>
                    <span className="mono w-5 text-[9px] text-faint">{index + 1}</span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="mono text-[9px] text-amber">{item.analysis.caseId ?? "LOCAL"}</span>
                        <span className="truncate text-[10px] text-muted">{item.analysis.title}</span>
                      </div>
                      <div className="mono mt-0.5 text-[8px] text-faint">risk {itemReview.riskScore} · {itemReview.findings.length} findings</div>
                    </div>
                    <Badge variant={decisionVariant(itemReview.decision)}>{itemReview.decision}</Badge>
                  </button>
                );
              })}
            </div>
          </section>
        </div>

        <section className="rounded border border-line bg-white/[0.02] p-3">
          <div className="flex items-center gap-1.5 text-[10px] font-medium text-ink"><Bot className="size-3 text-cyan" /> Next actions</div>
          <ul className="mt-2 space-y-1">
            {review.nextActions.map((action) => <li key={action} className="flex items-start gap-1.5 text-[9px] leading-3.5 text-muted"><CircleDashed className="mt-0.5 size-2.5 shrink-0 text-faint" /> {action}</li>)}
          </ul>
        </section>
      </div>
    </div>
  );
}

function Metric({ label, value, tone }: { label: string; value: string; tone?: "green" | "amber" | "red" }) {
  return <div className="text-right"><div className={cn("mono text-[13px]", tone === "red" ? "text-red" : tone === "amber" ? "text-amber" : tone === "green" ? "text-green" : "text-ink")}>{value}</div><div className="text-[8px] uppercase tracking-[0.08em] text-faint">{label}</div></div>;
}

function ImpactMetric({ label, value }: { label: string; value: string }) {
  return <div className="rounded border border-line bg-[#0a0d12] p-2"><div className="mono text-[12px] text-ink">{value}</div><div className="mt-0.5 text-[8px] uppercase text-faint">{label}</div></div>;
}

function PathRow({ path }: { path: string }) {
  return <div className="mono truncate rounded border border-line bg-[#0a0d12] px-2 py-1 text-[8px] text-muted" title={path}>{path}</div>;
}

function StatusIcon({ status, className }: { status: ReviewStatus; className?: string }) {
  if (status === "pass") return <CheckCircle2 className={cn("size-3 text-green", className)} />;
  if (status === "warn") return <AlertTriangle className={cn("size-3 text-amber", className)} />;
  return <XCircle className={cn("size-3 text-red", className)} />;
}

function statusText(status: ReviewStatus): string {
  return status === "pass" ? "text-green" : status === "warn" ? "text-amber" : "text-red";
}

function decisionVariant(decision: ReviewDecision) {
  return decision === "accept" ? "green" as const : decision === "review" ? "amber" as const : "red" as const;
}

function severityVariant(severity: string) {
  if (severity === "critical" || severity === "high") return "red" as const;
  if (severity === "medium") return "amber" as const;
  if (severity === "low") return "cyan" as const;
  return "outline" as const;
}

function decisionRank(decision: ReviewDecision): number {
  return decision === "reject" ? 0 : decision === "review" ? 1 : 2;
}

function analysisLabel(investigation: DemoInvestigation): string {
  return investigation.analysis.provenance.mode === "fixture" ? "curated fixture" : investigation.analysis.provenance.label;
}

function exportAuditBundle(analysis: IncidentAnalysis, review: ReturnType<typeof buildAutonomousReview>, critic: DemoInvestigation["critic"]) {
  const bundle = {
    schemaVersion: "repocausal.audit-bundle.v1",
    exportedAt: new Date().toISOString(),
    incident: analysis,
    autonomousReview: review,
    savantCritique: critic ?? null
  };
  const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${analysis.caseId ?? analysis.id}-audit-bundle.json`;
  anchor.click();
  URL.revokeObjectURL(url);
}
