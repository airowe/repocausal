import type { IncidentAnalysis } from "@/lib/contracts";
import { isSafeRelativePath, parseDiffPaths } from "./verify-analysis";

export type ReviewDecision = "accept" | "review" | "reject";
export type ReviewStatus = "pass" | "warn" | "fail";
export type FindingSeverity = "critical" | "high" | "medium" | "low" | "info";

export interface ReviewCheck {
  id: string;
  label: string;
  status: ReviewStatus;
  detail: string;
  weight: number;
}

export interface ReviewFinding {
  id: string;
  severity: FindingSeverity;
  title: string;
  detail: string;
  recommendation: string;
  evidenceIds: string[];
}

export interface TestImpactMap {
  impactedFiles: string[];
  testFiles: string[];
  impactedAreas: string[];
  blastRadius: number;
  coverageStatus: "verified" | "proposed" | "missing";
  recommendedCommand: string | null;
  confidence: number;
}

export interface AutonomyTraceStep {
  id: string;
  label: string;
  status: ReviewStatus;
  detail: string;
}

export interface AutonomousReview {
  decision: ReviewDecision;
  riskScore: number;
  confidence: number;
  summary: string;
  checks: ReviewCheck[];
  findings: ReviewFinding[];
  testImpact: TestImpactMap;
  trace: AutonomyTraceStep[];
  nextActions: string[];
}

