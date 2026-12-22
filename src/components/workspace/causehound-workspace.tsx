"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  BarChart3,
  Bot,
  FileCode2,
  FileDiff,
  FlaskConical,
  GitFork,
  Inbox,
  Layers3,
  ListTree,
  Users
} from "lucide-react";
import type { CausalNode, IncidentAnalysis } from "@/lib/contracts";
import type { DemoDataset, DemoInvestigation, ReplayLinkState } from "@/lib/demo/types";
import type { StoredIncident } from "@/lib/intake/types";
import { Topbar } from "./topbar";
import { IncidentHeader } from "./incident-header";
import { RepositorySidebar } from "./repository-sidebar";
import { EvidencePanel } from "./evidence-panel";
import { CausalGraph } from "@/components/graph/causal-graph";
import { CausalPathPanel } from "@/components/graph/causal-path-panel";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { buildJudgeSteps, isWorkspaceTab, JudgeMode, type JudgeStep, type WorkspaceTab } from "@/components/judge/judge-mode";
import { buildAutonomousReview } from "@/lib/analysis/autonomous-review";
import { buildContextDelta, buildRepairTournament } from "@/lib/analysis/comparison-insights";

const SourceViewer = dynamic(() => import("@/components/inspector/source-viewer").then((mod) => mod.SourceViewer), {
  loading: () => <PanelLoading label="source viewer" />
});
const PatchPanel = dynamic(() => import("./patch-panel").then((mod) => mod.PatchPanel), {
  loading: () => <PanelLoading label="patch" />
});
const VerificationTimeline = dynamic(() => import("./verification-timeline").then((mod) => mod.VerificationTimeline), {
  loading: () => <PanelLoading label="verification" />
});
const ContextReceiptPanel = dynamic(() => import("./context-receipt-panel").then((mod) => mod.ContextReceiptPanel), {
  loading: () => <PanelLoading label="context receipt" />
});
const BenchmarkComparison = dynamic(() => import("./benchmark-comparison").then((mod) => mod.BenchmarkComparison), {
  loading: () => <PanelLoading label="comparison" />
});
const AutonomousReviewPanel = dynamic(() => import("./autonomous-review-panel").then((mod) => mod.AutonomousReviewPanel), {
  loading: () => <PanelLoading label="autonomous review" />
});
const OwnershipPanel = dynamic(() => import("./ownership-panel").then((mod) => mod.OwnershipPanel), {
  loading: () => <PanelLoading label="ownership" />
});
const LiveAnalysisDialog = dynamic(() => import("@/components/live/live-analysis-dialog").then((mod) => mod.LiveAnalysisDialog));

function PanelLoading({ label }: { label: string }) {
  return <div className="flex h-full min-h-40 items-center justify-center text-[10px] text-faint">Loading {label}…</div>;
}

