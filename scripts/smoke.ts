import { reserveRequest } from "../src/lib/analysis/budget";
import { extractOutputText } from "../src/lib/analysis/savant-client";
import { savantSettings } from "../src/lib/runtime/settings";
import { promises as fs } from "node:fs";
import { randomUUID } from "node:crypto";
import { sha256 } from "../src/lib/hash";

const settings = savantSettings();
const apiKey = settings.apiKey;
if (!apiKey) throw new Error("CAUSEHOUND_MODEL_API_KEY or SUBQ_API_KEY is not configured");
const { baseUrl, model, api } = settings;
const runId = `smoke-${new Date().toISOString().replace(/[:.]/g, "-")}-${randomUUID().slice(0, 8)}`;
const startedAt = Date.now();
await reserveRequest();
const response = await fetch(`${baseUrl}${api === "chat" ? "/chat/completions" : "/responses"}`, {
  method: "POST",
  headers: {
    Authorization: `Bearer ${apiKey}`,
    "Content-Type": "application/json"
  },
  body: JSON.stringify(api === "chat"
    ? {
      model,
      messages: [
        { role: "system", content: "Reply with exactly SMOKE_OK and nothing else." },
        { role: "user", content: "This is a connectivity smoke test." }
      ],
      max_tokens: 200
    }
    : {
      model,
      instructions: "Reply with exactly SMOKE_OK and nothing else.",
      input: "This is a connectivity smoke test.",
      ...(settings.reasoning || baseUrl.includes("api.subq.ai") ? { reasoning: { effort: settings.reasoning ?? "low" } } : {}),
      max_output_tokens: 200
    }),
  signal: AbortSignal.timeout(60_000)
});
const latencyMs = Date.now() - startedAt;
const raw = await response.text();
if (!response.ok) {
  console.error(`Model smoke request failed: HTTP ${response.status}`);
  process.exit(1);
}
const payload = JSON.parse(raw) as Record<string, unknown>;
const text = extractOutputText(payload);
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
  inputTokens: usage.input_tokens ?? usage.prompt_tokens ?? null,
  outputTokens: usage.output_tokens ?? usage.completion_tokens ?? null,
  latencyMs,
  validationOutcome: valid ? "valid" : "invalid",
  patchApplicable: null,
  regressionTestPassRate: null,
  responseHash: sha256(raw)
})}\n`);
console.log(JSON.stringify({ runId, model, valid, latencyMs, usage }, null, 2));
if (!valid) process.exit(1);
