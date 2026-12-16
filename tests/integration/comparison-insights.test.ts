import { promises as fs } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { IncidentAnalysisSchema, type IncidentAnalysis } from "@/lib/contracts";
import {
  buildCausalPaths,
  buildContextDelta,
  buildRepairTournament,
  projectContextBudget,
  projectContextExclusions
} from "@/lib/analysis/comparison-insights";

describe("comparison insights", () => {
  it("shows the decisive RC-02 file disappearing from fragmented context", async () => {
    const incidents = await loadRc02();
    const delta = buildContextDelta(incidents);
    expect(delta).not.toBeNull();
    expect(delta?.decisivePath).toBe("src/services/user-service.ts");
    expect(delta?.decisiveMisses).toEqual(["retrieval", "counterfactual"]);
    const decisive = delta?.differingFiles.find((file) => file.decisive);
    expect(decisive).toMatchObject({ path: "src/services/user-service.ts", decisive: true, fullOnly: true });
    expect(decisive?.missingFrom).toEqual(expect.arrayContaining(["Top two", "Root file removed"]));
    expect(delta?.modes.find((mode) => mode.label === "Full context")?.decisivePresent).toBe(true);
    expect(delta?.modes.find((mode) => mode.label === "Top two")?.decisivePresent).toBe(false);
  });

  it("surfaces two passing RC-02 repairs with different patch surfaces", async () => {
    const tournament = buildRepairTournament(await loadRc02());
    expect(tournament).not.toBeNull();
    expect(tournament?.verifiedCount).toBe(2);
    expect(tournament?.divergentVerifiedRepairs).toBe(true);
    expect(tournament?.candidates[0]).toMatchObject({
      mode: "full-context",
      verdict: "winner",
      touchesDecisiveFile: true
    });
    expect(tournament?.candidates.find((candidate) => candidate.mode === "retrieval")).toMatchObject({
      verdict: "verified-alternative",
      rootCauseMatchesReference: false,
      touchesDecisiveFile: false
    });
  });

  it("projects when the decisive file falls outside a reduced context budget", async () => {
    const incidents = await loadRc02();
    const full = incidents.find((incident) => incident.provenance.analysisMode === "full-context");
    expect(full).toBeDefined();
    const receipt = full!.contextReceipt;
    const decisive = full!.rootCause.filePath;
    const compressed = projectContextBudget(receipt, receipt.estimatedTokens * 0.45, [decisive]);
    const sufficient = projectContextBudget(receipt, receipt.estimatedTokens * 0.5, [decisive]);
    expect(compressed.protectedRetained[decisive]).toBe(false);
    expect(sufficient.protectedRetained[decisive]).toBe(true);
    expect(compressed.retained.length).toBeLessThan(receipt.filesIncluded.length);
  });

  it("ranks the root-cause spine ahead of contributing paths", async () => {
    const incidents = await loadRc02();
    const full = incidents.find((incident) => incident.provenance.analysisMode === "full-context");
    expect(full).toBeDefined();
    const paths = buildCausalPaths(full!.causalChain.nodes, full!.causalChain.edges);
    expect(paths.length).toBeGreaterThan(0);
    expect(paths[0].includesRootCause).toBe(true);
    expect(paths[0].nodeIds).toContain("root-cause");
    expect(paths.some((item) => !item.includesRootCause)).toBe(true);
  });

  it("projects explicit file exclusions without rerunning the model", async () => {
    const receipt = JSON.parse(await fs.readFile("data/demo/RC-02.json", "utf8")).contextReceipt;
    const projection = projectContextExclusions(receipt, ["src/services/user-service.ts"], "src/services/user-service.ts", ["src/services/user-service.ts", "src/cache/user-cache.ts"]);
    expect(projection.rootCauseRetained).toBe(false);
    expect(projection.evidenceRetained).toBe(1);
    expect(projection.evidenceTotal).toBe(2);
    expect(projection.excludedFiles).toBe(1);
    expect(projection.retainedTokens).toBeLessThan(receipt.estimatedTokens);
  });
});

async function loadRc02(): Promise<IncidentAnalysis[]> {
  const root = process.cwd();
  const demo = IncidentAnalysisSchema.parse(JSON.parse(await fs.readFile(path.join(root, "data", "demo", "RC-02.json"), "utf8")));
  const names = await fs.readdir(path.join(root, "data", "replays"));
  const alternatives: IncidentAnalysis[] = [];
  for (const name of names.filter((entry) => entry.endsWith(".json"))) {
    const incident = IncidentAnalysisSchema.parse(JSON.parse(await fs.readFile(path.join(root, "data", "replays", name), "utf8")).incident);
    if (incident.caseId === "RC-02" && incident.provenance.analysisMode !== "full-context") alternatives.push(incident);
  }
  return [demo, ...alternatives];
}