export function buildAutonomousReview(analysis: IncidentAnalysis): AutonomousReview {
  let risk = 0;
  const checks: ReviewCheck[] = [];
  const findings: ReviewFinding[] = [];
  const contextPaths = new Set(analysis.contextReceipt.filesIncluded.map((file) => file.path));
  const verifiedEvidence = analysis.evidence.filter((item) => item.verified);
  const evidenceFiles = [...new Set(verifiedEvidence.map((item) => item.filePath))];

  const check = (id: string, label: string, status: ReviewStatus, detail: string, weight: number) => {
    checks.push({ id, label, status, detail, weight });
    if (status === "warn") risk += Math.min(8, weight * 0.25);
    if (status === "fail") risk += weight;
  };
  const finding = (id: string, severity: FindingSeverity, title: string, detail: string, recommendation: string, evidenceIds: string[] = []) => {
    findings.push({ id, severity, title, detail, recommendation, evidenceIds });
  };

  if (analysis.rootCause.verified) {
    check("root-citation", "Root-cause citation", "pass", `${analysis.rootCause.filePath}:${analysis.rootCause.startLine}-${analysis.rootCause.endLine} resolved in the supplied context.`, 35);
  } else {
    check("root-citation", "Root-cause citation", "fail", "The diagnosed path or line range did not resolve.", 35);
    finding("root-unverified", "critical", "Root-cause citation is unverified", "The model's primary location could not be checked against the packed source.", "Open the source inspector and reject or re-run the diagnosis before trusting the patch.");
  }

  if (verifiedEvidence.length === 0) {
    check("evidence", "Evidence integrity", "fail", "No verified evidence references were accepted.", 30);
    finding("evidence-empty", "critical", "No verified evidence", "The causal claim has no accepted source reference.", "Re-run with the full repository or inspect the rejected references in the raw response.");
  } else if (verifiedEvidence.length < 2 || evidenceFiles.length < 2) {
    check("evidence", "Evidence integrity", "warn", `${verifiedEvidence.length} verified references across ${evidenceFiles.length} file(s).`, 10);
    finding("evidence-thin", "medium", "Evidence is narrow", "The diagnosis relies on few cross-file references.", "Inspect the neighboring modules and test file before accepting the causal chain.");
  } else {
    check("evidence", "Evidence integrity", "pass", `${verifiedEvidence.length} verified references across ${evidenceFiles.length} files.`, 10);
  }

  const outsideContext = verifiedEvidence.filter((item) => !contextPaths.has(item.filePath));
  if (outsideContext.length > 0) {
    check("evidence-provenance", "Evidence provenance", "fail", `${outsideContext.length} evidence path(s) are outside the context receipt.`, 30);
    finding("evidence-outside", "critical", "Evidence provenance mismatch", "A verified-looking reference is not present in the recorded context manifest.", "Treat the analysis as corrupted and regenerate it from a pinned replay.");
  } else {
    check("evidence-provenance", "Evidence provenance", "pass", "Every accepted evidence path appears in the context receipt.", 8);
  }

  const diffPaths = [...new Set([...analysis.patch.touchedFiles, ...parseDiffPaths(analysis.patch.diff)])];
  if (!analysis.patch.diff.trim()) {
    check("patch-present", "Repair present", "fail", "No unified diff was proposed.", 25);
    finding("patch-missing", "high", "No repair to review", "The analysis explains a cause but does not propose a patch.", "Ask for a minimal patch or leave the incident as diagnosis-only.");
  } else if (diffPaths.length === 0) {
    check("patch-present", "Repair present", "warn", "A diff exists but no touched files could be parsed.", 8);
  } else if (diffPaths.some((file) => !isSafeRelativePath(file))) {
    check("patch-paths", "Patch path safety", "fail", "The patch references an absolute or traversal path.", 40);
    finding("patch-unsafe", "critical", "Unsafe patch path", "A generated diff attempted to escape the repository root.", "Do not apply the patch. Discard it and regenerate in a constrained checkout.");
  } else if (diffPaths.length > 5) {
    check("patch-scope", "Patch scope", "warn", `${diffPaths.length} files are touched.`, 12);
    finding("patch-broad", "medium", "Patch is broad", "A wide repair is harder to attribute and review.", "Prefer the smallest diff that addresses the verified root cause.");
  } else {
    check("patch-scope", "Patch scope", "pass", `${diffPaths.length} safe file(s) touched.`, 8);
  }

  const verification = analysis.verification;
  if (verification?.status === "passed" && verification.failingBefore && verification.passingAfter) {
    check("verification", "Red-to-green verification", "pass", "The trusted regression failed before the patch and passed afterward in isolation.", 20);
  } else if (verification?.patchApplied) {
    check("verification", "Red-to-green verification", "warn", `Patch applied, but the full red-to-green proof is ${verification.status}.`, 14);
    finding("verification-partial", "medium", "Verification is incomplete", "Applicability alone does not show that the reported failure is fixed.", "Run the reviewed regression command before accepting the repair.", verifiedEvidence.slice(0, 2).map((item) => item.id));
  } else {
    check("verification", "Red-to-green verification", "fail", "No passing isolated verification was recorded.", 20);
    finding("verification-missing", "high", "Repair is unverified", "The patch has not demonstrated a failing-before, passing-after transition.", "Use a disposable checkout and a trusted test command.", verifiedEvidence.slice(0, 2).map((item) => item.id));
  }

  if (analysis.regressionTests.length === 0) {
    check("regression-tests", "Regression coverage", "warn", "No regression test was recommended.", 8);
    finding("tests-missing", "medium", "No regression test proposed", "A repair without a protective test can regress silently.", "Add a focused test at the failing boundary.");
  } else {
    check("regression-tests", "Regression coverage", "pass", `${analysis.regressionTests.length} regression test(s) recommended.`, 6);
  }

  if (analysis.hypotheses.length < 2) {
    check("hypotheses", "Hypothesis competition", "warn", "Fewer than two hypotheses were considered.", 6);
    finding("hypotheses-thin", "low", "Alternative explanations are thin", "A single hypothesis is harder to falsify.", "Ask for at least one plausible competing mechanism and a falsification check.");
  } else {
    check("hypotheses", "Hypothesis competition", "pass", `${analysis.hypotheses.length} hypotheses include status and falsification notes.`, 4);
  }

  if (analysis.rootCause.confidence >= 0.85 && !analysis.rootCause.verified) {
    check("calibration", "Confidence calibration", "fail", "High confidence is paired with an unverified citation.", 15);
    finding("overconfident", "high", "Confidence outruns evidence", "The diagnosis is highly confident but its location could not be verified.", "Down-rank the answer until the citation and test are checked.");
  } else if (analysis.rootCause.confidence < 0.5) {
    check("calibration", "Confidence calibration", "warn", "The model reports low confidence.", 5);
  } else {
    check("calibration", "Confidence calibration", "pass", `Confidence ${(analysis.rootCause.confidence * 100).toFixed(0)}% is compatible with the recorded checks.`, 4);
  }

  if (analysis.contextReceipt.filesIncluded.length === 0) {
    check("context", "Context sufficiency", "fail", "The receipt contains no files.", 25);
  } else if (analysis.contextReceipt.truncated || analysis.contextReceipt.utilization > 0.95) {
    check("context", "Context sufficiency", "warn", analysis.contextReceipt.truncated ? "The context package was truncated." : "Context utilization is above 95%.", 8);
    finding("context-pressure", "medium", "Context pressure", "Some repository material may have been excluded or the output reserve is tight.", "Check the receipt exclusions and reserve more output space.");
  } else {
    check("context", "Context sufficiency", "pass", `${analysis.contextReceipt.filesIncluded.length} files packed at ${(analysis.contextReceipt.utilization * 100).toFixed(3)}% utilization.`, 5);
  }

  const reportSaysMissing = /out of the tree|leaves the .{0,80} out|never entered|producer .{0,40}omit/i.test(analysis.bugReport);
  const laterStage = /(?:^|\/)(?:presentation|rows|filter|filters|suppress|suppression|projection)(?:\/|\.|$)/i.test(analysis.rootCause.filePath);
  if (reportSaysMissing && laterStage) {
    check("missing-observation", "Missing observation", "fail", "The report says the producer omitted the observation, but the diagnosis cites a later presentation or filter.", 18);
    finding("missing-observation", "critical", "Later filter blamed for a missing observation", "A node that never entered the tree cannot be restored by changing a later suppression rule.", "Trace the producer that builds the raw tree and require proof before recovering the omitted value.");
  } else {
    check("missing-observation", "Missing observation", "pass", "The diagnosis does not treat a later filter as the source of a producer omission.", 4);
  }

  const unreproduced = analysis.hypotheses.some((hypothesis) => /cannot be run|was not supplied|no live capture|not supplied/i.test(hypothesis.result));
  if (unreproduced && analysis.patch.diff.trim()) {
    check("falsification-run", "Falsification executed", "warn", "A competing hypothesis was not checked against a captured observation.", 8);
    finding("falsification-open", "medium", "Falsification was not executed", "The analysis proposed a repair while admitting that the decisive capture was unavailable.", "Capture the missing observation or keep the repair unverified.");
  } else {
    check("falsification-run", "Falsification executed", "pass", "Recorded hypothesis results do not admit an unrun decisive check.", 3);
  }

  if (analysis.provenance.mode === "fixture") {
    check("provenance", "Model provenance", "warn", "This is a curated fixture, not a Savant response.", 5);
    finding("fixture-provenance", "info", "Fixture replay", "The interface is demonstrating a curated diagnosis.", "Use a cached or live Savant incident for model-behavior claims.");
  } else {
    check("provenance", "Model provenance", "pass", `${analysis.provenance.label} · ${analysis.provenance.model}.`, 3);
  }

  const patchEvidenceAligned = diffPaths.some((file) => file === analysis.rootCause.filePath || evidenceFiles.includes(file));
  if (diffPaths.length > 0 && !patchEvidenceAligned) {
    check("patch-alignment", "Patch/evidence alignment", "warn", "The patch does not touch a cited evidence file.", 8);
    finding("patch-misaligned", "medium", "Patch and causal chain diverge", "The repair changes files that are not part of the verified evidence set.", "Reconcile the causal chain with the repair before applying it.");
  } else {
    check("patch-alignment", "Patch/evidence alignment", "pass", "The repair touches the diagnosed or cited surface.", 4);
  }

  const testImpact = buildTestImpactMap(analysis);
  const severityOrder: Record<FindingSeverity, number> = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };
  findings.sort((left, right) => severityOrder[left.severity] - severityOrder[right.severity]);
  risk = Math.min(100, Math.round(risk));
  const decision: ReviewDecision = findings.some((item) => item.severity === "critical") || risk >= 60
    ? "reject"
    : risk >= 20 || checks.some((item) => item.status !== "pass")
      ? "review"
      : "accept";
  const confidence = Math.max(0.05, Math.min(0.99, 1 - risk / 100));
  const nextActions = findings.slice(0, 4).map((item) => item.recommendation);
  if (decision === "accept") nextActions.push("Export the incident and have a human confirm the architectural intent.");
  if (nextActions.length === 0) nextActions.push("Inspect the evidence chain and export the audit report.");

  return {
    decision,
    riskScore: risk,
    confidence,
    summary: decision === "accept"
      ? "The local critic found verified evidence, a bounded repair, and a passing isolated check."
      : decision === "review"
        ? "The incident is usable, but at least one claim needs human or additional model review."
        : "The repair is not safe to accept from the recorded evidence.",
    checks,
    findings,
    testImpact,
    trace: [
      { id: "ingest", label: "Context inspected", status: analysis.contextReceipt.filesIncluded.length > 0 ? "pass" : "fail", detail: `${analysis.contextReceipt.filesIncluded.length} files with a manifest receipt.` },
      { id: "localize", label: "Citations resolved", status: analysis.rootCause.verified && verifiedEvidence.length > 0 ? "pass" : "fail", detail: `${verifiedEvidence.length} evidence ranges verified.` },
      { id: "compete", label: "Hypotheses compared", status: analysis.hypotheses.length >= 2 ? "pass" : "warn", detail: `${analysis.hypotheses.length} hypotheses recorded.` },
      { id: "repair", label: "Repair constrained", status: diffPaths.length > 0 && diffPaths.every(isSafeRelativePath) ? "pass" : "fail", detail: `${diffPaths.length} safe path(s).` },
      { id: "verify", label: "Behavior checked", status: verification?.passingAfter ? "pass" : verification?.patchApplied ? "warn" : "fail", detail: verification?.command ?? "No trusted test command recorded." },
      { id: "decide", label: "Decision synthesized", status: decision === "accept" ? "pass" : decision === "review" ? "warn" : "fail", detail: `${decision} at ${risk}% risk.` }
    ],
    nextActions: [...new Set(nextActions)]
  };
}

