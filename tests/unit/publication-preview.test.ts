import { describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import { IncidentAnalysisSchema } from "@/lib/contracts";
import { buildPublicationPreview } from "@/lib/codehost/publication-preview";

describe("publication preview", () => {
  it("marks a verified repair ready and includes evidence and receipt context", async () => {
    const analysis = IncidentAnalysisSchema.parse(JSON.parse(await fs.readFile("data/demo/RC-02.json", "utf8")));
    const preview = buildPublicationPreview(analysis);
    expect(preview.ready).toBe(true);
    expect(preview.blockers).toEqual([]);
    expect(preview.body).toContain("## Root cause");
    expect(preview.body).toContain("## Verification");
    expect(preview.body).toContain(analysis.contextReceipt.manifestSha256);
    expect(preview.check.conclusion).toBe("success");
  });

  it("includes the proposed failing tests and environment evidence in the pull request body", async () => {
    const analysis = IncidentAnalysisSchema.parse(JSON.parse(await fs.readFile("data/demo/RC-02.json", "utf8")));
    const preview = buildPublicationPreview({
      ...analysis,
      testPatch: {
        summary: "Reproduce the stale read.",
        diff: "--- a/src/cache.test.ts\n+++ b/src/cache.test.ts\n@@ -1 +1 @@\n-old\n+stale\n",
        touchedFiles: ["src/cache.test.ts"],
        risk: "low",
        rationale: "Locks the reported failure."
      },
      verification: analysis.verification ? {
        ...analysis.verification,
        testPatchApplied: true,
        fullSuiteCommand: "pnpm test",
        fullSuitePassed: true,
        stdout: "before failed\nafter passed",
        stderr: ""
      } : null
    });
    expect(preview.ready).toBe(true);
    expect(preview.body).toContain("## Failing tests");
    expect(preview.body).toContain("Reproduce the stale read.");
    expect(preview.body).toContain("Full environment command");
    expect(preview.body).toContain("before failed");
  });

  it("does not claim tests were applied when verification never applied a test patch", async () => {
    const analysis = IncidentAnalysisSchema.parse(JSON.parse(await fs.readFile("data/demo/RC-02.json", "utf8")));
    const preview = buildPublicationPreview({
      ...analysis,
      verification: analysis.verification ? { ...analysis.verification, testPatchApplied: false, stdout: "[before]\nstdout-failure-detail\n[after]\nstdout-pass-detail", stderr: "[before]\n\n[after]\n" } : null
    });
    expect(preview.body).not.toContain("The proposed tests were applied");
    expect(preview.body).toContain("stdout-failure-detail");
  });

  it("blocks a test patch whose diff leaves the repository or edits production code", async () => {
    const analysis = IncidentAnalysisSchema.parse(JSON.parse(await fs.readFile("data/demo/RC-02.json", "utf8")));
    const unsafe = buildPublicationPreview({
      ...analysis,
      testPatch: {
        summary: "Escape.",
        diff: "--- a/../outside.txt\n+++ b/../outside.txt\n@@ -1 +1 @@\n-old\n+new\n",
        touchedFiles: [],
        risk: "low",
        rationale: "Unsafe."
      }
    });
    expect(unsafe.ready).toBe(false);
    expect(unsafe.blockers.join(" ")).toContain("unsafe path");
    const production = buildPublicationPreview({
      ...analysis,
      testPatch: {
        summary: "Edit source.",
        diff: "--- a/src/cache.ts\n+++ b/src/cache.ts\n@@ -1 +1 @@\n-old\n+new\n",
        touchedFiles: ["src/cache.ts"],
        risk: "low",
        rationale: "Not a test."
      }
    });
    expect(production.ready).toBe(false);
    expect(production.blockers.join(" ")).toContain("non-test path");
  });

  it("blocks publication when verification was not completed", async () => {
    const analysis = IncidentAnalysisSchema.parse(JSON.parse(await fs.readFile("data/demo/RC-02.json", "utf8")));
    const preview = buildPublicationPreview({ ...analysis, verification: null });
    expect(preview.ready).toBe(false);
    expect(preview.blockers.join(" ")).toContain("red-to-green");
    expect(preview.check.conclusion).toBe("failure");
  });
});
