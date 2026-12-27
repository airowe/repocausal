import { promises as fs } from "node:fs";
import path from "node:path";
import { IncidentAnalysisSchema, type IncidentAnalysis } from "@/lib/contracts";
import { buildAutonomousReview } from "@/lib/analysis/autonomous-review";
import { buildPublicationPreview } from "@/lib/codehost/publication-preview";
import { analysisBelongsToTenant, getAnalysisCache } from "@/lib/persistence/file-store";
import { storageSettings } from "@/lib/runtime/settings";
import { resolveContainedPath } from "@/lib/security/path-containment";
import type { CommanderStage, StageContext, StageHandler } from "./incident-commander";

export function createOfflineCommanderHandlers(input: { analysisPath?: string } = {}): Partial<Record<CommanderStage, StageHandler>> {
  const cache = new Map<string, IncidentAnalysis>();
  const load = async (context: StageContext): Promise<IncidentAnalysis> => {
    const cachedKey = cacheKey(context);
    const cached = cache.get(cachedKey);
    if (cached) return cached;
    const analysis = await resolveAnalysis(context, input.analysisPath);
    cache.set(cachedKey, analysis);
    return analysis;
  };
  return {
    received: async () => ({ action: "advance", nextStage: "grouped" }),
    grouped: async () => ({ action: "advance", nextStage: "analyzing" }),
    analyzing: async (context) => {
      const analysis = await load(context);
      return { action: "advance", nextStage: "criticized", data: { title: analysis.title, rootCausePath: analysis.rootCause.filePath } };
    },
    criticized: async (context) => {
      const review = buildAutonomousReview(await load(context));
      if (review.decision === "reject") return { action: "fail", reason: review.findings.map((finding) => finding.title).join("; ") || "Local review rejected the repair" };
      return { action: "advance", nextStage: "patching", data: { reviewDecision: review.decision, riskScore: review.riskScore } };
    },
    patching: async (context) => {
      const preview = buildPublicationPreview(await load(context));
      if (!preview.ready) return { action: "fail", reason: preview.blockers.join("; ") };
      return { action: "advance", nextStage: "verifying", data: { publicationTitle: preview.title, checkConclusion: preview.check.conclusion } };
    },
    verifying: async (context) => {
      const analysis = await load(context);
      if (!analysis.verification?.passingAfter) return { action: "fail", reason: "No passing red-to-green verification is recorded" };
      return { action: "approval", reason: "Human approval is required before external publication" };
    },
    "awaiting-approval": async () => ({ action: "wait", reason: "Waiting for an operator to approve publication" }),
    publishing: async () => ({ action: "complete", data: { externallyPublished: false } })
  };
}

async function resolveAnalysis(context: StageContext, defaultPath?: string): Promise<IncidentAnalysis> {
  const jobPath = typeof context.data.analysisPath === "string" ? context.data.analysisPath.trim() : "";
  if (jobPath) return readAnalysisFile(await containedJobPath(jobPath));
  if (defaultPath) return readAnalysisFile(await analysisFileFor(defaultPath, context.incidentId));
  const analysisDir = process.env.CAUSEHOUND_HUSE_ANALYSIS_DIR?.trim();
  if (analysisDir) return readAnalysisFile(await containedJobPath(await analysisFileFor(analysisDir, context.incidentId)));
  const cached = await analysisFromCache(context.incidentId, context.tenant);
  if (cached) return cached;
  throw new Error("No analysis is available for this Huse job. Provide an analysis path, set CAUSEHOUND_HUSE_ANALYSIS_DIR, or cache an analysis whose id matches the incident.");
}

async function containedJobPath(value: string): Promise<string> {
  const root = storageSettings().root ?? process.cwd();
  const absolute = path.isAbsolute(value) ? value : path.resolve(root, value);
  let candidate = absolute;
  try { candidate = await fs.realpath(/* turbopackIgnore: true */ absolute); } catch { /* Missing files fail later with the original path. */ }
  return resolveContainedPath(root, candidate, "Analysis path");
}

async function analysisFromCache(incidentId: string, tenant: string): Promise<IncidentAnalysis | null> {
  const records = await (await getAnalysisCache()).list();
  const match = records.find((record) => analysisBelongsToTenant(record, tenant) && record.incident?.id === incidentId);
  return match?.incident ? IncidentAnalysisSchema.parse(match.incident) : null;
}

async function readAnalysisFile(target: string): Promise<IncidentAnalysis> {
  return IncidentAnalysisSchema.parse(JSON.parse(await fs.readFile(/* turbopackIgnore: true */ target, "utf8")));
}

async function analysisFileFor(analysisPath: string, incidentId: string): Promise<string> {
  const resolved = path.resolve(analysisPath);
  const stat = await fs.stat(/* turbopackIgnore: true */ resolved);
  if (!stat.isDirectory()) return resolved;
  const safeId = incidentId.replace(/[^a-zA-Z0-9._-]/g, "_");
  const candidate = path.join(resolved, `${safeId}.json`);
  if (!candidate.startsWith(`${resolved}${path.sep}`)) throw new Error("Analysis path is outside the analysis directory");
  return candidate;
}

function cacheKey(context: StageContext): string {
  const jobPath = typeof context.data.analysisPath === "string" ? context.data.analysisPath : "";
  return `${context.tenant}:${context.incidentId}:${jobPath}`;
}
