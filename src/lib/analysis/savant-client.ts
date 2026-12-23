import { reserveRequest } from "./budget";
import { ModelAnalysisSchema, type ModelAnalysis, type Usage } from "@/lib/contracts";
import { buildAnalysisPrompt } from "./prompt";
import { savantSettings } from "@/lib/runtime/settings";
import { MODEL_ANALYSIS_JSON_SCHEMA } from "./model-json-schema";

export interface SavantRequest {
  context: string;
  bugReport: string;
  mode: "full-context" | "retrieval" | "counterfactual";
  model?: string;
  reasoningEffort?: "low" | "high" | "max";
  timeoutMs?: number;
  maxRetries?: number;
  fetchImpl?: typeof fetch;
}

export interface SavantResult {
  analysis: ModelAnalysis;
  usage: Usage;
  latencyMs: number;
  responseHashInput: string;
  requestId: string | null;
}

export interface SavantStructuredRequest<T> {
  instructions: string;
  input: string;
  schemaName: string;
  jsonSchema: Record<string, unknown>;
  parse: (value: unknown) => T;
  model?: string;
  reasoningEffort?: "low" | "high" | "max";
  maxOutputTokens?: number;
  timeoutMs?: number;
  maxRetries?: number;
  fetchImpl?: typeof fetch;
}

export interface SavantStructuredResult<T> {
  output: T;
  usage: Usage;
  latencyMs: number;
  responseHashInput: string;
  requestId: string | null;
}

export class SavantError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
    readonly retryable: boolean
  ) {
    super(message);
    this.name = "SavantError";
  }
}

export async function requestSavantStructured<T>(request: SavantStructuredRequest<T>): Promise<SavantStructuredResult<T>> {
  const settings = savantSettings();
  const apiKey = settings.apiKey;
  if (!apiKey) throw new SavantError("SUBQ_API_KEY is not configured on the server", null, false);
  const baseUrl = settings.baseUrl;
  const model = request.model ?? settings.model;
  const maxRetries = request.maxRetries ?? 0;
  const timeoutMs = request.timeoutMs ?? 240_000;
  const fetchImpl = request.fetchImpl ?? fetch;
  let lastError: SavantError | null = null;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    if (!request.fetchImpl) await reserveRequest();
    const startedAt = Date.now();
    try {
      const response = await fetchImpl(`${baseUrl}/responses`, {
        method: "POST",
        redirect: "error",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model,
          instructions: request.instructions,
          input: request.input,
          reasoning: { effort: request.reasoningEffort ?? "max" },
          max_output_tokens: request.maxOutputTokens ?? 32_000,
          text: {
            format: {
              type: "json_schema",
              name: request.schemaName,
              strict: true,
              schema: request.jsonSchema
            }
          }
        }),
        signal: AbortSignal.timeout(timeoutMs)
      });
      const bodyText = await response.text();
      const latencyMs = Date.now() - startedAt;
      if (!response.ok) {
        const retryable = response.status === 429 || response.status >= 500;
        lastError = new SavantError(`SubQ API returned ${response.status}`, response.status, retryable);
        if (retryable && attempt < maxRetries) {
          await sleep(750 * 2 ** attempt);
          continue;
        }
        throw lastError;
      }
      const payload = JSON.parse(bodyText) as Record<string, unknown>;
      const outputText = extractOutputText(payload);
      let parsed: unknown;
      try {
        parsed = JSON.parse(outputText);
      } catch {
        throw new SavantError("Savant returned text that was not valid JSON", response.status, false);
      }
      const output = request.parse(parsed);
      return {
        output,
        usage: extractUsage(payload),
        latencyMs,
        responseHashInput: bodyText,
        requestId: typeof payload.id === "string" ? payload.id : null
      };
    } catch (error) {
      if (error instanceof SavantError) {
        if (error.retryable && attempt < maxRetries) {
          await sleep(750 * 2 ** attempt);
          continue;
        }
        throw error;
      }
      if (error instanceof Error && error.name === "TimeoutError") {
        lastError = new SavantError(`Savant request timed out after ${timeoutMs}ms`, null, true);
        if (attempt < maxRetries) {
          await sleep(750 * 2 ** attempt);
          continue;
        }
        throw lastError;
      }
      if (error instanceof Error && error.name === "ZodError") {
        throw new SavantError(`Savant output failed schema validation: ${error.message.slice(0, 700)}`, 200, false);
      }
      throw new SavantError(error instanceof Error ? error.message : "Unknown Savant error", null, false);
    }
  }
  throw lastError ?? new SavantError("Savant request failed", null, false);
}

export async function analyzeWithSavant(request: SavantRequest): Promise<SavantResult> {
  const settings = savantSettings();
  if (!settings.apiKey) throw new SavantError("SUBQ_API_KEY is not configured on the server", null, false);
  const prompt = buildAnalysisPrompt({
    context: request.context,
    bugReport: request.bugReport,
    mode: request.mode
  });
  const result = await requestSavantStructured({
    instructions: prompt.instructions,
    input: prompt.input,
    schemaName: "causehound_analysis",
    jsonSchema: MODEL_ANALYSIS_JSON_SCHEMA,
    parse: (value) => ModelAnalysisSchema.parse(value),
    model: request.model,
    reasoningEffort: request.reasoningEffort,
    timeoutMs: request.timeoutMs,
    maxRetries: request.maxRetries,
    fetchImpl: request.fetchImpl
  });
  return {
    analysis: result.output,
    usage: result.usage,
    latencyMs: result.latencyMs,
    responseHashInput: result.responseHashInput,
    requestId: result.requestId
  };
}

export function extractOutputText(payload: Record<string, unknown>): string {
  if (typeof payload.output_text === "string" && payload.output_text.trim()) return payload.output_text;
  const output = Array.isArray(payload.output) ? payload.output : [];
  const chunks: string[] = [];
  for (const item of output) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    if (record.type !== "message") continue;
    const content = Array.isArray(record.content) ? record.content : [];
    for (const part of content) {
      if (!part || typeof part !== "object") continue;
      const partRecord = part as Record<string, unknown>;
      if (partRecord.type === "output_text" && typeof partRecord.text === "string") {
        chunks.push(partRecord.text);
      }
    }
  }
  if (chunks.length === 0) throw new SavantError("Savant response did not contain an output message", 200, false);
  return chunks.join("");
}

export function extractUsage(payload: Record<string, unknown>): Usage {
  const usage = payload.usage && typeof payload.usage === "object" ? payload.usage as Record<string, unknown> : {};
  const inputDetails = usage.input_tokens_details && typeof usage.input_tokens_details === "object"
    ? usage.input_tokens_details as Record<string, unknown> : {};
  const outputDetails = usage.output_tokens_details && typeof usage.output_tokens_details === "object"
    ? usage.output_tokens_details as Record<string, unknown> : {};
  return {
    inputTokens: asNumber(usage.input_tokens),
    outputTokens: asNumber(usage.output_tokens),
    reasoningTokens: asNumber(outputDetails.reasoning_tokens),
    cachedTokens: asNumber(inputDetails.cached_tokens)
  };
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
