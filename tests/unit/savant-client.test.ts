import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { analyzeWithSavant, extractOutputText, extractUsage } from "@/lib/analysis/savant-client";
import type { ModelAnalysis } from "@/lib/contracts";

const previousKey = process.env.SUBQ_API_KEY;
beforeEach(() => { process.env.SUBQ_API_KEY = "test-key"; });
afterEach(() => { if (previousKey === undefined) delete process.env.SUBQ_API_KEY; else process.env.SUBQ_API_KEY = previousKey; vi.restoreAllMocks(); });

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
});
