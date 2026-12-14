import { promises as fs } from "node:fs";
import path from "node:path";
import { IncidentAnalysisSchema, PatchCritiqueSchema } from "../src/lib/contracts";
import { critiquePatch, CRITIC_PROMPT_VERSION } from "../src/lib/analysis/patch-critic";
import { sha256 } from "../src/lib/hash";
import { writeJsonFile } from "../src/lib/persistence/file-store";
import { SCHEMA_VERSION } from "../src/lib/contracts";

const caseId = process.argv[2] ?? "RC-02";
const cutoff = Date.parse("2026-12-14T08:00:00Z");
if (Date.now() >= cutoff) throw Error("The documented free Savant window has ended; refusing to incur charges without new authorization");
const analysis = IncidentAnalysisSchema.parse(JSON.parse(await fs.readFile(path.join("data", "demo", `${caseId}.json`), "utf8")));
const candidateHash = sha256(analysis.patch.diff);
const runId = `critic-${new Date().toISOString().replace(/[:.]/g, "-")}`;
const startedAt = Date.now();
try {
  const result = await critiquePatch(analysis);
  const record = PatchCritiqueSchema.parse({
    ...result.critique,
    id: runId,
    caseId,
    candidateHash,
    model: process.env.SUBQ_SAVANT_MODEL ?? "subq-savant-1.4",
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
    model: process.env.SUBQ_SAVANT_MODEL ?? "subq-savant-1.4",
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
