import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";

vi.mock("@/lib/auth/server", () => ({
  getSession: async () => ({ sub: "responder", role: "responder", tenant: "beta", exp: 9_999_999_999 })
}));

import { POST as analyze } from "@/app/api/analyze/route";
import { POST as analyzeStream } from "@/app/api/analyze/stream/route";
import { OperatorMemory } from "@/lib/memory/operator-memory";
import { CausalMemory } from "@/lib/memory/causal-memory";

let root = "";
const previous = {
  root: process.env.CAUSEHOUND_ROOT,
  tenant: process.env.CAUSEHOUND_TENANT_ID,
  memory: process.env.CAUSEHOUND_MEMORY_FILE,
  operator: process.env.CAUSEHOUND_OPERATOR_MEMORY_FILE,
  cache: process.env.CAUSEHOUND_ANALYSIS_CACHE_DIR,
  air: process.env.CAUSEHOUND_AIR_GAPPED
};

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-analyze-tenant-"));
  await fs.mkdir(path.join(root, "repo", "src"), { recursive: true });
  await fs.writeFile(path.join(root, "repo", "package.json"), JSON.stringify({ name: "tenant-repo" }));
  await fs.writeFile(path.join(root, "repo", "src", "a.ts"), "export const value = 1;\n");
  await fs.writeFile(path.join(root, "repo", "README.md"), "# Beta heading\n");
  process.env.CAUSEHOUND_ROOT = root;
  process.env.CAUSEHOUND_TENANT_ID = "acme";
  process.env.CAUSEHOUND_MEMORY_FILE = path.join(root, "causal-memory.json");
  process.env.CAUSEHOUND_OPERATOR_MEMORY_FILE = path.join(root, "operator-memory.json");
  process.env.CAUSEHOUND_ANALYSIS_CACHE_DIR = path.join(root, "cache");
  delete process.env.CAUSEHOUND_AIR_GAPPED;
});
afterEach(async () => {
  for (const [key, value] of Object.entries({
    CAUSEHOUND_ROOT: previous.root,
    CAUSEHOUND_TENANT_ID: previous.tenant,
    CAUSEHOUND_MEMORY_FILE: previous.memory,
    CAUSEHOUND_OPERATOR_MEMORY_FILE: previous.operator,
    CAUSEHOUND_ANALYSIS_CACHE_DIR: previous.cache,
    CAUSEHOUND_AIR_GAPPED: previous.air
  })) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
  await fs.rm(root, { recursive: true, force: true });
});

function request(url: string, body: unknown): Request {
  return new Request(url, {
    method: "POST",
    headers: { origin: "http://localhost:3000", host: "localhost:3000", "content-type": "application/json" },
    body: JSON.stringify(body)
  });
}

describe("analysis routes honor the session tenant", () => {
  it("writes practice memory under the session tenant rather than the process tenant", async () => {
    const operator = new OperatorMemory(process.env.CAUSEHOUND_OPERATOR_MEMORY_FILE);
    const causal = new CausalMemory(process.env.CAUSEHOUND_MEMORY_FILE);
    await operator.rememberPractice({
      repositoryName: "acme-repo",
      repositoryHash: "a".repeat(64),
      packageManager: null,
      testRunner: null,
      lint: [{ tool: "eslint", path: ".eslintrc.json", rules: ["ACMESECRET"] }],
      format: { indent: null, quotes: null, semicolons: null, trailingComma: null, sources: [] },
      conventions: ["eslint via .eslintrc.json (ACMESECRET)"],
      digest: "d".repeat(64)
    }, "acme");
    const body = { repositoryPath: "repo", bugReport: "value is wrong", mode: "full-context", offline: true };
    const response = await analyze(request("http://localhost:3000/api/analyze", body));
    expect(response.status).toBe(400);
    expect((await operator.list("beta")).practices.some((item) => item.repositoryName === "repo")).toBe(true);
    expect((await operator.list("acme")).practices.some((item) => item.repositoryName === "repo")).toBe(false);
    expect((await operator.list("acme")).practices[0]?.lint[0]?.rules).toContain("ACMESECRET");
    expect(JSON.stringify(await operator.list("beta"))).not.toContain("ACMESECRET");
    expect(await causal.list("acme")).toHaveLength(0);

    const streamed = await analyzeStream(request("http://localhost:3000/api/analyze/stream", body));
    expect(streamed.status).toBe(200);
    expect(await streamed.text()).toContain("No cached analysis matches");
    expect((await operator.list("beta")).practices.filter((item) => item.repositoryName === "repo")).toHaveLength(1);
  });
});
