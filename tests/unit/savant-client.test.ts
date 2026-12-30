import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { analyzeWithSavant, extractOutputText, extractUsage } from "@/lib/analysis/savant-client";
import type { ModelAnalysis } from "@/lib/contracts";

const managed = ["SUBQ_API_KEY", "SUBQ_BASE_URL", "SUBQ_SAVANT_MODEL", "CAUSEHOUND_MODEL_API_KEY", "CAUSEHOUND_MODEL_BASE_URL", "CAUSEHOUND_MODEL", "CAUSEHOUND_MODEL_API", "CAUSEHOUND_MODEL_REASONING"] as const;
const previous = Object.fromEntries(managed.map((name) => [name, process.env[name]]));
beforeEach(() => {
  process.env.SUBQ_API_KEY = "test-key";
  delete process.env.CAUSEHOUND_MODEL_API_KEY;
  delete process.env.CAUSEHOUND_MODEL_BASE_URL;
  delete process.env.CAUSEHOUND_MODEL;
  delete process.env.CAUSEHOUND_MODEL_API;
  delete process.env.CAUSEHOUND_MODEL_REASONING;
  delete process.env.SUBQ_BASE_URL;
});
afterEach(() => {
  for (const name of managed) {
    if (previous[name] === undefined) delete process.env[name];
    else process.env[name] = previous[name];
  }
  vi.restoreAllMocks();
});

const modelAnalysis: ModelAnalysis = {
  summary: "Configuration bypasses the cache.",
  rootCause: { title: "Direct defaults import", explanation: "The cache reads defaults.", confidence: 0.9, filePath: "src/cache.ts", startLine: 1, endLine: 2 },
  causalChain: {
    nodes: [
      { id: "s", label: "Wrong key", kind: "symptom", summary: "Wrong region.", filePath: "src/cache.ts", startLine: 1, confidence: 0.8 },
      { id: "r", label: "Defaults", kind: "root-cause", summary: "Bypassed config.", filePath: "src/cache.ts", startLine: 2, confidence: 0.9 }
    ],
    edges: [{ id: "e", source: "r", target: "s", relation: "causes", rationale: "Direct dependency." }]
  },
  evidence: [{ id: "ev", filePath: "src/cache.ts", startLine: 1, endLine: 2, kind: "source", claim: "Uses defaults.", relevance: 1 }],
  hypotheses: [{ id: "h", statement: "Defaults leak.", confidence: 0.8, status: "supported", supportingEvidenceIds: ["ev"], falsificationCheck: "Override env.", result: "Still default." }],
  patch: { summary: "Use config.", diff: "", touchedFiles: [], risk: "low", rationale: "Local." },
  regressionTests: [],
  unknowns: []
};

