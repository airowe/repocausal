import { reserveRequest } from "../src/lib/analysis/budget";
import { promises as fs } from "node:fs";
import { randomUUID } from "node:crypto";
import { sha256 } from "../src/lib/hash";

const apiKey = process.env.SUBQ_API_KEY;
if (!apiKey) throw new Error("SUBQ_API_KEY is not configured");
const baseUrl = (process.env.SUBQ_BASE_URL ?? "https://api.subq.ai/v1").replace(/\/$/, "");
const model = process.env.SUBQ_SAVANT_MODEL ?? "subq-savant-1.4";
const runId = `smoke-${new Date().toISOString().replace(/[:.]/g, "-")}-${randomUUID().slice(0, 8)}`;
const startedAt = Date.now();
await reserveRequest();
const response = await fetch(`${baseUrl}/responses`, {
  method: "POST",
  headers: {
    Authorization: `Bearer ${apiKey}`,
    "Content-Type": "application/json"
  },
  body: JSON.stringify({
    model,
    instructions: "Reply with exactly SMOKE_OK and nothing else.",
    input: "This is a connectivity smoke test.",
    reasoning: { effort: "low" },
    max_output_tokens: 200
  }),
  signal: AbortSignal.timeout(60_000)
});
const latencyMs = Date.now() - startedAt;
const raw = await response.text();
if (!response.ok) {
  console.error(`SubQ smoke request failed: HTTP ${response.status}`);
  process.exit(1);
}
const payload = JSON.parse(raw) as Record<string, unknown>;
const output = Array.isArray(payload.output) ? payload.output : [];
const text = output.flatMap((item) => {
  if (!item || typeof item !== "object") return [];
  const record = item as Record<string, unknown>;
  if (record.type !== "message" || !Array.isArray(record.content)) return [];
  return record.content.flatMap((part) => {
    if (!part || typeof part !== "object") return [];
    const p = part as Record<string, unknown>;
    return p.type === "output_text" && typeof p.text === "string" ? [p.text] : [];
  });
}).join("");
const usage = payload.usage && typeof payload.usage === "object" ? payload.usage as Record<string, unknown> : {};
const valid = text.trim() === "SMOKE_OK";
await fs.appendFile("data/api-call-ledger.jsonl", `${JSON.stringify({
  runId,
  caseId: "SMOKE",
  mode: "smoke",
  model,
  promptVersion: "smoke.v1",
  schemaVersion: "none",
  repositoryHash: null,
  inputTokens: usage.input_tokens ?? null,
  outputTokens: usage.output_tokens ?? null,
  latencyMs,
  validationOutcome: valid ? "valid" : "invalid",
  patchApplicable: null,
  regressionTestPassRate: null,
  responseHash: sha256(raw)
})}\n`);
console.log(JSON.stringify({ runId, model, valid, latencyMs, usage }, null, 2));
if (!valid) process.exit(1);