export function CausehoundWorkspace({ dataset, initialState, initialIntake }: { dataset: DemoDataset; initialState?: ReplayLinkState; initialIntake?: StoredIncident | null }) {
  const linkedIndex = initialState?.caseId
    ? dataset.investigations.findIndex((item) => item.analysis.caseId === initialState.caseId)
    : -1;
  const initialIndex = linkedIndex >= 0 ? linkedIndex : 0;
  const initialAnalysis = dataset.investigations[initialIndex]?.analysis;
  const [investigations, setInvestigations] = useState<DemoInvestigation[]>(dataset.investigations);
  const [selectedIndex, setSelectedIndex] = useState(initialIndex);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>(() => isWorkspaceTab(initialState?.tab) ? initialState.tab : "graph");
  const [selectedEvidenceId, setSelectedEvidenceId] = useState<string | null>(() => initialAnalysis?.evidence.find((item) => item.id === initialState?.evidenceId)?.id ?? initialAnalysis?.evidence[0]?.id ?? null);
  const [selectedFilePath, setSelectedFilePath] = useState(() => initialAnalysis?.rootCause.filePath ?? "");
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [judgeOpen, setJudgeOpen] = useState(false);
  const [judgeReveal, setJudgeReveal] = useState<number | undefined>(undefined);
  const [liveOpen, setLiveOpen] = useState(false);
  const liveReturnFocusRef = useRef<HTMLElement | null>(null);
  const openLive = useCallback(() => {
    liveReturnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setLiveOpen(true);
  }, []);

  const [variant, setVariant] = useState<IncidentAnalysis | null>(null);
  const base = investigations[selectedIndex] ?? investigations[0];
  const current = variant && variant.caseId === base?.analysis.caseId && !judgeOpen ? { ...base, analysis: variant } : base;
  const analysis = current?.analysis;
  const sources = Object.fromEntries((analysis?.contextReceipt.filesIncluded ?? [])
    .filter(file => Object.hasOwn(current.sources, file.path))
    .map(file => [file.path,current.sources[file.path]]));
  const activeCaseId = analysis?.caseId ?? null;

  const selectCase = useCallback((index: number) => {
    const next = investigations[index];
    if (!next) return;
    setVariant(null);
    setSelectedIndex(index);
    setActiveTab("graph");
    setSelectedEvidenceId(next.analysis.evidence[0]?.id ?? null);
    setSelectedFilePath(next.analysis.rootCause.filePath);
    setSelectedNodeId(null);
    setJudgeReveal(undefined);
  }, [investigations]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (activeCaseId) params.set("case", activeCaseId); else params.delete("case");
    params.set("tab", activeTab);
    if (selectedEvidenceId) params.set("evidence", selectedEvidenceId); else params.delete("evidence");
    const query = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`);
  }, [activeCaseId, activeTab, selectedEvidenceId]);

  const copyLink = useCallback(async () => {
    const params = new URLSearchParams();
    if (activeCaseId) params.set("case", activeCaseId);
    params.set("tab", activeTab);
    if (selectedEvidenceId) params.set("evidence", selectedEvidenceId);
    const url = `${window.location.origin}${window.location.pathname}?${params.toString()}`;
    window.history.replaceState(null, "", url);
    await navigator.clipboard.writeText(url);
  }, [activeCaseId, activeTab, selectedEvidenceId]);

  const openVariant = useCallback((item: IncidentAnalysis) => {
    setVariant(item);
    setSelectedFilePath(item.rootCause.filePath);
    setSelectedEvidenceId(item.evidence[0]?.id ?? null);
    setSelectedNodeId(null);
    setActiveTab("graph");
  }, []);

  const selectEvidence = useCallback((id: string) => {
    const evidence = analysis?.evidence.find((item) => item.id === id);
    setSelectedEvidenceId(id);
    if (evidence) setSelectedFilePath(evidence.filePath);
    setActiveTab("source");
  }, [analysis]);

  const selectFile = useCallback((path: string) => {
    setSelectedFilePath(path);
    const evidence = analysis?.evidence.find((item) => item.filePath === path);
    if (evidence) setSelectedEvidenceId(evidence.id);
    setActiveTab("source");
  }, [analysis]);

  const selectNode = useCallback((node: CausalNode) => {
    setSelectedNodeId(node.id);
    if (node.filePath) {
      const evidence = analysis?.evidence.find((item) => item.filePath === node.filePath);
      if (evidence) setSelectedEvidenceId(evidence.id);
      setSelectedFilePath(node.filePath);
      setActiveTab("source");
    }
  }, [analysis]);

  const applyJudgeStep = useCallback((step: JudgeStep) => {
    setSelectedIndex(step.caseIndex);
    setActiveTab(step.tab);
    setJudgeReveal(step.revealCount);
    setSelectedNodeId(null);
    const next = investigations[step.caseIndex]?.analysis;
    if (!next) return;
    if (step.evidenceIndex !== undefined) {
      const evidence = next.evidence[step.evidenceIndex];
      if (evidence) {
        setSelectedEvidenceId(evidence.id);
        setSelectedFilePath(evidence.filePath);
      }
    } else {
      setSelectedEvidenceId(next.evidence.find(item => item.filePath === next.rootCause.filePath)?.id ?? null);
      setSelectedFilePath(next.rootCause.filePath);
    }
  }, [investigations]);

  const openJudge = useCallback(() => {
    setVariant(null);
    setJudgeReveal(undefined);
    applyJudgeStep(buildJudgeSteps(investigations)[0]);
    setJudgeOpen(true);
  }, [applyJudgeStep, investigations]);

  useEffect(() => {
    const onKeydown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable=true]")) return;
      if (event.key === "Escape") {
        setJudgeOpen(false);
        setLiveOpen(false);
        return;
      }
      if (judgeOpen || liveOpen) return;
      if (event.metaKey || event.ctrlKey || event.altKey) {
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k" && window.innerWidth >= 1024) {
          event.preventDefault();
          document.getElementById("repo-filter")?.focus();
        }
        return;
      }
      if (event.key === "[") selectCase(Math.max(0, selectedIndex - 1));
      if (event.key === "]") selectCase(Math.min(investigations.length - 1, selectedIndex + 1));
      const tabKeys: Record<string, WorkspaceTab> = { g: "graph", s: "source", p: "patch", v: "verification", c: "context", b: "compare", e: "evidence", r: "review", o: "ownership" };
      const tab = tabKeys[event.key.toLowerCase()];
      if (tab) setActiveTab(tab);
      if ((event.key === "j" || event.key === "k") && analysis) {
        const index = Math.max(0, analysis.evidence.findIndex((item) => item.id === selectedEvidenceId));
        const nextIndex = event.key === "j" ? Math.min(analysis.evidence.length - 1, index + 1) : Math.max(0, index - 1);
        const evidence = analysis.evidence[nextIndex];
        if (evidence) selectEvidence(evidence.id);
      }
    };
    window.addEventListener("keydown", onKeydown);
    return () => window.removeEventListener("keydown", onKeydown);
  }, [analysis, investigations.length, judgeOpen, liveOpen, selectedEvidenceId, selectedIndex, selectCase, selectEvidence]);

  if (!analysis) {
    return <div className="flex min-h-screen items-center justify-center text-muted">No investigations available.</div>;
  }

  const selectedEvidence = analysis.evidence.find((item) => item.id === selectedEvidenceId) ?? analysis.evidence[0] ?? null;

  return (
    <div className="flex min-h-screen flex-col bg-canvas lg:h-screen lg:overflow-hidden">
      <Topbar model={analysis.provenance.mode === "fixture" ? "Offline fixture" : analysis.provenance.model} onJudge={openJudge} onLive={openLive} />
      <IncidentHeader
        investigations={investigations.map((item,i) => i === selectedIndex ? current : item)}
        selectedIndex={selectedIndex}
        onSelectCase={selectCase}
        onJudge={openJudge}
        onExportMarkdown={() => exportMarkdown(analysis, [base.analysis, ...(base.alternatives ?? [])])}
        onExportJson={() => exportJson(analysis)}
        onCopyLink={copyLink}
      />

      {initialIntake && (
        <div className="flex flex-wrap items-center gap-2 border-b border-line bg-cyan/[0.035] px-3 py-1.5 text-[10px]">
          <Inbox className="size-3 text-cyan" />
          <span className="mono text-cyan">{initialIntake.source}</span>
          <span className="font-medium text-ink">{initialIntake.title}</span>
          <span className="text-faint">{initialIntake.severity} · {initialIntake.repositoryHint ?? "no repository hint"} · {initialIntake.occurrences}×</span>
          <button onClick={openLive} className="ml-auto rounded border border-cyan/30 bg-cyan/10 px-2 py-1 text-[9px] text-cyan hover:bg-cyan/15">Investigate intake</button>
        </div>
      )}

      {!judgeOpen && !!base.alternatives?.length && (
        <nav aria-label="Context policy" className="flex flex-wrap items-center gap-2 border-b border-line bg-panel px-3 py-1.5 text-[11px]">
          <span className="text-faint">Replay input</span>
          {[base.analysis, ...base.alternatives].map(item => (
            <button key={item.id} aria-pressed={item.id === analysis.id}
              className="rounded border border-line px-2 py-1 text-muted hover:text-ink aria-pressed:border-cyan/40 aria-pressed:text-cyan"
              onClick={() => openVariant(item)}>
              {variantLabel(item)} · {item.contextReceipt.filesIncluded.length} files
            </button>
          ))}
        </nav>
      )}
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)] lg:grid-cols-[230px_minmax(0,1fr)] xl:grid-cols-[230px_minmax(0,1fr)_330px]">
        <div className="hidden min-h-0 lg:flex"><RepositorySidebar analysis={analysis} selectedFilePath={selectedFilePath} onSelectFile={selectFile} onOpenReceipt={() => setActiveTab("context")} /></div>

        <main id="main-content" tabIndex={-1} className="min-h-0 min-w-0 bg-canvas max-lg:h-[70dvh]">
          <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as WorkspaceTab)} className="flex h-full min-h-0 flex-col">
            <TabsList className="shrink-0 justify-between overflow-x-auto px-2">
              <div className="flex items-center gap-1">
                <TabsTrigger value="graph"><GitFork className="size-3" /> Causal graph</TabsTrigger>
                <TabsTrigger value="source"><FileCode2 className="size-3" /> Source</TabsTrigger>
                <TabsTrigger value="patch"><FileDiff className="size-3" /> Patch</TabsTrigger>
                <TabsTrigger value="verification"><FlaskConical className="size-3" /> Verify</TabsTrigger>
                <TabsTrigger value="context"><Layers3 className="size-3" /> Context</TabsTrigger>
                <TabsTrigger value="compare"><BarChart3 className="size-3" /> Compare</TabsTrigger>
                <TabsTrigger value="review"><Bot className="size-3" /> Review</TabsTrigger>
                <TabsTrigger value="ownership"><Users className="size-3" /> Ownership</TabsTrigger>
                <TabsTrigger value="evidence" className="xl:hidden"><ListTree className="size-3" /> Evidence</TabsTrigger>
              </div>
              <div className="mono hidden items-center gap-2 pr-2 text-[9px] text-faint xl:flex">
                <span>{analysis.provenance.label}</span>
              </div>
            </TabsList>

            <TabsContent value="graph" className="min-h-0 flex-1 overflow-auto p-3">
              <div className="grid min-h-[420px] gap-3 xl:h-full xl:min-h-0 xl:grid-cols-[minmax(0,1fr)_300px]">
                <CausalGraph
                  nodes={analysis.causalChain.nodes}
                  edges={analysis.causalChain.edges}
                  selectedNodeId={selectedNodeId}
                  onSelectNode={selectNode}
                  revealCount={judgeOpen ? judgeReveal : undefined}
                  className="h-[420px] xl:h-full"
                />
                <CausalPathPanel
                  nodes={analysis.causalChain.nodes}
                  edges={analysis.causalChain.edges}
                  selectedNodeId={selectedNodeId}
                  onSelectNode={selectNode}
                />
              </div>
            </TabsContent>

            <TabsContent value="source" className="min-h-0 flex-1 p-3">
              <SourcePanel analysis={analysis} sources={sources} selectedFilePath={selectedFilePath} selectedEvidence={selectedEvidence} />
            </TabsContent>

            <TabsContent value="patch" className="min-h-0 flex-1">
              <PatchPanel analysis={analysis} critic={variant ? null : current.critic ?? null} />
            </TabsContent>

            <TabsContent value="verification" className="min-h-0 flex-1">
              <VerificationTimeline analysis={analysis} />
            </TabsContent>

            <TabsContent value="context" className="min-h-0 flex-1">
              <ContextReceiptPanel analysis={analysis} />
            </TabsContent>

            <TabsContent value="compare" className="min-h-0 flex-1">
              <BenchmarkComparison
                report={dataset.benchmarkReport}
                incidents={[base.analysis, ...base.alternatives ?? []]}
                onOpenIncident={openVariant}
              />
            </TabsContent>

            <TabsContent value="ownership" className="min-h-0 flex-1">
              <OwnershipPanel ownership={current.ownership} />
            </TabsContent>

            <TabsContent value="review" className="min-h-0 flex-1">
              <AutonomousReviewPanel investigations={investigations} activeIndex={selectedIndex} activeAnalysis={analysis} onSelectCase={selectCase} />
            </TabsContent>

            <TabsContent value="evidence" className="min-h-0 flex-1">
              <EvidencePanel analysis={analysis} selectedEvidenceId={selectedEvidenceId} onSelectEvidence={selectEvidence} />
            </TabsContent>
          </Tabs>
        </main>

        <div className="hidden min-h-0 xl:flex"><EvidencePanel analysis={analysis} selectedEvidenceId={selectedEvidenceId} onSelectEvidence={selectEvidence} /></div>
      </div>

      {judgeOpen && (
        <JudgeMode
          investigations={investigations}
          onClose={() => {
            setJudgeOpen(false);
            setJudgeReveal(undefined);
          }}
          onStep={applyJudgeStep}
          onExport={() => exportMarkdown(analysis, [base.analysis, ...(base.alternatives ?? [])])}
        />
      )}
      {liveOpen && (
        <LiveAnalysisDialog
          open
          onOpenChange={setLiveOpen}
          returnFocusRef={liveReturnFocusRef}
          defaultBugReport={initialIntake?.triage.suggestedQuery ?? analysis.bugReport}
          defaultRepositoryPath={initialIntake?.repositoryHint ?? ""}
          onComplete={(next, sources) => {
            const investigation: DemoInvestigation = { analysis: next, sources, manifest: null, retrievalPaths: [] };
            setInvestigations((items) => [...items, investigation]);
            setSelectedIndex(investigations.length);
            setActiveTab("graph");
            setSelectedEvidenceId(next.evidence[0]?.id ?? null);
            setSelectedFilePath(next.rootCause.filePath);
          }}
        />
      )}
    </div>
  );
}

function variantLabel(item: IncidentAnalysis): string {
  if (item.provenance.promptVersion.includes("trace")) return "Trace prompt";
  if (item.provenance.promptVersion.includes("falsify")) return "Falsify prompt";
  if (item.provenance.promptVersion.includes("critic")) return "Patch critic";
  if (item.provenance.analysisMode === "retrieval") return "Top two";
  if (item.provenance.analysisMode === "counterfactual") return "Root file removed";
  return "Full context";
}

function SourcePanel({
  analysis,
  sources,
  selectedFilePath,
  selectedEvidence
}: {
  analysis: IncidentAnalysis;
  sources: Record<string, string>;
  selectedFilePath: string;
  selectedEvidence: IncidentAnalysis["evidence"][number] | null;
}) {
  const [extra, setExtra] = useState<Record<string,string>>({});
  const isScale = analysis.caseId === "ZOD-01" && analysis.contextReceipt.filesIncluded.some(file=>file.path === selectedFilePath);
  const content = sources[selectedFilePath] ?? (isScale ? extra[selectedFilePath] : undefined);
  useEffect(() => {
    if (!isScale || content !== undefined) return;
    const controller = new AbortController();
    fetch("/zod-sources.json", {signal:controller.signal})
      .then(res => res.ok ? res.json() : {})
      .then(setExtra).catch(()=>{});
    return () => controller.abort();
  }, [isScale,content]);
  const evidenceForFile = selectedEvidence?.filePath === selectedFilePath
    ? selectedEvidence
    : analysis.evidence.find((item) => item.filePath === selectedFilePath);
  const path = selectedFilePath || analysis.rootCause.filePath;
  if (!content) {
    return (
      <div className="flex h-full flex-col overflow-hidden rounded-md border border-line bg-[#080b0f]">
        <div className="flex h-9 items-center justify-between border-b border-line bg-panel px-3">
          <span className="mono truncate text-[11px] text-muted">{path}</span>
          <span className="mono text-[9px] text-faint">{evidenceForFile?.verified ? "checked excerpt" : "source unavailable"}</span>
        </div>
        <pre className="mono flex-1 overflow-auto whitespace-pre-wrap p-4 text-[11px] leading-5 text-muted">{evidenceForFile?.excerpt ?? "Source content is unavailable for this file."}</pre>
      </div>
    );
  }
  return <SourceViewer path={path} content={content} startLine={evidenceForFile?.startLine ?? (analysis.rootCause.filePath === path ? analysis.rootCause.startLine : undefined)} endLine={evidenceForFile?.endLine ?? (analysis.rootCause.filePath === path ? analysis.rootCause.endLine : undefined)} className="h-full" />;
}

function exportJson(analysis: IncidentAnalysis) {
  download(`${analysis.caseId ?? analysis.id}-incident.json`, JSON.stringify(analysis, null, 2), "application/json");
}

function exportMarkdown(analysis: IncidentAnalysis, comparisonIncidents: IncidentAnalysis[] = [analysis]) {
  const review = buildAutonomousReview(analysis);
  const contextDelta = buildContextDelta(comparisonIncidents);
  const repairTournament = buildRepairTournament(comparisonIncidents);
  const lines = [
    `# ${analysis.caseId ?? analysis.id}: ${analysis.title}`,
    "",
    `> ${analysis.summary}`,
    "",
    "## Root cause",
    "",
    `**${analysis.rootCause.title}**`,
    "",
    `${analysis.rootCause.explanation}`,
    "",
    `- Evidence: \`${analysis.rootCause.filePath}:${analysis.rootCause.startLine}-${analysis.rootCause.endLine}\``,
    `- Confidence: ${(analysis.rootCause.confidence * 100).toFixed(0)}%`,
    `- Citation verified: ${analysis.rootCause.verified}`,
    "",
    "## Bug report",
    "",
    analysis.bugReport,
    "",
    "## Causal chain",
    "",
    ...analysis.causalChain.nodes.map((node) => `- **${node.kind}** ${node.label}: ${node.summary}${node.filePath ? ` (\`${node.filePath}${node.startLine ? `:${node.startLine}` : ""}\`)` : ""}`),
    "",
    "## Source evidence",
    "",
    ...analysis.evidence.map((item) => `- \`${item.filePath}:${item.startLine}-${item.endLine}\` (${item.kind}, ${item.verified ? "checked" : "unchecked"}) ${item.claim}`),
    "",
    "## Hypotheses",
    "",
    ...analysis.hypotheses.map((hypothesis) => `- **${hypothesis.status}** (${(hypothesis.confidence * 100).toFixed(0)}%) ${hypothesis.statement}\n  - Falsification: ${hypothesis.falsificationCheck}\n  - Result: ${hypothesis.result}`),
    "",
    "## Proposed patch",
    "",
    "```diff",
    analysis.patch.diff,
    "```",
    "",
    analysis.patch.rationale,
    "",
    "## Regression recommendations",
    "",
    ...analysis.regressionTests.map(test => `- **${test.name}** (\`${test.filePath}\`) ${test.rationale}`),
    "",
    "## Verification",
    "",
    analysis.verification
      ? `- Status: **${analysis.verification.status}**\n- Patch applied: ${analysis.verification.patchApplied}\n- Failing before: ${analysis.verification.failingBefore}\n- Passing after: ${analysis.verification.passingAfter}\n- Command: \`${analysis.verification.command ?? "not supplied"}\``
      : "- Not run.",
    "",
    "## Autonomous review",
    "",
    `- Decision: **${review.decision}**`,
    `- Risk score: ${review.riskScore}/100`,
    `- Review confidence: ${(review.confidence * 100).toFixed(0)}%`,
    ...review.checks.map((check) => `- ${check.status.toUpperCase()} **${check.label}** ${check.detail}`),
    "",
    ...review.findings.map((finding) => `- **${finding.severity}** ${finding.title}. ${finding.detail} Recommendation: ${finding.recommendation}`),
    "",
    "## Test impact",
    "",
    `- Coverage: ${review.testImpact.coverageStatus}`,
    `- Blast radius: ${review.testImpact.blastRadius} source file(s)`,
    `- Impacted areas: ${review.testImpact.impactedAreas.join(", ")}`,
    `- Test files: ${review.testImpact.testFiles.join(", ") || "none"}`,
    `- Recommended command: \`${review.testImpact.recommendedCommand ?? "none"}\``,
    "",
    ...(contextDelta && comparisonIncidents.length > 1 ? [
      "## Context comparison",
      "",
      `- Decisive path: \`${contextDelta.decisivePath}\``,
      `- Files visible only with full context: ${contextDelta.fullOnlyCount}`,
      ...contextDelta.modes.map((mode) => `- **${mode.mode}**: ${mode.fileCount} files, ${mode.inputTokens?.toLocaleString() ?? "unknown"} input tokens, decisive file ${mode.decisivePresent ? "present" : "missing"}, repair ${mode.verifiedRepair ? "verified" : "not verified"}`),
      ""
    ] : []),
    ...(repairTournament && comparisonIncidents.length > 1 ? [
      "### Repair tournament",
      "",
      ...repairTournament.candidates.map((candidate, index) => `- **#${index + 1} ${candidate.mode} · ${candidate.verdict}**: diagnosed \`${candidate.rootCausePath}\`; patch files ${candidate.patchFiles.map((file) => `\`${file}\``).join(", ") || "none"}; test ${candidate.verified ? "passed after failing before" : "not verified"}`),
      repairTournament.divergentVerifiedRepairs ? "- Multiple verified repairs use different patch surfaces. A passing test does not settle architectural intent by itself." : "",
      ""
    ] : []),
    "## Context receipt",
    "",
    `- Repository hash: \`${analysis.contextReceipt.repositoryHash}\``,
    `- Manifest hash: \`${analysis.contextReceipt.manifestSha256}\``,
    `- Estimated tokens: ${analysis.contextReceipt.estimatedTokens.toLocaleString()} of ${analysis.contextReceipt.contextWindowTokens.toLocaleString()}`,
    `- Files included: ${analysis.contextReceipt.filesIncluded.length}`,
    `- Redactions: ${analysis.contextReceipt.redactions}`,
    "",
    "## Provenance",
    "",
    `- Mode: ${analysis.provenance.mode}`,
    `- Label: ${analysis.provenance.label}`,
    `- Model: ${analysis.provenance.model}`,
    `- Context mode: ${analysis.provenance.analysisMode}`,
    `- Prompt and schema: ${analysis.provenance.promptVersion} / ${analysis.provenance.schemaVersion}`,
    `- Usage: ${JSON.stringify(analysis.provenance.usage)}`,
    `- Response hash: \`${analysis.provenance.responseHash}\``,
    ""
  ];
  download(`${analysis.caseId ?? analysis.id}-incident.md`, lines.join("\n"), "text/markdown");
}

function download(filename: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}
