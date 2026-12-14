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

  it("maps the repair, evidence, and regression test into an impact surface", async () => {
    const impact = buildTestImpactMap(await demo());
    expect(impact.impactedFiles).toContain("src/services/user-service.ts");
    expect(impact.testFiles.some((file) => file.includes("test"))).toBe(true);
    expect(impact.coverageStatus).toBe("verified");
    expect(impact.recommendedCommand).toContain("vitest");
    expect(impact.blastRadius).toBeGreaterThan(0);
  });
});
