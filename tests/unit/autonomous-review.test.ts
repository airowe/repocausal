import { describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import path from "node:path";
import { IncidentAnalysisSchema, type IncidentAnalysis } from "@/lib/contracts";
import { buildAutonomousReview, buildTestImpactMap } from "@/lib/analysis/autonomous-review";

async function demo(): Promise<IncidentAnalysis> {
  return IncidentAnalysisSchema.parse(JSON.parse(await fs.readFile(path.join(process.cwd(), "data", "demo", "RC-02.json"), "utf8")));
}

describe("autonomous review", () => {
  it("accepts a verified cached incident", async () => {
    const review = buildAutonomousReview(await demo());
    expect(review.decision).toBe("accept");
    expect(review.riskScore).toBeLessThan(20);
    expect(review.checks.find((item) => item.id === "verification")?.status).toBe("pass");
    expect(review.checks.find((item) => item.id === "provenance")?.status).toBe("pass");
    expect(review.trace.at(-1)?.id).toBe("decide");
  });

  it("rejects an unsafe patch path", async () => {
    const analysis = await demo();
    const unsafe = {
      ...analysis,
      patch: { ...analysis.patch, touchedFiles: ["../outside.ts"], diff: "--- a/../outside.ts\n+++ b/../outside.ts\n@@ -1 +1 @@\n-a\n+b\n" }
    };
    const review = buildAutonomousReview(unsafe);
    expect(review.decision).toBe("reject");
    expect(review.findings.some((item) => item.id === "patch-unsafe")).toBe(true);
    expect(review.findings.find((item) => item.id === "patch-unsafe")?.severity).toBe("critical");
  });

  it("rejects an unsafe path found in the diff even when touchedFiles is empty", async () => {
    const analysis = await demo();
    const review = buildAutonomousReview({
      ...analysis,
      patch: { ...analysis.patch, touchedFiles: [], diff: "--- a/../outside.ts\n+++ b/../outside.ts\n@@ -1 +1 @@\n-a\n+b\n" }
    });
    expect(review.decision).toBe("reject");
    expect(review.findings.find((item) => item.id === "patch-unsafe")).toMatchObject({ severity: "critical" });
  });

  it("rejects an unsupported diagnosis and lists every blocking finding", async () => {
    const analysis = await demo();
    const review = buildAutonomousReview({
      ...analysis,
      rootCause: { ...analysis.rootCause, verified: false, confidence: 0.95 },
      evidence: [],
      patch: { ...analysis.patch, diff: "", touchedFiles: [] },
      verification: null,
      regressionTests: [],
      hypotheses: analysis.hypotheses.slice(0, 1),
      contextReceipt: { ...analysis.contextReceipt, filesIncluded: [], truncated: true },
      provenance: { ...analysis.provenance, mode: "fixture", label: "Curated fixture" }
    });
    expect(review.decision).toBe("reject");
    expect(review.riskScore).toBe(100);
    expect(review.findings.map((item) => item.id)).toEqual(expect.arrayContaining([
      "root-unverified", "evidence-empty", "patch-missing", "verification-missing",
      "tests-missing", "hypotheses-thin", "overconfident", "fixture-provenance"
    ]));
    expect(review.checks.find((item) => item.id === "context")?.status).toBe("fail");
  });

  it("marks a partially verified repair for human review", async () => {
    const analysis = await demo();
    const review = buildAutonomousReview({
      ...analysis,
      rootCause: { ...analysis.rootCause, confidence: 0.4 },
      evidence: analysis.evidence.slice(0, 1),
      patch: { ...analysis.patch, touchedFiles: ["src/other.ts"], diff: "--- a/src/other.ts\n+++ b/src/other.ts\n@@ -1 +1 @@\n-a\n+b\n" },
      verification: { ...analysis.verification!, status: "not-run", patchApplied: true, failingBefore: false, passingAfter: false },
      contextReceipt: { ...analysis.contextReceipt, truncated: true, utilization: 0.99 }
    });
    expect(review.decision).toBe("review");
    expect(review.findings.map((item) => item.id)).toEqual(expect.arrayContaining(["evidence-thin", "patch-misaligned", "verification-partial", "context-pressure"]));
    expect(review.checks.find((item) => item.id === "calibration")?.status).toBe("warn");
  });

  it("flags a later filter blamed for a producer omission and an unrun falsification", async () => {
    const analysis = await demo();
    const review = buildAutonomousReview({
      ...analysis,
      bugReport: "The producer leaves the input out of the tree.",
      rootCause: { ...analysis.rootCause, filePath: "src/presentation/rows.ts" },
      hypotheses: analysis.hypotheses.map((hypothesis, index) => index === 0
        ? { ...hypothesis, result: "The live capture was not supplied, so the check cannot be run." }
        : hypothesis)
    });
    expect(review.decision).toBe("reject");
    expect(review.findings.map((item) => item.id)).toEqual(expect.arrayContaining(["missing-observation", "falsification-open"]));
    expect(review.checks.find((item) => item.id === "missing-observation")?.status).toBe("fail");
  });

  it("does not treat a path that merely contains present as a later filter", async () => {
    const analysis = await demo();
    const review = buildAutonomousReview({
      ...analysis,
      bugReport: "The API leaves the password out of the JSON response.",
      rootCause: { ...analysis.rootCause, filePath: "src/presenters/user.ts" }
    });
    expect(review.checks.find((item) => item.id === "missing-observation")?.status).toBe("pass");
    expect(review.findings.some((item) => item.id === "missing-observation")).toBe(false);
  });

  it("maps the repair, evidence, and regression test into an impact surface", async () => {
    const impact = buildTestImpactMap(await demo());
    expect(impact.impactedFiles).toContain("src/services/user-service.ts");
    expect(impact.testFiles.some((file) => file.includes("test"))).toBe(true);
    expect(impact.coverageStatus).toBe("verified");
    expect(impact.recommendedCommand).toContain("vitest");
    expect(impact.blastRadius).toBeGreaterThan(0);
  });

  it("distinguishes missing and proposed test impact coverage", async () => {
    const analysis = await demo();
    const missing = buildTestImpactMap({ ...analysis, verification: null, regressionTests: [], evidence: analysis.evidence.filter((item) => item.kind !== "test") });
    expect(missing.coverageStatus).toBe("missing");
    expect(missing.recommendedCommand).toBeNull();
    const proposed = buildTestImpactMap({ ...analysis, verification: null, evidence: [], regressionTests: [{ name: "regression", filePath: "tests/unit/cache.test.ts", rationale: "protect it" }] });
    expect(proposed.coverageStatus).toBe("proposed");
    expect(proposed.recommendedCommand).toBe("run tests/unit/cache.test.ts");
    expect(proposed.testFiles).toContain("tests/unit/cache.test.ts");
  });
});
