import { afterEach, describe, expect, it, vi } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { analyzeRepository } from "@/lib/analysis/analysis-service";
import { FileAnalysisCache } from "@/lib/persistence/file-store";
import type { ModelAnalysis } from "@/lib/contracts";

const tempDirs: string[] = [];
afterEach(async () => { await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))); });

describe("analysis service fail-closed branches", () => {
  it("requires an included counterfactual path, cache on offline runs and explicit remote authorization", async () => {
    const { repo, cache } = await fixture();
    const savant = vi.fn();
    await expect(analyzeRepository({ repositoryPath: repo, bugReport: "wrong total", mode: "counterfactual", omitPaths: ["src/missing.ts"], authorizeRemoteAnalysis: true, cache, savant })).rejects.toThrow("included repository-relative path");
    await expect(analyzeRepository({ repositoryPath: repo, bugReport: "wrong total", offline: true, cache, savant })).rejects.toThrow("No cached analysis matches");
    await expect(analyzeRepository({ repositoryPath: repo, bugReport: "wrong total", cache, savant })).rejects.toThrow("explicit authorization");
    expect(savant).not.toHaveBeenCalled();
  });

  it("refuses live remote analysis in air-gapped mode", async () => {
    const previous = process.env.CAUSEHOUND_AIR_GAPPED;
    process.env.CAUSEHOUND_AIR_GAPPED = "1";
    try {
      const { repo, cache } = await fixture();
      const savant = vi.fn();
      await expect(analyzeRepository({ repositoryPath: repo, bugReport: "wrong total", authorizeRemoteAnalysis: true, cache, savant })).rejects.toThrow("air-gapped mode");
      expect(savant).not.toHaveBeenCalled();
    } finally {
      if (previous === undefined) delete process.env.CAUSEHOUND_AIR_GAPPED; else process.env.CAUSEHOUND_AIR_GAPPED = previous;
    }
  });

  it("verifies a patch on live and cached runs and rejects tampered cached provenance", async () => {
    const { repo, cache } = await fixture();
    const progress: string[] = [];
    const live = await analyzeRepository({
      repositoryPath: repo,
      bugReport: "wrong total",
      authorizeRemoteAnalysis: true,
      verifyPatchResult: true,
      cache,
      savant: async () => ({ analysis: modelAnalysis(), usage: { inputTokens: 10, outputTokens: 5, reasoningTokens: 0, cachedTokens: 0 }, latencyMs: 2, responseHashInput: "response", requestId: "resp" }),
      onProgress: (event) => progress.push(event.stage)
    });
    expect(progress).toContain("patch-verification");
    expect(live.incident.verification).toMatchObject({ status: "not-run", patchApplied: true });
    const replay = await analyzeRepository({ repositoryPath: repo, bugReport: "wrong total", offline: true, verifyPatchResult: true, cache });
    expect(replay.cacheHit).toBe(true);
    expect(replay.incident.verification).toMatchObject({ status: "not-run", patchApplied: true });

    const record = (await cache.list())[0];
    record.incident!.provenance.responseHash = "f".repeat(64);
    await cache.set(record);
    await expect(analyzeRepository({ repositoryPath: repo, bugReport: "wrong total", offline: true, cache })).rejects.toThrow("Cached provenance does not match");
  });
});

async function fixture(): Promise<{ repo: string; cache: FileAnalysisCache }> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-analysis-branches-"));
  tempDirs.push(root);
  const repo = path.join(root, "repo");
  await fs.mkdir(path.join(repo, "src"), { recursive: true });
  await fs.writeFile(path.join(repo, "src", "math.ts"), "export function add(a: number, b: number) {\n  return a - b;\n}\n");
  return { repo, cache: new FileAnalysisCache(path.join(root, "cache")) };
}

function modelAnalysis(): ModelAnalysis {
  return {
    summary: "Subtraction is used where addition is expected.",
    rootCause: { title: "Wrong arithmetic operator", explanation: "The add function subtracts.", confidence: 0.98, filePath: "src/math.ts", startLine: 1, endLine: 3 },
    causalChain: {
      nodes: [
        { id: "symptom", label: "Wrong total", kind: "symptom", summary: "The consumer receives -1.", filePath: "src/math.ts", startLine: 2, confidence: 0.9 },
        { id: "root", label: "Subtraction", kind: "root-cause", summary: "The add implementation subtracts.", filePath: "src/math.ts", startLine: 2, confidence: 0.98 }
      ],
      edges: [{ id: "e", source: "root", target: "symptom", relation: "causes", rationale: "Wrong operation produces wrong total." }]
    },
    evidence: [{ id: "ev-1", filePath: "src/math.ts", startLine: 1, endLine: 3, kind: "source", claim: "The function returns a - b.", relevance: 1 }],
    hypotheses: [{ id: "h", statement: "The operator is wrong.", confidence: 0.98, status: "supported", supportingEvidenceIds: ["ev-1"], falsificationCheck: "Change to addition.", result: "The value becomes 5." }],
    patch: { summary: "Use addition.", diff: "--- a/src/math.ts\n+++ b/src/math.ts\n@@ -1,3 +1,3 @@\n export function add(a: number, b: number) {\n-  return a - b;\n+  return a + b;\n }\n", touchedFiles: ["src/math.ts"], risk: "low", rationale: "Direct repair." },
    regressionTests: [],
    unknowns: []
  };
}
