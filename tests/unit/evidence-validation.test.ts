import { describe, expect, it } from "vitest";
import type { ModelAnalysis } from "@/lib/contracts";
import type { ScannedFile } from "@/lib/ingestion/types";
import { isSafeRelativePath, parseDiffPaths, verifyModelAnalysis } from "@/lib/analysis/verify-analysis";

const files: ScannedFile[] = [
  {
    path: "src/cache.ts",
    absolutePath: "/tmp/src/cache.ts",
    content: "line 1\nline 2\nline 3\nline 4\n",
    bytes: 28,
    estimatedTokens: 7,
    sha256: "a",
    category: "source",
    redactions: 0,
    priority: 1
  }
];

const model: ModelAnalysis = {
  summary: "A cache read bypasses the merged configuration.",
  rootCause: { title: "Default region leaks", explanation: "The cache imports defaults directly.", confidence: 0.9, filePath: "src/cache.ts", startLine: 2, endLine: 3 },
  causalChain: {
    nodes: [
      { id: "symptom", label: "Wrong key", kind: "symptom", summary: "The cache key names the wrong region.", filePath: "src/cache.ts", startLine: 2, confidence: 0.9 },
      { id: "root", label: "Default leaks", kind: "root-cause", summary: "The cache bypasses runtime configuration.", filePath: "src/cache.ts", startLine: 3, confidence: 0.9 }
    ],
    edges: [{ id: "e1", source: "root", target: "symptom", relation: "causes", rationale: "The wrong source produces the wrong key." }]
  },
  evidence: [
    { id: "ev-1", filePath: "src/cache.ts", startLine: 2, endLine: 3, kind: "source", claim: "The cache uses defaults.", relevance: 0.9 },
    { id: "ev-2", filePath: "src/missing.ts", startLine: 1, endLine: 1, kind: "source", claim: "Invented.", relevance: 0.8 },
    { id: "ev-3", filePath: "src/cache.ts", startLine: 3, endLine: 99, kind: "source", claim: "Out of range.", relevance: 0.8 }
  ],
  hypotheses: [{ id: "h1", statement: "Defaults are the cause.", confidence: 0.8, status: "supported", supportingEvidenceIds: ["ev-1", "ev-2"], falsificationCheck: "Change env and inspect key.", result: "Key remains default." }],
  patch: { summary: "Use runtime config.", diff: "--- a/src/cache.ts\n+++ b/src/cache.ts\n@@ -1 +1 @@\n-a\n+b\n", touchedFiles: ["src/cache.ts", "../../etc/passwd"], risk: "low", rationale: "Local." },
  regressionTests: [{ name: "region override", filePath: "tests/cache.test.ts", rationale: "Protects override." }],
  unknowns: []
};

describe("model output validation", () => {
  it("accepts only evidence that resolves to real paths and line ranges", () => {
    const result = verifyModelAnalysis(model, files);
    expect(result.evidence).toHaveLength(1);
    expect(result.evidence[0].id).toBe("ev-1");
    expect(result.evidence[0].verified).toBe(true);
    expect(result.stats.evidenceTotal).toBe(3);
    expect(result.stats.evidenceVerified).toBe(1);
    expect(result.hypotheses[0].supportingEvidenceIds).toEqual(["ev-1"]);
    expect(result.stats.unsafePatchPaths).toContain("../../etc/passwd");
  });

  it("rejects absolute and traversal paths", () => {
    expect(isSafeRelativePath("src/cache.ts")).toBe(true);
    expect(isSafeRelativePath("..hidden")).toBe(true);
    expect(isSafeRelativePath("../secret")).toBe(false);
    expect(isSafeRelativePath("src/..")).toBe(false);
    expect(isSafeRelativePath("src/../secret")).toBe(false);
    expect(isSafeRelativePath("src/secret\0.ts")).toBe(false);
    expect(isSafeRelativePath("/etc/passwd")).toBe(false);
    expect(parseDiffPaths(model.patch.diff)).toEqual(["src/cache.ts"]);
  });
});
