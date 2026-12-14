import { promises as fs } from "node:fs";
import path from "node:path";
import {
  BenchmarkCaseManifestSchema,
  type BenchmarkCaseManifest,
  type CausalEdge,
  type CausalNode,
  type Evidence,
  type IncidentAnalysis
} from "@/lib/contracts";
import { sha256, shortHash } from "@/lib/hash";
import { packRepositoryContext } from "@/lib/ingestion/pack-context";
import { scanRepository } from "@/lib/ingestion/scan-repository";
import { parseDiffPaths } from "@/lib/analysis/verify-analysis";

export async function buildFixtureAnalysis(caseDirectory: string): Promise<IncidentAnalysis> {
  const manifestPath = path.join(caseDirectory, "case.json");
  const manifest = BenchmarkCaseManifestSchema.parse(JSON.parse(await fs.readFile(manifestPath, "utf8")));
  return buildFixtureAnalysisFromManifest(manifest, caseDirectory);
}

export async function buildFixtureAnalysisFromManifest(manifest: BenchmarkCaseManifest, caseDirectory: string): Promise<IncidentAnalysis> {
  const repositoryPath = path.join(caseDirectory, "repo");
  const scan = await scanRepository(repositoryPath);
  const packed = packRepositoryContext(scan, { mode: "full-context", bugReport: manifest.bugReport });
  const fileMap = new Map(packed.includedFiles.map((file) => [file.path, file]));
  const patch = await fs.readFile(path.join(caseDirectory, manifest.knownGoodPatchPath), "utf8");
  const evidence: Evidence[] = manifest.expectedEvidence.map((reference, index) => {
    const file = fileMap.get(reference.filePath);
    if (!file) throw new Error(`Fixture evidence path missing from context: ${reference.filePath}`);
    return {
      id: `ev-${index + 1}`,
      filePath: reference.filePath,
      startLine: reference.startLine,
      endLine: reference.endLine,
      kind: inferEvidenceKind(reference.filePath),
      claim: claimFor(manifest, index),
      excerpt: excerpt(file.content, reference.startLine, reference.endLine),
      verified: true,
      relevance: index === 0 ? 1 : Math.max(0.65, 0.92 - index * 0.07)
    };
  });
  const nodes: CausalNode[] = [
    {
      id: "symptom",
      label: "Observed failure",
      kind: "symptom",
      summary: manifest.bugReport,
      filePath: manifest.expectedEvidence.at(-1)?.filePath ?? null,
      startLine: manifest.expectedEvidence.at(-1)?.startLine ?? null,
      confidence: 0.98
    },
    ...manifest.expectedCausalHops.map((hop, index): CausalNode => ({
      id: `hop-${index + 1}`,
      label: index === manifest.expectedCausalHops.length - 1 ? "Failure becomes visible" : `Causal hop ${index + 1}`,
      kind: index === manifest.expectedCausalHops.length - 1 ? "mechanism" : "mechanism",
      summary: hop,
      filePath: manifest.expectedEvidence[Math.min(index, manifest.expectedEvidence.length - 1)]?.filePath ?? null,
      startLine: manifest.expectedEvidence[Math.min(index, manifest.expectedEvidence.length - 1)]?.startLine ?? null,
      confidence: 0.9 - index * 0.05
    })),
    {
      id: "root",
      label: manifest.title,
      kind: "root-cause",
      summary: `The decisive defect is in ${manifest.expectedRootCause.filePath} at lines ${manifest.expectedRootCause.startLine}-${manifest.expectedRootCause.endLine}.`,
      filePath: manifest.expectedRootCause.filePath,
      startLine: manifest.expectedRootCause.startLine,
      confidence: 0.93
    },
    {
      id: "repair",
      label: "Minimal repair",
      kind: "repair",
      summary: "Align the divergent contract at its source and preserve the existing public behavior.",
      filePath: manifest.expectedRootCause.filePath,
      startLine: manifest.expectedRootCause.startLine,
      confidence: 0.9
    }
  ];
  const ordered = ["symptom", ...manifest.expectedCausalHops.map((_, index) => `hop-${index + 1}`), "root"];
  const edges: CausalEdge[] = ordered.slice(1).map((target, index) => ({
    id: `edge-${index + 1}`,
    source: ordered[index],
    target,
    relation: "causes",
    rationale: index === ordered.length - 2 ? "The mechanism converges on the verified defect." : "Each step constrains the next observed behavior."
  }));
  edges.push({ id: "edge-repair", source: "root", target: "repair", relation: "repairs", rationale: "The patch changes the defect without masking the symptom." });

  const rootFile = fileMap.get(manifest.expectedRootCause.filePath);
  if (!rootFile) throw new Error(`Root-cause fixture path missing: ${manifest.expectedRootCause.filePath}`);
  const fixtureBody = JSON.stringify({ manifest, patch, evidence });
  return {
    id: `fixture-${manifest.id.toLowerCase()}-${shortHash(sha256(fixtureBody), 8)}`,
    caseId: manifest.id,
    title: manifest.title,
    repositoryName: scan.name,
    repositoryHash: packed.repositoryHash,
    bugReport: manifest.bugReport,
    rootCause: {
      title: manifest.title,
      explanation: explain(manifest),
      confidence: 0.93,
      filePath: manifest.expectedRootCause.filePath,
      startLine: manifest.expectedRootCause.startLine,
      endLine: manifest.expectedRootCause.endLine,
      verified: true
    },
    causalChain: { nodes, edges },
    evidence,
    hypotheses: [
      {
        id: "hyp-supported",
        statement: `The failing behavior originates in ${manifest.expectedRootCause.filePath}.`,
        confidence: 0.93,
        status: "supported",
        supportingEvidenceIds: evidence.slice(0, 2).map((item) => item.id),
        falsificationCheck: "Restore the contract at the root-cause site and rerun the failing test.",
        result: "The known-good patch applies and the regression test passes."
      },
      {
        id: "hyp-alternative",
        statement: "The failure is caused only by the test fixture or a distractor module.",
        confidence: 0.14,
        status: "rejected",
        supportingEvidenceIds: [],
        falsificationCheck: "Inspect whether the distractor participates in the failing call path.",
        result: "The distractor is not imported by the failing execution path."
      }
    ],
    patch: {
      summary: `Repair ${manifest.expectedRootCause.filePath} at the contract boundary.`,
      diff: patch,
      touchedFiles: [...new Set(parseDiffPaths(patch))],
      risk: "low",
      rationale: "The change is local to the divergent contract and leaves the surrounding API intact."
    },
    regressionTests: [
      {
        name: `${manifest.id} regression`,
        filePath: manifest.failingTestPath,
        rationale: "The existing failing test reproduces the reported behavior."
      }
    ],
    contextReceipt: packed.receipt,
    provenance: {
      mode: "fixture",
      analysisMode: "full-context",
      model: "curated-fixture",
      promptVersion: "fixture.v1",
      schemaVersion: "repocausal.analysis.v1",
      generatedAt: new Date().toISOString(),
      responseHash: sha256(fixtureBody),
      cacheKey: null,
      latencyMs: null,
      usage: { inputTokens: null, outputTokens: null, reasoningTokens: null, cachedTokens: null },
      label: "Curated benchmark fixture, not a Savant response"
    },
    verification: null,
    retrievalComparison: null,
    summary: `${manifest.id} traces the failure from its visible symptom to ${manifest.expectedRootCause.filePath}. This replay is a curated fixture and is labeled as such.`,
    unknowns: [
      "Curated fixture replay. It is not evidence of model behavior.",
      `Root-cause excerpt begins at ${manifest.expectedRootCause.startLine} in ${rootFile.path}.`
    ]
  };
}

function inferEvidenceKind(filePath: string): Evidence["kind"] {
  if (filePath.includes("/test")) return "test";
  if (filePath.includes("migration") || filePath.includes("schema")) return "schema";
  if (filePath.endsWith(".md")) return "documentation";
  if (filePath.includes("config") || filePath.includes("flag")) return "config";
  return "source";
}

function claimFor(manifest: BenchmarkCaseManifest, index: number): string {
  if (index === 0) return `The decisive defect is located at ${manifest.expectedRootCause.filePath}:${manifest.expectedRootCause.startLine}.`;
  return `This file participates in causal hop ${index + 1} of ${manifest.expectedCausalHops.length}.`;
}

function excerpt(content: string, startLine: number, endLine: number): string {
  return content
    .split("\n")
    .slice(startLine - 1, endLine)
    .map((line, index) => `${String(startLine + index).padStart(5, " ")} │ ${line}`)
    .join("\n");
}

function explain(manifest: BenchmarkCaseManifest): string {
  return `${manifest.expectedCausalHops.join(" → ")}. The verified defect is at ${manifest.expectedRootCause.filePath}:${manifest.expectedRootCause.startLine}-${manifest.expectedRootCause.endLine}.`;
}
