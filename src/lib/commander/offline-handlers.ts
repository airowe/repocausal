import { promises as fs } from "node:fs";
import path from "node:path";
import { IncidentAnalysisSchema, type IncidentAnalysis } from "@/lib/contracts";
import { buildAutonomousReview } from "@/lib/analysis/autonomous-review";
import { buildPublicationPreview } from "@/lib/codehost/publication-preview";
import type { CommanderStage, StageHandler } from "./incident-commander";

export function createOfflineCommanderHandlers(input: { analysisPath: string }): Partial<Record<CommanderStage, StageHandler>> {
  const cache = new Map<string, IncidentAnalysis>();
  const load = async (incidentId: string): Promise<IncidentAnalysis> => {
    const target = await analysisFileFor(input.analysisPath, incidentId);
    const cached = cache.get(target);
    if (cached) return cached;
    const analysis = IncidentAnalysisSchema.parse(JSON.parse(await fs.readFile(target, "utf8")));
    cache.set(target, analysis);
    return analysis;
  };
  return {
    received: async () => ({ action: "advance", nextStage: "grouped" }),
    grouped: async () => ({ action: "advance", nextStage: "analyzing" }),
    analyzing: async (context) => {
      const analysis = await load(context.incidentId);
      return { action: "advance", nextStage: "criticized", data: { title: analysis.title, rootCausePath: analysis.rootCause.filePath } };
    },
    criticized: async (context) => {
      const review = buildAutonomousReview(await load(context.incidentId));
      if (review.decision === "reject") return { action: "fail", reason: review.findings.map((finding) => finding.title).join("; ") || "Local review rejected the repair" };
      return { action: "advance", nextStage: "patching", data: { reviewDecision: review.decision, riskScore: review.riskScore } };
    },
    patching: async (context) => {
      const preview = buildPublicationPreview(await load(context.incidentId));
      if (!preview.ready) return { action: "fail", reason: preview.blockers.join("; ") };
      return { action: "advance", nextStage: "verifying", data: { publicationTitle: preview.title, checkConclusion: preview.check.conclusion } };
    },
    verifying: async (context) => {
      const analysis = await load(context.incidentId);
      if (!analysis.verification?.passingAfter) return { action: "fail", reason: "No passing red-to-green verification is recorded" };
      return { action: "approval", reason: "Human approval is required before external publication" };
    },
    "awaiting-approval": async () => ({ action: "wait", reason: "Waiting for an operator to approve publication" }),
    publishing: async () => ({ action: "complete", data: { externallyPublished: false } })
  };
}

async function analysisFileFor(analysisPath: string, incidentId: string): Promise<string> {
  const resolved = path.resolve(analysisPath);
  const stat = await fs.stat(resolved);
  if (!stat.isDirectory()) return resolved;
  const safeId = incidentId.replace(/[^a-zA-Z0-9._-]/g, "_");
  const candidate = path.join(resolved, `${safeId}.json`);
  if (!candidate.startsWith(`${resolved}${path.sep}`)) throw new Error("Analysis path is outside the analysis directory");
  return candidate;
}
