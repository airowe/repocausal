import { reserveRequest } from "./budget";
import { ModelAnalysisSchema, type ModelAnalysis, type Usage } from "@/lib/contracts";
import { buildAnalysisPrompt } from "./prompt";
import { estimateTokens } from "@/lib/ingestion/token-estimate";
import { DEFAULT_SAVANT_BASE_URL, savantSettings, type ModelApi } from "@/lib/runtime/settings";
import { MODEL_ANALYSIS_JSON_SCHEMA } from "./model-json-schema";

const LARGE_CONTEXT_TOKENS = 200_000;

export interface SavantRequest {
  context: string;
  bugReport: string;
  mode: "full-context" | "retrieval" | "counterfactual";
  memory?: string;
  repositoryName?: string;
  truncated?: boolean;
  excludedBudgetFiles?: number;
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

type StructuredFormat = "json_schema" | "json_object" | "prompt";

export async function requestSavantStructured<T>(request: SavantStructuredRequest<T>): Promise<SavantStructuredResult<T>> {
  const settings = savantSettings();
  const apiKey = settings.apiKey;
  if (!apiKey) throw new SavantError("Model API key is not configured on the server. Set CAUSEHOUND_MODEL_API_KEY or SUBQ_API_KEY.", null, false);
  const model = request.model ?? settings.model;
  const maxRetries = request.maxRetries ?? 0;
  const timeoutMs = request.timeoutMs ?? 240_000;
  const fetchImpl = request.fetchImpl ?? fetch;
  const formats = structuredFormats(settings);
  let lastError: SavantError | null = null;

  for (const format of formats) {
    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      if (!request.fetchImpl) await reserveRequest();
      const startedAt = Date.now();
      try {
        const response = await fetchImpl(`${settings.baseUrl}${settings.api === "chat" ? "/chat/completions" : "/responses"}`, {
          method: "POST",
          redirect: "error",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify(buildRequestBody({
            api: settings.api,
            model,
            request,
            format,
            reasoning: reasoningFor(settings, request.reasoningEffort)
          })),
          signal: AbortSignal.timeout(timeoutMs)
        });
        const bodyText = await response.text();
        const latencyMs = Date.now() - startedAt;
        if (!response.ok) {
          const retryable = response.status === 429 || response.status >= 500;
          lastError = new SavantError(`Model API returned ${response.status}`, response.status, retryable);
          if (retryable && attempt < maxRetries) {
            await sleep(750 * 2 ** attempt);
            continue;
          }
          if (!retryable && response.status === 400 && format !== formats.at(-1)) break;
          throw lastError;
        }
        const payload = JSON.parse(bodyText) as Record<string, unknown>;
        const outputText = parseJsonText(extractOutputText(payload));
        let parsed: unknown;
        try {
          parsed = JSON.parse(outputText);
        } catch {
          throw new SavantError("Model returned text that was not valid JSON", response.status, false);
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
          lastError = new SavantError(`Model request timed out after ${timeoutMs}ms`, null, true);
          if (attempt < maxRetries) {
            await sleep(750 * 2 ** attempt);
            continue;
          }
          throw lastError;
        }
        if (error instanceof Error && error.name === "ZodError") {
          throw new SavantError(`Model output failed schema validation: ${error.message.slice(0, 700)}`, 200, false);
        }
        throw new SavantError(error instanceof Error ? error.message : "Unknown model error", null, false);
      }
    }
  }
  throw lastError ?? new SavantError("Model request failed", null, false);
}

export async function analyzeWithSavant(request: SavantRequest): Promise<SavantResult> {
  const settings = savantSettings();
  if (!settings.apiKey) throw new SavantError("Model API key is not configured on the server. Set CAUSEHOUND_MODEL_API_KEY or SUBQ_API_KEY.", null, false);
  const prompt = buildAnalysisPrompt({
    context: request.context,
    bugReport: request.bugReport,
    mode: request.mode,
    memory: request.memory,
    repositoryName: request.repositoryName,
    truncated: request.truncated,
    excludedBudgetFiles: request.excludedBudgetFiles
  });
  const largeContext = estimateTokens(request.context) >= LARGE_CONTEXT_TOKENS;
  const result = await requestSavantStructured({
    instructions: prompt.instructions,
    input: prompt.input,
    schemaName: "causehound_analysis",
    jsonSchema: MODEL_ANALYSIS_JSON_SCHEMA,
    parse: (value) => ModelAnalysisSchema.parse(value),
    model: request.model,
    reasoningEffort: request.reasoningEffort ?? (largeContext ? "low" : undefined),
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
      if ((partRecord.type === "output_text" || partRecord.type === "text") && typeof partRecord.text === "string") {
        chunks.push(partRecord.text);
      }
    }
  }
  if (chunks.length > 0) return chunks.join("");
  const choice = Array.isArray(payload.choices) ? payload.choices[0] : null;
  if (choice && typeof choice === "object") {
    const message = (choice as Record<string, unknown>).message;
    if (message && typeof message === "object") {
      const content = (message as Record<string, unknown>).content;
      if (typeof content === "string" && content.trim()) return content;
      if (Array.isArray(content)) {
        const chatChunks = content.flatMap((part) => {
          if (!part || typeof part !== "object") return [];
          const record = part as Record<string, unknown>;
          return typeof record.text === "string" ? [record.text] : [];
        });
        if (chatChunks.length > 0) return chatChunks.join("");
      }
    }
  }
  throw new SavantError("Model response did not contain an output message", 200, false);
}

