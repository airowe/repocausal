import { promises as fs } from "node:fs";
import path from "node:path";
import { IncidentAnalysisSchema, PatchCritiqueSchema } from "../src/lib/contracts";
import { critiquePatch, CRITIC_PROMPT_VERSION } from "../src/lib/analysis/patch-critic";
import { sha256 } from "../src/lib/hash";
import { writeJsonFile } from "../src/lib/persistence/file-store";
import { SCHEMA_VERSION } from "../src/lib/contracts";
import { authSettings, savantSettings } from "../src/lib/runtime/settings";
import { renderStoredMemory } from "../src/lib/memory/recall";

const caseId = process.argv[2] ?? "RC-02";
const cutoff = Date.parse(process.env.CAUSEHOUND_FREE_UNTIL ?? "2026-12-14T05:00:00Z");
const safetyBufferMs = 15 * 60 * 1000;
if (Date.now() >= cutoff - safetyBufferMs) throw Error("The free Savant window is too close to its cutoff; refusing to start a request that could incur charges");
const sourcePath = caseId === "ZOD-01"
  ? path.join("data", "scale", "full-context.json")
  : path.join("data", "demo", `${caseId}.json`);
const source = JSON.parse(await fs.readFile(sourcePath, "utf8"));
const analysis = IncidentAnalysisSchema.parse(caseId === "ZOD-01" ? source.analysis : source);
const candidateHash = sha256(analysis.patch.diff);
const runId = `critic-${new Date().toISOString().replace(/[:.]/g, "-")}`;
const startedAt = Date.now();
try {
  const memory = await renderStoredMemory({
    tenant: authSettings().tenant,
    repositoryHash: analysis.repositoryHash,
    repositoryName: analysis.repositoryName,
    bugReport: analysis.bugReport,
    excludeOutcome: { title: analysis.title, rootCausePath: analysis.rootCause.filePath }
  });
  const result = await critiquePatch(analysis, memory ?? undefined);
  const record = PatchCritiqueSchema.parse({
    ...result.critique,
    id: runId,
    caseId,
    candidateHash,
    model: savantSettings().model,
    promptVersion: CRITIC_PROMPT_VERSION,
    schemaVersion: SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    latencyMs: result.latencyMs,
    usage: result.usage,
    responseHash: sha256(result.responseHashInput),
    provenance: "live"
  });
  await writeJsonFile(path.join("data", "critics", `${caseId}.json`), record);
  await fs.appendFile("data/api-call-ledger.jsonl", `${JSON.stringify({
    runId,
    caseId,
    mode: "secondary-patch-critic",
    model: record.model,
    promptVersion: CRITIC_PROMPT_VERSION,
    schemaVersion: SCHEMA_VERSION,
    repositoryHash: analysis.repositoryHash,
    candidateHash,
    inputTokens: record.usage.inputTokens,
    outputTokens: record.usage.outputTokens,
    latencyMs: record.latencyMs,
    validationOutcome: "valid",
    patchApplicable: analysis.verification?.patchApplied ?? null,
    regressionTestPassRate: analysis.verification?.passingAfter ? 1 : 0,
    responseHash: record.responseHash
  })}\n`);
  console.log(`${record.verdict.toUpperCase()} · confidence ${(record.confidence * 100).toFixed(0)}% · ${record.risks.length} risks · ${record.latencyMs}ms`);
  console.log(record.summary);
} catch (error) {
  await fs.appendFile("data/api-call-ledger.jsonl", `${JSON.stringify({
    runId,
    caseId,
    mode: "secondary-patch-critic",
    model: savantSettings().model,
    promptVersion: CRITIC_PROMPT_VERSION,
    schemaVersion: SCHEMA_VERSION,
    repositoryHash: analysis.repositoryHash,
    candidateHash,
    inputTokens: null,
    outputTokens: null,
    latencyMs: Date.now() - startedAt,
    validationOutcome: "error",
    patchApplicable: analysis.verification?.patchApplied ?? null,
    regressionTestPassRate: analysis.verification?.passingAfter ? 1 : 0,
    responseHash: null,
    reason: error instanceof Error ? error.message.slice(0, 500) : "unknown"
  })}\n`);
  throw error;
}