export function buildTestImpactMap(analysis: IncidentAnalysis): TestImpactMap {
  const impactedFiles = unique([
    analysis.rootCause.filePath,
    ...analysis.evidence.map((item) => item.filePath),
    ...analysis.patch.touchedFiles,
    ...(analysis.testPatch?.touchedFiles ?? []),
    ...analysis.regressionTests.map((item) => item.filePath)
  ]).sort();
  const testFiles = unique([
    ...analysis.regressionTests.map((item) => item.filePath),
    ...analysis.evidence.filter((item) => item.kind === "test").map((item) => item.filePath)
  ]).sort();
  const sourceFiles = impactedFiles.filter((file) => !isTestPath(file));
  const coverageStatus = analysis.verification?.passingAfter
    ? "verified"
    : testFiles.length > 0
      ? "proposed"
      : "missing";
  const confidence = Math.min(0.96, 0.35 + analysis.evidence.length * 0.07 + (coverageStatus === "verified" ? 0.22 : 0));
  return {
    impactedFiles,
    testFiles,
    impactedAreas: unique(impactedFiles.map(classifyArea)),
    blastRadius: sourceFiles.length,
    coverageStatus,
    recommendedCommand: analysis.verification?.command ?? (testFiles.length > 0 ? `run ${testFiles[0]}` : null),
    confidence
  };
}

function classifyArea(file: string): string {
  const value = file.toLowerCase();
  if (/config|flag|env|setting/.test(value)) return "configuration";
  if (/cache/.test(value)) return "cache";
  if (/migration|schema|db|database|repositor|store/.test(value)) return "persistence";
  if (/time|date|calendar|zone/.test(value)) return "time";
  if (/api|controller|route|handler|server/.test(value)) return "api";
  if (/test|spec/.test(value)) return "tests";
  return "runtime";
}

function isTestPath(file: string): boolean {
  return /(?:^|\/)(?:test|tests|spec|specs|__tests__)\//.test(file) || /\.(?:test|spec)\.[^.]+$/.test(file);
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}