export function extractUsage(payload: Record<string, unknown>): Usage {
  const usage = payload.usage && typeof payload.usage === "object" ? payload.usage as Record<string, unknown> : {};
  const inputDetails = usage.input_tokens_details && typeof usage.input_tokens_details === "object"
    ? usage.input_tokens_details as Record<string, unknown> : {};
  const outputDetails = usage.output_tokens_details && typeof usage.output_tokens_details === "object"
    ? usage.output_tokens_details as Record<string, unknown> : {};
  return {
    inputTokens: asNumber(usage.input_tokens) ?? asNumber(usage.prompt_tokens),
    outputTokens: asNumber(usage.output_tokens) ?? asNumber(usage.completion_tokens),
    reasoningTokens: asNumber(outputDetails.reasoning_tokens) ?? asNumber(usage.reasoning_tokens),
    cachedTokens: asNumber(inputDetails.cached_tokens)
  };
}

function structuredFormats(settings: ReturnType<typeof savantSettings>): StructuredFormat[] {
  if (settings.api === "responses" && isDefaultSavantTransport(settings)) return ["json_schema"];
  return ["json_schema", "json_object", "prompt"];
}

function isDefaultSavantTransport(settings: ReturnType<typeof savantSettings>): boolean {
  try { return new URL(settings.baseUrl).hostname === new URL(DEFAULT_SAVANT_BASE_URL).hostname; }
  catch { return settings.baseUrl.includes("api.subq.ai"); }
}

function reasoningFor(settings: ReturnType<typeof savantSettings>, requested?: "low" | "high" | "max"): string | null {
  if (settings.reasoning) return settings.reasoning;
  if (settings.api === "chat") return null;
  if (!isDefaultSavantTransport(settings) && requested === undefined) return null;
  return requested ?? "max";
}

function buildRequestBody(input: {
  api: ModelApi;
  model: string;
  request: SavantStructuredRequest<unknown>;
  format: StructuredFormat;
  reasoning: string | null;
}): Record<string, unknown> {
  const instructions = input.format === "prompt"
    ? `${input.request.instructions}\n\nReturn only JSON for ${input.request.schemaName} matching this schema:\n${JSON.stringify(input.request.jsonSchema)}`
    : input.request.instructions;
  if (input.api === "chat") {
    return {
      model: input.model,
      messages: [
        { role: "system", content: instructions },
        { role: "user", content: input.request.input }
      ],
      max_tokens: input.request.maxOutputTokens ?? 32_000,
      ...(input.reasoning ? { reasoning_effort: input.reasoning } : {}),
      ...(input.format === "json_schema" ? {
        response_format: {
          type: "json_schema",
          json_schema: { name: input.request.schemaName, strict: true, schema: input.request.jsonSchema }
        }
      } : input.format === "json_object" ? { response_format: { type: "json_object" } } : {})
    };
  }
  return {
    model: input.model,
    instructions,
    input: input.request.input,
    ...(input.reasoning ? { reasoning: { effort: input.reasoning } } : {}),
    max_output_tokens: input.request.maxOutputTokens ?? 32_000,
    ...(input.format === "json_schema" ? {
      text: {
        format: {
          type: "json_schema",
          name: input.request.schemaName,
          strict: true,
          schema: input.request.jsonSchema
        }
      }
    } : input.format === "json_object" ? { text: { format: { type: "json_object" } } } : {})
  };
}

function parseJsonText(text: string): string {
  const trimmed = text.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenced?.[1]?.trim() ?? trimmed;
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
