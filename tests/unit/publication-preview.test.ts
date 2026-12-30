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
        stderr: "before failed\nafter passed"
      } : null
    });
    expect(preview.ready).toBe(true);
    expect(preview.body).toContain("## Failing tests");
    expect(preview.body).toContain("Reproduce the stale read.");
    expect(preview.body).toContain("Full environment command");
    expect(preview.body).toContain("before failed");
  });

  it("blocks publication when verification was not completed", async () => {
    const analysis = IncidentAnalysisSchema.parse(JSON.parse(await fs.readFile("data/demo/RC-02.json", "utf8")));
    const preview = buildPublicationPreview({ ...analysis, verification: null });
    expect(preview.ready).toBe(false);
    expect(preview.blockers.join(" ")).toContain("red-to-green");
    expect(preview.check.conclusion).toBe("failure");
  });
});
