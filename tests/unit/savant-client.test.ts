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
});
