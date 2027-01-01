import { afterEach, describe, expect, it, vi } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { runInvestigation } from "@/lib/analysis/investigate";
import { FileAnalysisCache } from "@/lib/persistence/file-store";
import { TestEnvironmentManager } from "@/lib/environments/test-environment";
import { OperatorMemory } from "@/lib/memory/operator-memory";
import type { ModelAnalysis } from "@/lib/contracts";

const tempDirs: string[] = [];
afterEach(async () => { await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))); });

async function fixture(): Promise<{ repo: string; cache: FileAnalysisCache; environmentRoot: string }> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-investigate-"));
  tempDirs.push(root);
  const repo = path.join(root, "repo");
  await fs.mkdir(path.join(repo, "src"), { recursive: true });
  await fs.writeFile(path.join(repo, "src", "math.ts"), "export function add(a: number, b: number) {\n  return a - b;\n}\n");
  await fs.writeFile(path.join(repo, "src", "consumer.ts"), "import { add } from './math';\nexport const total = add(2, 3);\n");
  return { repo, cache: new FileAnalysisCache(path.join(root, "cache")), environmentRoot: path.join(root, "environments") };
}

function modelAnalysis(): ModelAnalysis {
  return {
    summary: "Subtraction is used where addition is expected.",
    rootCause: { title: "Wrong arithmetic operator", explanation: "The add function subtracts.", confidence: 0.98, filePath: "src/math.ts", startLine: 1, endLine: 3 },
    causalChain: {
      nodes: [
        { id: "symptom", label: "Wrong total", kind: "symptom", summary: "The consumer receives -1.", filePath: "src/consumer.ts", startLine: 2, confidence: 0.9 },
        { id: "root", label: "Subtraction", kind: "root-cause", summary: "The add implementation subtracts.", filePath: "src/math.ts", startLine: 2, confidence: 0.98 }
      ],
      edges: [{ id: "e", source: "root", target: "symptom", relation: "causes", rationale: "Wrong operation produces wrong total." }]
    },
    evidence: [
      { id: "ev-1", filePath: "src/math.ts", startLine: 1, endLine: 3, kind: "source", claim: "The function returns a - b.", relevance: 1 },
      { id: "ev-2", filePath: "src/consumer.ts", startLine: 1, endLine: 2, kind: "source", claim: "The consumer expects add.", relevance: 1 }
    ],
    hypotheses: [
      { id: "h1", statement: "The operator is wrong.", confidence: 0.98, status: "supported", supportingEvidenceIds: ["ev-1"], falsificationCheck: "Change to addition.", result: "The value becomes 5." },
      { id: "h2", statement: "The consumer passes wrong inputs.", confidence: 0.2, status: "rejected", supportingEvidenceIds: ["ev-2"], falsificationCheck: "Inspect the consumer.", result: "Inputs are 2 and 3." }
    ],
    patch: { summary: "Use addition.", diff: "--- a/src/math.ts\n+++ b/src/math.ts\n@@ -1,3 +1,3 @@\n export function add(a: number, b: number) {\n-  return a - b;\n+  return a + b;\n }\n", touchedFiles: ["src/math.ts"], risk: "low", rationale: "Direct repair." },
    regressionTests: [{ name: "adds positive numbers", filePath: "src/math.test.ts", rationale: "Locks the contract." }],
    unknowns: []
  };
}

