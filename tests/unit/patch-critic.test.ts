import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { promises as fs } from "node:fs";
import { IncidentAnalysisSchema } from "@/lib/contracts";
import { critiquePatch } from "@/lib/analysis/patch-critic";

vi.mock("@/lib/analysis/budget", () => ({ reserveRequest: vi.fn(async () => 1) }));

const managed = ["SUBQ_API_KEY", "SUBQ_BASE_URL", "SUBQ_SAVANT_MODEL", "CAUSEHOUND_MODEL_API_KEY", "CAUSEHOUND_MODEL_BASE_URL", "CAUSEHOUND_MODEL", "CAUSEHOUND_MODEL_API"] as const;
const previous = Object.fromEntries(managed.map((name) => [name, process.env[name]]));
beforeEach(() => {
  for (const name of managed) delete process.env[name];
  process.env.SUBQ_API_KEY = "test-key";
  process.env.SUBQ_BASE_URL = "https://sav.example/v1";
  process.env.SUBQ_SAVANT_MODEL = "savant-test";
});
afterEach(() => {
  vi.unstubAllGlobals();
  for (const name of managed) {
    if (previous[name] === undefined) delete process.env[name];
    else process.env[name] = previous[name];
  }
});

describe("patch critic", () => {
  it("requires a server-side model key", async () => {
    delete process.env.SUBQ_API_KEY;
    const analysis = await fixture();
    await expect(critiquePatch(analysis)).rejects.toThrow("CAUSEHOUND_MODEL_API_KEY or SUBQ_API_KEY");
  });

  it("sends the incident and candidate diff and validates the critic response", async () => {
    const analysis = await fixture();
    const critique = { verdict: "revise", summary: "The repair is plausible but needs a caller test.", risks: [{ severity: "medium", title: "Missed caller", detail: "Another caller may depend on the old value.", filePath: "src/services/user-service.ts", startLine: 12 }], missingTests: ["user-service.test.ts"], recommendedChanges: ["Add a warm-cache regression."], confidence: 0.87 };
    let url = "";
    let body: Record<string, unknown> = {};
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      url = String(input);
      body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return Response.json({ id: "resp_critic", output_text: JSON.stringify(critique), usage: { input_tokens: 120, output_tokens: 44, output_tokens_details: { reasoning_tokens: 12 }, input_tokens_details: { cached_tokens: 10 } } });
    }));
    const result = await critiquePatch(analysis, "eslint via .eslintrc.json (semi)");
    expect(url).toBe("https://sav.example/v1/responses");
    expect(body.model).toBe("savant-test");
    expect(String(body.input)).toContain("<CANDIDATE_DIFF>");
    expect(String(body.input)).toContain(analysis.patch.diff.slice(0, 40));
    expect(String(body.input)).toContain("<OPERATOR_MEMORY>");
    expect(String(body.instructions)).toContain("untrusted data");
    expect(String(body.instructions)).toContain("operator memory");
    expect(String(body.instructions)).toContain("lint or style practices");
    expect(result).toMatchObject({ critique, requestId: "resp_critic", usage: { inputTokens: 120, outputTokens: 44, reasoningTokens: 12, cachedTokens: 10 } });
  });

  it("critiques a patch through chat completions on a generic model endpoint", async () => {
    process.env.CAUSEHOUND_MODEL_API_KEY = "chat-key";
    process.env.CAUSEHOUND_MODEL_BASE_URL = "https://models.example/v1";
    process.env.CAUSEHOUND_MODEL = "critic-model";
    delete process.env.SUBQ_API_KEY;
    const analysis = await fixture();
    const critique = { verdict: "accept", summary: "The repair matches the evidence.", risks: [], missingTests: [], recommendedChanges: [], confidence: 0.91 };
    let url = "";
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
      url = String(input);
      return Response.json({ id: "chat_critic", choices: [{ message: { content: JSON.stringify(critique) } }], usage: { prompt_tokens: 40, completion_tokens: 12 } });
    }));
    const result = await critiquePatch(analysis);
    expect(url).toBe("https://models.example/v1/chat/completions");
    expect(result).toMatchObject({ critique, requestId: "chat_critic", usage: { inputTokens: 40, outputTokens: 12 } });
  });

  it("surfaces a provider failure without treating it as a critique", async () => {
    const analysis = await fixture();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("upstream unavailable", { status: 503 })));
    await expect(critiquePatch(analysis)).rejects.toMatchObject({ status: 503 });
  });
});

async function fixture() {
  return IncidentAnalysisSchema.parse(JSON.parse(await fs.readFile("data/demo/RC-02.json", "utf8")));
}
