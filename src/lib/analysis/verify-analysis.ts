import type {
  CausalEdge,
  CausalNode,
  Evidence,
  Hypothesis,
  ModelAnalysis,
  PatchProposal,
  RegressionTest,
  RootCause
} from "@/lib/contracts";
import type { ScannedFile } from "@/lib/ingestion/types";

export interface VerifiedAnalysis {
  summary: string;
  rootCause: RootCause;
  causalChain: { nodes: CausalNode[]; edges: CausalEdge[] };
  evidence: Evidence[];
  hypotheses: Hypothesis[];
  patch: PatchProposal;
  testPatch?: PatchProposal;
  regressionTests: RegressionTest[];
  unknowns: string[];
  stats: {
    evidenceTotal: number;
    evidenceVerified: number;
    rootCauseVerified: boolean;
    unsafePatchPaths: string[];
  };
}

export function verifyModelAnalysis(model: ModelAnalysis, files: ScannedFile[]): VerifiedAnalysis {
  const fileMap = new Map(files.map((file) => [normalizePath(file.path), file]));
  const evidence: Evidence[] = [];
  const acceptedIds = new Set<string>();
  const issues: string[] = [];

  for (const item of model.evidence) {
    const resolved = resolveRange(fileMap, item.filePath, item.startLine, item.endLine);
    if (!resolved.ok) {
      issues.push(`Rejected evidence ${item.id}: ${resolved.reason}`);
      continue;
    }
    acceptedIds.add(item.id);
    evidence.push({
      id: item.id,
      filePath: resolved.path,
      startLine: item.startLine,
      endLine: item.endLine,
      kind: item.kind,
      claim: item.claim,
      excerpt: excerptLines(resolved.file.content, item.startLine, item.endLine),
      verified: true,
      relevance: clamp01(item.relevance)
    });
  }

  const rootResolved = resolveRange(fileMap, model.rootCause.filePath, model.rootCause.startLine, model.rootCause.endLine);
  if (!rootResolved.ok) issues.push(`Root-cause citation could not be verified: ${rootResolved.reason}`);
  const rootCause: RootCause = {
    ...model.rootCause,
    filePath: rootResolved.ok ? rootResolved.path : normalizePath(model.rootCause.filePath),
    verified: rootResolved.ok
  };

  const nodes: CausalNode[] = model.causalChain.nodes.map((node) => {
    const rawPath = node.filePath.trim();
    if (!rawPath) return { ...node, filePath: null, startLine: null };
    const normalized = normalizePath(rawPath);
    const file = fileMap.get(normalized);
    const lineCount = file ? file.content.split("\n").length : 0;
    const line = node.startLine > 0 && node.startLine <= lineCount ? node.startLine : null;
    return {
      ...node,
      filePath: file && line ? normalized : null,
      startLine: line,
      confidence: file && line ? node.confidence : node.confidence * 0.5
    };
  });
  const nodeIds = new Set(nodes.map((node) => node.id));
  const edges = model.causalChain.edges.filter((edge) => nodeIds.has(edge.source) && nodeIds.has(edge.target));

  const hypotheses: Hypothesis[] = model.hypotheses.map((hypothesis) => {
    const retained = hypothesis.supportingEvidenceIds.filter((id) => acceptedIds.has(id));
    const lostReferences = retained.length !== hypothesis.supportingEvidenceIds.length;
    return {
      ...hypothesis,
      supportingEvidenceIds: retained,
      status: lostReferences && hypothesis.status === "supported" ? "open" : hypothesis.status
    };
  });

  const sourcePatch = sanitizePatch(model.patch, issues, "Patch");
  const testPatch = model.testPatch ? sanitizePatch(model.testPatch, issues, "Test patch") : undefined;

  const regressionTests = model.regressionTests.filter((test) => isSafeRelativePath(normalizePath(test.filePath)));
  if (regressionTests.length !== model.regressionTests.length) issues.push("Unsafe regression-test path was removed.");

  return {
    summary: model.summary,
    rootCause,
    causalChain: { nodes, edges },
    evidence,
    hypotheses,
    patch: sourcePatch.patch,
    ...(testPatch ? { testPatch: testPatch.patch } : {}),
    regressionTests,
    unknowns: [...model.unknowns, ...issues],
    stats: {
      evidenceTotal: model.evidence.length,
      evidenceVerified: evidence.length,
      rootCauseVerified: rootResolved.ok,
      unsafePatchPaths: [...sourcePatch.unsafePatchPaths, ...(testPatch?.unsafePatchPaths ?? [])]
    }
  };
}

function sanitizePatch(patch: PatchProposal, issues: string[], label: string): { patch: PatchProposal; unsafePatchPaths: string[] } {
  const diffPaths = parseDiffPaths(patch.diff);
  const declaredPaths = [...patch.touchedFiles, ...diffPaths].map(normalizePath);
  const unsafePatchPaths = declaredPaths.filter((candidate) => !isSafeRelativePath(candidate));
  const safeTouchedFiles = [...new Set(declaredPaths.filter(isSafeRelativePath))].sort();
  if (unsafePatchPaths.length > 0) issues.push(`${label} contained unsafe path references and will not be applied.`);
  return {
    patch: { ...patch, touchedFiles: safeTouchedFiles },
    unsafePatchPaths
  };
}

export function parseDiffPaths(diff: string): string[] {
  const paths = new Set<string>();
  for (const line of diff.split("\n")) {
    const match = /^(?:---|\+\+\+)\s+(?:[ab]\/)?(.+?)(?:\t.*)?$/.exec(line);
    if (!match) continue;
    const value = match[1].trim();
    if (value === "/dev/null") continue;
    paths.add(value);
  }
  return [...paths];
}

export function isSafeRelativePath(value: string): boolean {
  if (!value || value.includes("\0") || value.startsWith("/") || value.startsWith("\\") || /^[A-Za-z]:/.test(value)) return false;
  const normalized = value.replaceAll("\\", "/");
  return !normalized.split("/").some((segment) => segment === "..");
}

/** Test patches may add or update tests. A production path in that diff is not a test change. */
export function isTestPatchPath(value: string): boolean {
  const normalized = value.replaceAll("\\", "/");
  return /(?:^|\/)(?:test|tests|spec|specs|__tests__)\//.test(normalized) || /\.(?:test|spec)\.[^.]+$/.test(normalized);
}

function resolveRange(
  fileMap: Map<string, ScannedFile>,
  rawPath: string,
  startLine: number,
  endLine: number
): { ok: true; path: string; file: ScannedFile } | { ok: false; reason: string } {
  const normalized = normalizePath(rawPath);
  const file = fileMap.get(normalized);
  if (!file) return { ok: false, reason: `path ${normalized} is not present in the supplied context` };
  const lineCount = file.content.split("\n").length;
  if (startLine < 1 || endLine < startLine) return { ok: false, reason: "invalid line range" };
  if (endLine > lineCount) return { ok: false, reason: `line range ${startLine}-${endLine} exceeds ${lineCount} lines` };
  return { ok: true, path: normalized, file };
}

function excerptLines(content: string, startLine: number, endLine: number): string {
  const lines = content.split("\n");
  const cappedEnd = Math.min(endLine, startLine + 79);
  return lines
    .slice(startLine - 1, cappedEnd)
    .map((line, index) => `${String(startLine + index).padStart(5, " ")} │ ${line}`)
    .join("\n");
}

function normalizePath(value: string): string {
  return value.replaceAll("\\", "/").replace(/^\.\//, "");
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}
