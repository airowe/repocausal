import { promises as fs } from "node:fs";
import path from "node:path";
import { IncidentAnalysisSchema, type IncidentAnalysis } from "@/lib/contracts";
import { buildAutonomousReview } from "@/lib/analysis/autonomous-review";
import { buildPublicationPreview } from "@/lib/codehost/publication-preview";
import type { CommanderStage, StageHandler } from "./incident-commander";

export function createOfflineCommanderHandlers(input: { analysisPath: string }): Partial<Record<CommanderStage, StageHandler>> {
  let cached: IncidentAnalysis | null = null;
  const load = async (): Promise<IncidentAnalysis> => {
    if (!cached) cached = IncidentAnalysisSchema.parse(JSON.parse(await fs.readFile(path.resolve(input.analysisPath), "utf8")));
    return cached;
  };
  return {
    received: async () => ({ action: "advance", nextStage: "grouped" }),
    grouped: async () => ({ action: "advance", nextStage: "analyzing" }),
    analyzing: async () => {
      const analysis = await load();
      return { action: "advance", nextStage: "criticized", data: { title: analysis.title, rootCausePath: analysis.rootCause.filePath } };
    },
    criticized: async () => {
      const review = buildAutonomousReview(await load());
      if (review.decision === "reject") return { action: "fail", reason: review.findings.map((finding) => finding.title).join("; ") || "Local review rejected the repair" };
      return { action: "advance", nextStage: "patching", data: { reviewDecision: review.decision, riskScore: review.riskScore } };
    },
    patching: async () => {
      const preview = buildPublicationPreview(await load());
      if (!preview.ready) return { action: "fail", reason: preview.blockers.join("; ") };
      return { action: "advance", nextStage: "verifying", data: { publicationTitle: preview.title, checkConclusion: preview.check.conclusion } };
    },
    verifying: async () => {
      const analysis = await load();
      if (!analysis.verification?.passingAfter) return { action: "fail", reason: "No passing red-to-green verification is recorded" };
      return { action: "approval", reason: "Human approval is required before external publication" };
    },
    "awaiting-approval": async () => ({ action: "wait", reason: "Waiting for an operator to approve publication" }),
    publishing: async () => ({ action: "complete", data: { externallyPublished: false } })
  };
}