describe("investigation workflow", () => {
  it("composes analysis, isolated trusted verification, review and optional cleanup", async () => {
    const { repo, cache, environmentRoot } = await fixture();
    const stages: string[] = [];
    const result = await runInvestigation({
      repositoryPath: repo,
      bugReport: "add(2, 3) returns -1 instead of 5",
      authorizeRemoteAnalysis: true,
      cache,
      environmentRoot,
      cleanup: true,
      runTests: true,
      testCommand: "node -e 'const fs=require(\"fs\");process.exit(fs.readFileSync(\"src/math.ts\",\"utf8\").includes(\"return a + b;\")?0:1)'",
      onProgress: (event) => stages.push(event.stage),
      savant: async () => ({
        analysis: modelAnalysis(),
        usage: { inputTokens: 100, outputTokens: 50, reasoningTokens: 20, cachedTokens: 0 },
        latencyMs: 12,
        responseHashInput: JSON.stringify(modelAnalysis()),
        requestId: "resp_investigate"
      })
    });
    expect(result.incident.verification).toMatchObject({
      status: "passed",
      patchApplied: true,
      testsRun: true,
      failingBefore: true,
      passingAfter: true
    });
    expect(result.review.decision).toBe("accept");
    expect(result.environment?.status).toBe("verified");
    expect(await new TestEnvironmentManager(environmentRoot).get(result.environment!.id)).toBeNull();
  }, 30_000);

  it("reports baseline and prove-repair progress for the repair loop", async () => {
    const { repo, cache, environmentRoot } = await fixture();
    const stages: string[] = [];
    await runInvestigation({
      repositoryPath: repo,
      bugReport: "add(2, 3) returns -1 instead of 5",
      authorizeRemoteAnalysis: true,
      cache,
      environmentRoot,
      cleanup: true,
      runTests: true,
      testCommand: "node -e 'const fs=require(\"fs\");process.exit(fs.readFileSync(\"src/math.ts\",\"utf8\").includes(\"return a + b;\")?0:1)'",
      onProgress: (event) => stages.push(event.stage),
      savant: async () => ({
        analysis: modelAnalysis(),
        usage: { inputTokens: 100, outputTokens: 50, reasoningTokens: 20, cachedTokens: 0 },
        latencyMs: 12,
        responseHashInput: JSON.stringify(modelAnalysis()),
        requestId: "resp_investigate_progress"
      })
    });
    expect(stages[0]).toBe("baseline");
    expect(stages).toContain("prove-repair");
  }, 30_000);

  it("records a patch-invalid lesson when the candidate diff does not apply", async () => {
    const { repo, cache, environmentRoot } = await fixture();
    const operatorFile = path.join(path.dirname(repo), "operator-memory.json");
    const causalFile = path.join(path.dirname(repo), "causal-memory.json");
    const { OperatorMemory } = await import("@/lib/memory/operator-memory");
    const { CausalMemory } = await import("@/lib/memory/causal-memory");
    const result = await runInvestigation({
      repositoryPath: repo,
      bugReport: "add(2, 3) returns -1 instead of 5",
      authorizeRemoteAnalysis: true,
      cache,
      environmentRoot,
      runTests: true,
      testCommand: "node -e 'const fs=require(\"fs\");process.exit(fs.readFileSync(\"src/math.ts\",\"utf8\").includes(\"return a + b;\")?0:1)'",
      operatorMemory: new OperatorMemory(operatorFile),
      causalMemory: new CausalMemory(causalFile),
      savant: async () => ({
        analysis: { ...modelAnalysis(), patch: { ...modelAnalysis().patch, diff: "--- a/src/missing.ts\n+++ b/src/missing.ts\n@@ -1 +1 @@\n-old\n+new\n" } },
        usage: { inputTokens: 100, outputTokens: 50, reasoningTokens: 20, cachedTokens: 0 },
        latencyMs: 12,
        responseHashInput: "invalid-patch",
        requestId: "resp_invalid"
      })
    });
    expect(result.incident.verification).toMatchObject({ status: "patch-invalid", patchApplied: false });
    expect((await new OperatorMemory(operatorFile).outcomesFor("default", result.incident.repositoryHash))[0]?.lesson).toContain("did not apply");
  }, 30_000);

  it("requires both --run-tests and --test-command when executing a trusted command", async () => {
    const { repo, cache } = await fixture();
    await expect(runInvestigation({ repositoryPath: repo, bugReport: "wrong total", cache, savant: vi.fn(), runTests: true }))
      .rejects.toThrow("--run-tests requires --test-command");
    await expect(runInvestigation({ repositoryPath: repo, bugReport: "wrong total", cache, savant: vi.fn(), testCommand: "true" }))
      .rejects.toThrow("--test-command requires --run-tests");
  });

  const savantReply = async () => ({
    analysis: modelAnalysis(),
    usage: { inputTokens: 100, outputTokens: 50, reasoningTokens: 20, cachedTokens: 0 },
    latencyMs: 12,
    responseHashInput: JSON.stringify(modelAnalysis()),
    requestId: "resp_setup"
  });

  it("installs dependencies with the setup command before verification", async () => {
    const { repo, cache, environmentRoot } = await fixture();
    const result = await runInvestigation({
      repositoryPath: repo,
      bugReport: "add(2, 3) returns -1 instead of 5",
      authorizeRemoteAnalysis: true,
      cache,
      environmentRoot,
      runTests: true,
      setupCommand: "touch installed",
      testCommand: "test -f installed && grep -q 'a + b' src/math.ts",
      savant: savantReply
    });
    expect(result.incident.verification).toMatchObject({ status: "passed", failingBefore: true, passingAfter: true });
  }, 30_000);

  it("keeps the analysis and claims no test evidence when the setup command fails", async () => {
    const { repo, cache, environmentRoot } = await fixture();
    const result = await runInvestigation({
      repositoryPath: repo,
      bugReport: "add(2, 3) returns -1 instead of 5",
      authorizeRemoteAnalysis: true,
      cache,
      environmentRoot,
      cleanup: true,
      runTests: true,
      setupCommand: "echo 'no lockfile' >&2; exit 1",
      testCommand: "true",
      savant: savantReply
    });
    expect(result.incident.rootCause.filePath).toBe("src/math.ts");
    expect(result.incident.verification).toMatchObject({
      status: "not-run",
      patchApplied: false,
      testsRun: false,
      failingBefore: null,
      passingAfter: null,
      stderr: "Setup command failed (exit 1): no lockfile"
    });
    expect(result.review.decision).not.toBe("accept");
    expect(await new TestEnvironmentManager(environmentRoot).list()).toEqual([]);
  }, 30_000);

  it("keeps the earlier lesson when a later setup command fails", async () => {
    const { repo, cache, environmentRoot } = await fixture();
    const operatorMemory = new OperatorMemory(path.join(path.dirname(repo), "operator-memory.json"));
    const lessonAfter = async (setupCommand: string) => {
      await runInvestigation({
        repositoryPath: repo,
        bugReport: "add(2, 3) returns -1 instead of 5",
        authorizeRemoteAnalysis: true,
        tenant: "setup-lesson",
        cache,
        environmentRoot,
        operatorMemory,
        runTests: true,
        setupCommand,
        testCommand: "false",
        savant: savantReply
      });
      const { outcomes } = await operatorMemory.list("setup-lesson");
      return outcomes.map((item) => [item.verificationStatus, item.lesson]);
    };
    const lesson = [["failed", "A previous repair applied, but red-to-green verification did not pass."]];
    expect(await lessonAfter("true")).toEqual(lesson);
    expect(await lessonAfter("false")).toEqual(lesson);
  }, 30_000);

  it("does not call a crashed baseline a failing regression", async () => {
    const { repo, cache, environmentRoot } = await fixture();
    const result = await runInvestigation({
      repositoryPath: repo,
      bugReport: "add(2, 3) returns -1 instead of 5",
      authorizeRemoteAnalysis: true,
      cache,
      environmentRoot,
      runTests: true,
      testCommand: "grep -q 'a + b' src/math.ts || exit 139",
      savant: savantReply
    });
    expect(result.incident.verification).toMatchObject({ status: "failed", failingBefore: false });
  }, 30_000);

  it("requires --run-tests for a setup command", async () => {
    const { repo, cache } = await fixture();
    await expect(runInvestigation({ repositoryPath: repo, bugReport: "wrong total", cache, savant: vi.fn(), setupCommand: "true" }))
      .rejects.toThrow("--setup-command requires --run-tests");
  });

  it("still diagnoses when the current tree has no failing test, then requires the proposed tests to fail before the fix", async () => {
    const { repo, cache, environmentRoot } = await fixture();
    const result = await runInvestigation({
      repositoryPath: repo,
      bugReport: "add(2, 3) returns -1 instead of 5",
      authorizeRemoteAnalysis: true,
      cache,
      environmentRoot,
      cleanup: true,
      runTests: true,
      testCommand: "node -e 'const fs=require(\"fs\"); if (!fs.existsSync(\"src/math.test.js\")) process.exit(1); process.exit(fs.readFileSync(\"src/math.ts\",\"utf8\").includes(\"return a + b;\")?0:1)'",
      savant: async () => ({
        analysis: {
          ...modelAnalysis(),
          testPatch: {
            summary: "Prove addition.",
            diff: "--- /dev/null\n+++ b/src/math.test.js\n@@ -0,0 +1,4 @@\n+import { add } from './math.ts';\n+if (add(2, 3) !== 5) {\n+  throw new Error('expected 5');\n+}\n",
            touchedFiles: ["src/math.test.js"],
            risk: "low",
            rationale: "Locks the reported total."
          }
        },
        usage: { inputTokens: 100, outputTokens: 50, reasoningTokens: 20, cachedTokens: 0 },
        latencyMs: 12,
        responseHashInput: JSON.stringify(modelAnalysis()),
        requestId: "resp_tdd_write"
      })
    });
    expect(result.incident.testPatch?.touchedFiles).toContain("src/math.test.js");
    expect(result.incident.verification).toMatchObject({
      status: "passed",
      failingBefore: true,
      passingAfter: true
    });
  }, 30_000);

  it("refuses to continue when the trusted test command never ran", async () => {
    const { repo, cache, environmentRoot } = await fixture();
    const savant = vi.fn();
    await expect(runInvestigation({
      repositoryPath: repo,
      bugReport: "wrong total",
      authorizeRemoteAnalysis: true,
      cache,
      environmentRoot,
      cleanup: true,
      runTests: true,
      testCommand: "causehound-missing-runner-xyz",
      savant
    })).rejects.toThrow("The trusted test command did not run");
    expect(savant).not.toHaveBeenCalled();
  });

  it("sends the failing test output into analysis before proposing a repair", async () => {
    const { repo, cache, environmentRoot } = await fixture();
    let seen = "";
    await runInvestigation({
      repositoryPath: repo,
      bugReport: "add(2, 3) returns -1 instead of 5",
      authorizeRemoteAnalysis: true,
      cache,
      environmentRoot,
      cleanup: true,
      runTests: true,
      testCommand: "node -e 'const fs=require(\"fs\");process.exit(fs.readFileSync(\"src/math.ts\",\"utf8\").includes(\"return a + b;\")?0:1)'",
      savant: async (request) => {
        seen = request.bugReport;
        return {
          analysis: modelAnalysis(),
          usage: { inputTokens: 100, outputTokens: 50, reasoningTokens: 20, cachedTokens: 0 },
          latencyMs: 12,
          responseHashInput: JSON.stringify(modelAnalysis()),
          requestId: "resp_tdd"
        };
      }
    });
    expect(seen).toContain("<FAILING_TEST>");
    expect(seen).toContain("add(2, 3) returns -1 instead of 5");
  }, 30_000);

  it("does not run the trusted command before a live call is authorized", async () => {
    const { repo, cache, environmentRoot } = await fixture();
    const marker = path.join(path.dirname(repo), "unauthorized-ran");
    const savant = vi.fn();
    await expect(runInvestigation({
      repositoryPath: repo,
      bugReport: "add(2, 3) returns -1 instead of 5",
      cache,
      environmentRoot,
      runTests: true,
      testCommand: `touch ${marker}`,
      savant
    })).rejects.toThrow("Remote analysis requires explicit authorization");
    expect(savant).not.toHaveBeenCalled();
    await expect(fs.access(marker)).rejects.toThrow();
  });

  it("records that proposed tests were applied only when a test patch ran", async () => {
    const { repo, cache, environmentRoot } = await fixture();
    const withoutTests = await runInvestigation({
      repositoryPath: repo,
      bugReport: "add(2, 3) returns -1 instead of 5",
      authorizeRemoteAnalysis: true,
      cache,
      environmentRoot,
      runTests: true,
      testCommand: "node -e 'const fs=require(\"fs\");process.exit(fs.readFileSync(\"src/math.ts\",\"utf8\").includes(\"return a + b;\")?0:1)'",
      savant: async () => ({
        analysis: modelAnalysis(),
        usage: { inputTokens: 100, outputTokens: 50, reasoningTokens: 20, cachedTokens: 0 },
        latencyMs: 12,
        responseHashInput: "no-test-patch",
        requestId: "resp_no_test_patch"
      })
    });
    expect(withoutTests.incident.verification?.testPatchApplied).toBe(false);
  }, 30_000);
});
