import type {
  AnalysisMode,
  CausalEdge,
  CausalNode,
  ContextReceipt,
  IncidentAnalysis
} from "@/lib/contracts";

export const ANALYSIS_MODE_ORDER: AnalysisMode[] = ["full-context", "retrieval", "counterfactual"];

export interface ContextModeSummary {
  id: string;
  label: string;
  mode: AnalysisMode;
  files: string[];
  fileCount: number;
  diagnosedPath: string;
  decisivePresent: boolean;
  inputTokens: number | null;
  verifiedRepair: boolean;
}

export interface ContextFilePresence {
  path: string;
  present: Record<string, boolean>;
  decisive: boolean;
  fullOnly: boolean;
  missingFrom: string[];
}

export interface ContextDelta {
  decisivePath: string;
  modes: ContextModeSummary[];
  differingFiles: ContextFilePresence[];
  fullOnlyCount: number;
  decisiveMisses: AnalysisMode[];
}

export function buildContextDelta(incidents: IncidentAnalysis[]): ContextDelta | null {
  const ordered = orderIncidents(incidents);
  const reference = ordered.find((item) => item.provenance.analysisMode === "full-context") ?? ordered[0];
  if (!reference) return null;
  const decisivePath = reference.rootCause.filePath;
  const modes = ordered.map((item) => {
    const files = item.contextReceipt.filesIncluded.map((file) => file.path);
    return {
      id: item.id,
      label: variantLabel(item),
      mode: item.provenance.analysisMode,
      files,
      fileCount: files.length,
      diagnosedPath: item.rootCause.filePath,
      decisivePresent: files.includes(decisivePath),
      inputTokens: item.provenance.usage.inputTokens,
      verifiedRepair: Boolean(item.verification?.failingBefore && item.verification.passingAfter)
    } satisfies ContextModeSummary;
  });
  const allPaths = unique(modes.flatMap((mode) => mode.files));
  const differingFiles = allPaths.map((path) => {
    const present = Object.fromEntries(modes.map((item) => [item.id, item.files.includes(path)]));
    const missingFrom = modes.filter((item) => !present[item.id]).map((item) => item.label);
    return {
      path,
      present,
      decisive: path === decisivePath,
      fullOnly: present[reference.id] && missingFrom.length > 0,
      missingFrom
    } satisfies ContextFilePresence;
  }).filter((file) => file.decisive || file.missingFrom.length > 0)
    .sort((left, right) => Number(right.decisive) - Number(left.decisive) || Number(right.fullOnly) - Number(left.fullOnly) || left.path.localeCompare(right.path));
  return {
    decisivePath,
    modes,
    differingFiles,
    fullOnlyCount: differingFiles.filter((file) => file.fullOnly).length,
    decisiveMisses: ANALYSIS_MODE_ORDER.filter((mode) => modes.some((item) => item.mode === mode && !item.decisivePresent))
  };
}

export type RepairVerdict = "winner" | "verified-alternative" | "applicable-review" | "rejected";

export interface RepairCandidate {
  id: string;
  label: string;
  mode: AnalysisMode;
  score: number;
  verdict: RepairVerdict;
  rootCauseMatchesReference: boolean;
  verified: boolean;
  patchApplicable: boolean;
  patchFiles: string[];
  touchesDecisiveFile: boolean;
  evidenceFiles: string[];
  rootCausePath: string;
  risk: IncidentAnalysis["patch"]["risk"];
}

export interface RepairTournament {
  referencePath: string;
  candidates: RepairCandidate[];
  verifiedCount: number;
  divergentVerifiedRepairs: boolean;
}

