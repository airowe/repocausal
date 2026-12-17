import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { analyzeRepository } from "@/lib/analysis/analysis-service";
import { FileAnalysisCache } from "@/lib/persistence/file-store";
import type { ModelAnalysis } from "@/lib/contracts";

const tempDirs: string[] = [];
afterEach(async () => { await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))); });

describe("analysis service", () => {
  it("packs, validates, verifies, and caches a structured Savant result", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "repocausal-analysis-"));
    tempDirs.push(root);
    const repo = path.join(root, "repo");
    await fs.mkdir(path.join(repo, "src"), { recursive: true });
    await fs.writeFile(path.join(repo, "src", "math.ts"), "export function add(a: number, b: number) {\n  return a - b;\n}\n");
    await fs.writeFile(path.join(repo, "src", "consumer.ts"), "import { add } from './math';\nexport const total = add(2, 3);\n");
    const modelAnalysis: ModelAnalysis = {
      summary: "Subtraction is used where addition is expected.",
      rootCause: { title: "Wrong arithmetic operator", explanation: "The add function subtracts.", confidence: 0.98, filePath: "src/math.ts", startLine: 1, endLine: 3 },
      causalChain: {
        nodes: [
          { id: "symptom", label: "Wrong total", kind: "symptom", summary: "The consumer receives -1.", filePath: "src/consumer.ts", startLine: 2, confidence: 0.9 },
          { id: "root", label: "Subtraction", kind: "root-cause", summary: "The add implementation subtracts.", filePath: "src/math.ts", startLine: 2, confidence: 0.98 }
        ],
        edges: [{ id: "e", source: "root", target: "symptom", relation: "causes", rationale: "Wrong operation produces wrong total." }]
      },
      evidence: [{ id: "ev-1", filePath: "src/math.ts", startLine: 1, endLine: 3, kind: "source", claim: "The function returns a - b.", relevance: 1 }],
      hypotheses: [{ id: "h", statement: "The operator is wrong.", confidence: 0.98, status: "supported", supportingEvidenceIds: ["ev-1"], falsificationCheck: "Change to addition.", result: "The value becomes 5." }],
      patch: { summary: "Use addition.", diff: "--- a/src/math.ts\n+++ b/src/math.ts\n@@ -1,3 +1,3 @@\n export function add(a: number, b: number) {\n-  return a - b;\n+  return a + b;\n }\n", touchedFiles: ["src/math.ts"], risk: "low", rationale: "Direct repair." },
      regressionTests: [{ name: "adds positive numbers", filePath: "src/math.test.ts", rationale: "Locks the contract." }],
      unknowns: []
    };
    const progress: string[] = [];
    const result = await analyzeRepository({
      onProgress: (event) => progress.push(event.stage),
      repositoryPath: repo,
      bugReport: "add(2, 3) returns -1 instead of 5",
      authorizeRemoteAnalysis: true,
      cache: new FileAnalysisCache(path.join(root, "cache")),
      savant: async () => ({
        analysis: modelAnalysis,
        usage: { inputTokens: 100, outputTokens: 50, reasoningTokens: 20, cachedTokens: 0 },
        latencyMs: 12,
        responseHashInput: JSON.stringify(modelAnalysis),
        requestId: "resp_test"
      })
    });
    expect(result.cacheHit).toBe(false);
    expect(progress).toEqual(expect.arrayContaining(["scan", "pack", "cache-check", "savant-request", "validate", "evidence", "cache-write", "complete"]));
    expect(result.incident.rootCause.verified).toBe(true);
    expect(result.incident.evidence[0].excerpt).toContain("return a - b");
    expect(result.incident.provenance.mode).toBe("live");
    const replay = await analyzeRepository({
      repositoryPath: repo,
      bugReport: "add(2, 3) returns -1 instead of 5",
      offline: true,
      cache: new FileAnalysisCache(path.join(root, "cache"))
    });
    expect(replay.cacheHit).toBe(true);
    expect(replay.incident.provenance.mode).toBe("cached");
  });
});