describe("Savant client", () => {
  it("extracts message text and usage without reading the reasoning item", () => {
    const payload = {
      output: [
        { type: "reasoning", summary: [] },
        { type: "message", content: [{ type: "output_text", text: "hello" }, { type: "output_text", text: " world" }] }
      ],
      usage: { input_tokens: 10, output_tokens: 5, output_tokens_details: { reasoning_tokens: 3 }, input_tokens_details: { cached_tokens: 2 } }
    };
    expect(extractOutputText(payload)).toBe("hello world");
    expect(extractUsage(payload)).toEqual({ inputTokens: 10, outputTokens: 5, reasoningTokens: 3, cachedTokens: 2 });
  });

  it("sends one structured request and validates the response", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({
      id: "resp_1",
      output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(modelAnalysis) }] }],
      usage: { input_tokens: 100, output_tokens: 50 }
    }), { status: 200 })) as unknown as typeof fetch;
    const result = await analyzeWithSavant({ context: "<repo/>", bugReport: "cache region is wrong", mode: "full-context", fetchImpl, maxRetries: 0 });
    expect(result.analysis.rootCause.filePath).toBe("src/cache.ts");
    expect(result.usage.inputTokens).toBe(100);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const body = JSON.parse((fetchImpl as unknown as { mock: { calls: Array<[string, RequestInit]> } }).mock.calls[0][1].body as string);
    expect(body.text.format.type).toBe("json_schema");
    expect(body.model).toBe("subq-savant-1.4");
    expect(body.reasoning).toEqual({ effort: "max" });
  });

  it("uses low reasoning for a large packed context unless the caller overrides it", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({
      id: "resp_large",
      output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(modelAnalysis) }] }],
      usage: { input_tokens: 100, output_tokens: 50 }
    }), { status: 200 })) as unknown as typeof fetch;
    await analyzeWithSavant({
      context: "token ".repeat(200_000),
      bugReport: "cache region is wrong",
      mode: "full-context",
      fetchImpl,
      maxRetries: 0
    });
    const body = JSON.parse((fetchImpl as unknown as { mock: { calls: Array<[string, RequestInit]> } }).mock.calls[0][1].body as string);
    expect(body.reasoning).toEqual({ effort: "low" });
  });

  it("retries a transient provider failure and preserves request provenance", async () => {
    let calls = 0;
    const fetchImpl = vi.fn(async () => {
      calls += 1;
      if (calls === 1) return new Response("busy", { status: 429 });
      return Response.json({ id: "resp_retry", output_text: JSON.stringify(modelAnalysis), usage: { input_tokens: 7 } });
    }) as unknown as typeof fetch;
    const result = await analyzeWithSavant({ context: "<repo/>", bugReport: "bug", mode: "full-context", fetchImpl, maxRetries: 1 });
    expect(result).toMatchObject({ requestId: "resp_retry", usage: { inputTokens: 7, outputTokens: null } });
    expect(result.responseHashInput).toContain("resp_retry");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("does not retry a non-retryable HTTP failure", async () => {
    const fetchImpl = vi.fn(async () => new Response("bad request", { status: 400 })) as unknown as typeof fetch;
    await expect(analyzeWithSavant({ context: "<repo/>", bugReport: "bug", mode: "full-context", fetchImpl, maxRetries: 2 })).rejects.toMatchObject({ status: 400, retryable: false });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("retries a provider timeout and then returns the timeout error", async () => {
    const timeout = Object.assign(new Error("timed out"), { name: "TimeoutError" });
    const fetchImpl = vi.fn(async () => { throw timeout; }) as unknown as typeof fetch;
    await expect(analyzeWithSavant({ context: "<repo/>", bugReport: "bug", mode: "full-context", fetchImpl, maxRetries: 1, timeoutMs: 5 })).rejects.toThrow("timed out after 5ms");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("rejects malformed JSON and schema-invalid model output", async () => {
    const malformed = vi.fn(async () => Response.json({ output_text: "not-json" })) as unknown as typeof fetch;
    await expect(analyzeWithSavant({ context: "<repo/>", bugReport: "bug", mode: "full-context", fetchImpl: malformed })).rejects.toThrow("not valid JSON");
    const invalid = vi.fn(async () => Response.json({ output_text: JSON.stringify({ summary: "missing fields" }) })) as unknown as typeof fetch;
    await expect(analyzeWithSavant({ context: "<repo/>", bugReport: "bug", mode: "full-context", fetchImpl: invalid })).rejects.toThrow("schema validation");
  });

  it("reports missing output and optional usage fields explicitly", () => {
    expect(() => extractOutputText({ output: [{ type: "reasoning" }] })).toThrow("did not contain an output message");
    expect(extractUsage({})).toEqual({ inputTokens: null, outputTokens: null, reasoningTokens: null, cachedTokens: null });
  });

  it("posts OpenAI-compatible chat completions when a generic model endpoint is configured", async () => {
    process.env.CAUSEHOUND_MODEL_API_KEY = "chat-key";
    process.env.CAUSEHOUND_MODEL_BASE_URL = "https://models.example/v1";
    process.env.CAUSEHOUND_MODEL = "any-model";
    delete process.env.SUBQ_API_KEY;
    const fetchImpl = vi.fn(async () => Response.json({
      id: "chat_1",
      choices: [{ message: { content: "```json\n" + JSON.stringify(modelAnalysis) + "\n```" } }],
      usage: { prompt_tokens: 11, completion_tokens: 7 }
    })) as unknown as typeof fetch;
    const result = await analyzeWithSavant({ context: "<repo/>", bugReport: "bug", mode: "full-context", fetchImpl });
    expect(result).toMatchObject({ requestId: "chat_1", usage: { inputTokens: 11, outputTokens: 7 } });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const call = (fetchImpl as unknown as { mock: { calls: Array<[string, RequestInit]> } }).mock.calls[0];
    expect(call[0]).toBe("https://models.example/v1/chat/completions");
    const body = JSON.parse(call[1].body as string) as Record<string, unknown>;
    expect(body.model).toBe("any-model");
    expect(body.response_format).toMatchObject({ type: "json_schema" });
    expect(Array.isArray(body.messages)).toBe(true);
    expect(body.reasoning).toBeUndefined();
  });

  it("falls back from json_schema to json_object when a generic provider rejects the schema format", async () => {
    process.env.CAUSEHOUND_MODEL_API_KEY = "chat-key";
    process.env.CAUSEHOUND_MODEL_BASE_URL = "https://models.example/v1";
    process.env.CAUSEHOUND_MODEL = "any-model";
    delete process.env.SUBQ_API_KEY;
    let calls = 0;
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      calls += 1;
      const body = JSON.parse(String(init?.body)) as { response_format?: { type?: string } };
      if (calls === 1) {
        expect(body.response_format?.type).toBe("json_schema");
        return new Response("unsupported response_format", { status: 400 });
      }
      expect(body.response_format?.type).toBe("json_object");
      return Response.json({ id: "chat_fallback", choices: [{ message: { content: JSON.stringify(modelAnalysis) } }] });
    }) as unknown as typeof fetch;
    const result = await analyzeWithSavant({ context: "<repo/>", bugReport: "bug", mode: "full-context", fetchImpl, maxRetries: 0 });
    expect(result.analysis.rootCause.filePath).toBe("src/cache.ts");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});