export function buildRepairTournament(incidents: IncidentAnalysis[]): RepairTournament | null {
  const ordered = orderIncidents(incidents);
  const reference = ordered.find((item) => item.provenance.analysisMode === "full-context") ?? ordered[0];
  if (!reference) return null;
  const candidates = ordered.map((item) => {
    const verified = Boolean(item.verification?.failingBefore && item.verification.passingAfter);
    const rootCauseMatchesReference = item.rootCause.filePath === reference.rootCause.filePath;
    const touchesDecisiveFile = item.patch.touchedFiles.includes(reference.rootCause.filePath);
    const evidenceFiles = unique(item.evidence.map((evidence) => evidence.filePath));
    const score =
      (verified ? 60 : 0) +
      (rootCauseMatchesReference ? 22 : 0) +
      (touchesDecisiveFile ? 10 : 0) +
      (item.patch.touchedFiles.length > 0 && item.patch.touchedFiles.length <= 2 ? 5 : 0) +
      (evidenceFiles.includes(reference.rootCause.filePath) ? 3 : 0);
    return {
      id: item.id,
      label: variantLabel(item),
      mode: item.provenance.analysisMode,
      score,
      verdict: "rejected" as RepairVerdict,
      rootCauseMatchesReference,
      verified,
      patchApplicable: Boolean(item.verification?.patchApplied),
      patchFiles: item.patch.touchedFiles,
      touchesDecisiveFile,
      evidenceFiles,
      rootCausePath: item.rootCause.filePath,
      risk: item.patch.risk
    } satisfies RepairCandidate;
  }).sort((left, right) => right.score - left.score || left.mode.localeCompare(right.mode));
  candidates.forEach((candidate, index) => {
    candidate.verdict = index === 0 && candidate.verified
      ? "winner"
      : candidate.verified
        ? "verified-alternative"
        : candidate.patchApplicable
          ? "applicable-review"
          : "rejected";
  });
  const verified = candidates.filter((candidate) => candidate.verified);
  const patchSignatures = new Set(verified.map((candidate) => candidate.patchFiles.slice().sort().join("|")));
  return {
    referencePath: reference.rootCause.filePath,
    candidates,
    verifiedCount: verified.length,
    divergentVerifiedRepairs: verified.length > 1 && patchSignatures.size > 1
  };
}

export interface CausalPath {
  nodeIds: string[];
  edgeIds: string[];
  includesRootCause: boolean;
  confidence: number;
  score: number;
}

// Models record edges either cause-first or symptom-first. Read symptom-first
// chains backwards so a path always runs from cause to symptom.
export function buildCausalPaths(nodes: CausalNode[], edges: CausalEdge[], limit = 3): CausalPath[] {
  const recorded = walkCausalPaths(nodes, edges, limit);
  if (recorded.some((path) => path.includesRootCause)) return recorded;
  const reversed = walkCausalPaths(nodes, edges.map((edge) => ({ ...edge, source: edge.target, target: edge.source })), limit);
  return reversed.some((path) => path.includesRootCause) ? reversed : recorded;
}

