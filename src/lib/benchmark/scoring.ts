import type { BenchmarkCaseManifest, IncidentAnalysis } from "@/lib/contracts";

export interface CaseScore {
  rootCauseAccuracy: number;
  evidencePrecision: number;
  evidenceRecall: number;
  causalChainCoverage: number;
  patchApplicable: boolean;
  regressionTestPassRate: number;
  overall: number;
}

export function scoreIncident(analysis: IncidentAnalysis, manifest: BenchmarkCaseManifest): CaseScore {
  const rootCauseAccuracy = analysis.rootCause.verified && sameRange(
    analysis.rootCause.filePath,
    analysis.rootCause.startLine,
    analysis.rootCause.endLine,
    manifest.expectedRootCause.filePath,
    manifest.expectedRootCause.startLine,
    manifest.expectedRootCause.endLine
  ) ? 1 : 0;

  const matchedExpected = new Set<number>();
  let matchedPredicted = 0;
  for (const predicted of analysis.evidence) {
    let hit = false;
    manifest.expectedEvidence.forEach((expected, index) => {
      if (sameRange(predicted.filePath, predicted.startLine, predicted.endLine, expected.filePath, expected.startLine, expected.endLine)) {
        matchedExpected.add(index);
        hit = true;
      }
    });
    if (hit) matchedPredicted += 1;
  }
  const evidencePrecision = analysis.evidence.length ? matchedPredicted / analysis.evidence.length : 0;
  const evidenceRecall = manifest.expectedEvidence.length ? matchedExpected.size / manifest.expectedEvidence.length : 1;

  const nodeTexts = analysis.causalChain.nodes.map((node) => `${node.label} ${node.summary}`);
  const coveredHops = manifest.expectedCausalHops.filter((hop) =>
    nodeTexts.some((text) => textSimilarity(hop, text) >= 0.22)
  ).length;
  const causalChainCoverage = manifest.expectedCausalHops.length ? coveredHops / manifest.expectedCausalHops.length : 1;

  const patchApplicable = Boolean(analysis.verification?.patchApplied);
  // Missing or failed verification earns no regression credit.
  const verification = analysis.verification;
  const regressionTestPassRate = verification?.testsRun && verification.failingBefore && verification.passingAfter ? 1 : 0;

  const overall =
    rootCauseAccuracy * manifest.scoring.rootCauseWeight +
    evidencePrecision * manifest.scoring.evidencePrecisionWeight +
    evidenceRecall * manifest.scoring.evidenceRecallWeight +
    causalChainCoverage * manifest.scoring.causalCoverageWeight +
    (patchApplicable ? 1 : 0) * manifest.scoring.patchWeight +
    regressionTestPassRate * manifest.scoring.testsWeight;

  return { rootCauseAccuracy, evidencePrecision, evidenceRecall, causalChainCoverage, patchApplicable, regressionTestPassRate, overall };
}

export function textSimilarity(left: string, right: string): number {
  const a = terms(left);
  const b = terms(right);
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const term of a) if (b.has(term)) intersection += 1;
  return intersection / Math.sqrt(a.size * b.size);
}

function terms(value: string): Set<string> {
  const stop = new Set(["the", "a", "an", "is", "are", "to", "of", "and", "in", "on", "for", "with", "this", "that", "it", "at", "be", "by", "from", "as", "or", "into"]);
  return new Set(value.toLowerCase().match(/[a-z][a-z0-9_-]{2,}/g)?.filter((term) => !stop.has(term)) ?? []);
}

function sameRange(
  fileA: string,
  startA: number,
  endA: number,
  fileB: string,
  startB: number,
  endB: number
): boolean {
  return fileA === fileB && startA <= endB && startB <= endA;
}
