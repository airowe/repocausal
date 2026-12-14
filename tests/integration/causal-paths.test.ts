import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { buildCausalPaths } from "@/lib/analysis/comparison-insights";
import { IncidentAnalysisSchema } from "@/lib/contracts";

describe("causal paths in the published Zod replay", () => {
  it("orders the root-cause spine from cause to symptom when edges were recorded symptom-first", () => {
    const replay = JSON.parse(readFileSync("data/scale/full-context.json", "utf8")) as { analysis: unknown };
    const { nodes, edges } = IncidentAnalysisSchema.parse(replay.analysis).causalChain;
    const [spine] = buildCausalPaths(nodes, edges);
    expect(spine).toMatchObject({ nodeIds: ["R1", "M1", "S1"], edgeIds: ["E2", "E1"], includesRootCause: true });
  });
});