function walkCausalPaths(nodes: CausalNode[], edges: CausalEdge[], limit: number): CausalPath[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const symptoms = new Set(nodes.filter((node) => node.kind === "symptom").map((node) => node.id));
  const rootCauses = new Set(nodes.filter((node) => node.kind === "root-cause").map((node) => node.id));
  if (symptoms.size === 0) return [];
  const outgoing = new Map<string, CausalEdge[]>();
  for (const edge of edges) outgoing.set(edge.source, [...(outgoing.get(edge.source) ?? []), edge]);
  const paths: CausalPath[] = [];
  let explored = 0;
  const walk = (nodeId: string, nodeIds: string[], edgeIds: string[]) => {
    explored += 1;
    if (explored > 5000 || nodeIds.length > 7) return;
    if (symptoms.has(nodeId) && nodeIds.length > 1) {
      const pathNodes = nodeIds.map((id) => byId.get(id)).filter((node): node is CausalNode => Boolean(node));
      const confidence = pathNodes.reduce((product, node) => product * node.confidence, 1);
      const includesRootCause = nodeIds.some((id) => rootCauses.has(id));
      paths.push({
        nodeIds: [...nodeIds],
        edgeIds: [...edgeIds],
        includesRootCause,
        confidence,
        score: (includesRootCause ? 100 : 0) + nodeIds.length * 3 + confidence
      });
      return;
    }
    for (const edge of outgoing.get(nodeId) ?? []) {
      if (nodeIds.includes(edge.target)) continue;
      walk(edge.target, [...nodeIds, edge.target], [...edgeIds, edge.id]);
    }
  };
  for (const node of nodes) walk(node.id, [node.id], []);
  const seen = new Set<string>();
  return paths.sort((left, right) => right.score - left.score)
    .filter((path) => {
      const key = path.nodeIds.join(">");
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, limit);
}

export function variantLabel(item: Pick<IncidentAnalysis, "provenance">): string {
  if (item.provenance.promptVersion.includes("trace")) return "Trace prompt";
  if (item.provenance.promptVersion.includes("falsify")) return "Falsify prompt";
  if (item.provenance.promptVersion.includes("critic")) return "Patch critic";
  if (item.provenance.analysisMode === "retrieval") return "Top two";
  if (item.provenance.analysisMode === "counterfactual") return "Root file removed";
  return "Full context";
}

export function variantRank(item: Pick<IncidentAnalysis, "provenance">): number {
  if (item.provenance.analysisMode === "retrieval") return 1;
  if (item.provenance.analysisMode === "counterfactual") return 2;
  if (item.provenance.promptVersion.includes("trace")) return 3;
  if (item.provenance.promptVersion.includes("falsify")) return 4;
  if (item.provenance.promptVersion.includes("critic")) return 5;
  return 0;
}

function orderIncidents(incidents: IncidentAnalysis[]): IncidentAnalysis[] {
  return incidents.slice().sort((left, right) => variantRank(left) - variantRank(right));
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}


export interface ContextBudgetProjection {
  budgetTokens: number;
  retainedTokens: number;
  retained: string[];
  dropped: string[];
  protectedRetained: Record<string, boolean>;
}

export function projectContextBudget(receipt: ContextReceipt, budgetTokens: number, protectedPaths: string[]): ContextBudgetProjection {
  const normalizedBudget = Math.max(0, Math.min(receipt.estimatedTokens, Math.round(budgetTokens)));
  const retained: string[] = [];
  const dropped: string[] = [];
  let retainedTokens = 0;
  for (const file of receipt.filesIncluded) {
    if (retainedTokens + file.estimatedTokens <= normalizedBudget) {
      retained.push(file.path);
      retainedTokens += file.estimatedTokens;
    } else {
      dropped.push(file.path);
    }
  }
  const retainedSet = new Set(retained);
  return {
    budgetTokens: normalizedBudget,
    retainedTokens,
    retained,
    dropped,
    protectedRetained: Object.fromEntries(protectedPaths.map((path) => [path, retainedSet.has(path)]))
  };
}

export interface ContextExclusionProjection {
  retainedTokens: number;
  retainedFiles: number;
  excludedFiles: number;
  rootCauseRetained: boolean;
  evidenceRetained: number;
  evidenceTotal: number;
}

export function projectContextExclusions(
  receipt: ContextReceipt,
  excludedPaths: string[],
  rootCausePath: string,
  evidencePaths: string[]
): ContextExclusionProjection {
  const excluded = new Set(excludedPaths);
  const retained = receipt.filesIncluded.filter((file) => !excluded.has(file.path));
  return {
    retainedTokens: retained.reduce((sum, file) => sum + file.estimatedTokens, 0),
    retainedFiles: retained.length,
    excludedFiles: receipt.filesIncluded.length - retained.length,
    rootCauseRetained: !excluded.has(rootCausePath),
    evidenceRetained: evidencePaths.filter((path) => !excluded.has(path)).length,
    evidenceTotal: new Set(evidencePaths).size
  };
}
