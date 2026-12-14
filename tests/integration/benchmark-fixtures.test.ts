import { describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import path from "node:path";
import { BenchmarkCaseManifestSchema } from "@/lib/contracts";
import { verifyPatch } from "@/lib/analysis/verify-patch";
import { scoreIncident } from "@/lib/benchmark/scoring";
import { IncidentAnalysisSchema } from "@/lib/contracts";

const root = process.cwd();

describe("benchmark fixtures", () => {
  it("each case fails before the known-good patch and passes after it", async () => {
    const directories = (await fs.readdir(path.join(root, "benchmarks"))).filter((name) => name.startsWith("RC-")).sort();
    expect(directories).toHaveLength(5);
    for (const directory of directories) {
      const caseDirectory = path.join(root, "benchmarks", directory);
      const manifest = BenchmarkCaseManifestSchema.parse(JSON.parse(await fs.readFile(path.join(caseDirectory, "case.json"), "utf8")));
      const diff = await fs.readFile(path.join(caseDirectory, manifest.knownGoodPatchPath), "utf8");
      const verification = await verifyPatch({ repositoryPath: path.join(caseDirectory, "repo"), diff, testCommand: manifest.testCommand });
      expect(verification.failingBefore, `${manifest.id} should fail before`).toBe(true);
      expect(verification.passingAfter, `${manifest.id} should pass after`).toBe(true);
      expect(verification.status).toBe("passed");
      const demo = IncidentAnalysisSchema.parse(JSON.parse(await fs.readFile(path.join(root, "data", "demo", `${manifest.id}.json`), "utf8")));
      const score = scoreIncident(demo, manifest);
      expect(score.rootCauseAccuracy).toBe(1);
      expect(score.overall).toBeGreaterThan(0.9);
    }
  }, 60_000);
});

describe("verification boundaries", () => {
  const directory = path.join(root, "benchmarks", "RC-02-cache-invalidation");
  const repositoryPath = path.join(directory, "repo");

  it("checks applicability but refuses shell commands and unreviewed output", async () => {
    const diff = await fs.readFile(path.join(directory, "fix.patch"), "utf8");
    const manifest = JSON.parse(await fs.readFile(path.join(directory, "case.json"), "utf8"));
    const command = await verifyPatch({ repositoryPath, diff, testCommand: "exit 0" });
    expect(command).toMatchObject({ patchApplied: true, status: "not-run", testsRun: false });
    const changed = await verifyPatch({
      repositoryPath, diff: diff.replace("+  if (updated)", "+  if (true)"), testCommand: manifest.testCommand
    });
    expect(changed).toMatchObject({ patchApplied: true, status: "not-run", testsRun: false });
    const demo = IncidentAnalysisSchema.parse(JSON.parse(await fs.readFile(path.join(root, "data/demo/RC-02.json"), "utf8")));
    expect(scoreIncident({ ...demo, verification: changed }, manifest).regressionTestPassRate).toBe(0);
    expect(scoreIncident({ ...demo, verification: { ...changed, testsRun: true, passingAfter: false } }, manifest).regressionTestPassRate).toBe(0);
  });

  it("rejects unsafe patch targets", async () => {
    const result = await verifyPatch({ repositoryPath, diff: "--- a/../outside\n+++ b/../outside\n@@ -1 +1 @@\n-old\n+new\n" });
    expect(result).toMatchObject({ patchApplied: false, status: "patch-invalid", testsRun: false });
  });
});
