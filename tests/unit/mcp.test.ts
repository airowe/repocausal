import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { handleMcpRequest } from "@/lib/mcp/server";
import { verifyChildEnvironment } from "@/lib/analysis/verify-patch";
import { EvidenceLedger } from "@/lib/audit/evidence-ledger";
import { CausalMemory } from "@/lib/memory/causal-memory";
import { OperatorMemory } from "@/lib/memory/operator-memory";
import { IncidentAnalysisSchema } from "@/lib/contracts";
import { FileAnalysisCache } from "@/lib/persistence/file-store";

const tempDirs: string[] = [];
afterEach(async () => { await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))); });

function contentText(response: Awaited<ReturnType<typeof handleMcpRequest>>): string {
  return (response?.result as { content: Array<{ text: string }> }).content[0].text;
}

describe("Causehound MCP server", () => {
  it("initializes and lists tools", async () => {
    const init = await handleMcpRequest({ jsonrpc: "2.0", id: 1, method: "initialize" });
    expect(init?.result).toMatchObject({ protocolVersion: "2024-11-05", serverInfo: { name: "causehound" } });
    const list = await handleMcpRequest({ jsonrpc: "2.0", id: 2, method: "tools/list" });
    expect((list?.result as { tools: Array<{ name: string }> }).tools.map((tool) => tool.name)).toEqual(expect.arrayContaining(["scan_repository", "get_operator_memory", "investigate", "publication_preview"]));
    const trace = (list?.result as { tools: Array<{ name: string; inputSchema: { properties: Record<string, unknown> } }> }).tools.find((tool) => tool.name === "trace_cross_repo_dependency");
    expect(trace?.inputSchema.properties).not.toHaveProperty("tenant");
  });

  it("runs local tools and reports path containment failures as tool errors", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-mcp-"));
    tempDirs.push(root);
    await fs.mkdir(path.join(root, "repo", "src"), { recursive: true });
    await fs.writeFile(path.join(root, "repo", "src", "a.ts"), "export const a = 1;\n");
    await fs.writeFile(path.join(root, "deps.json"), JSON.stringify({ repositories: [
      { id: "a", service: "a", tenant: "default", dependsOn: ["b"] },
      { id: "b", service: "b", tenant: "default", dependsOn: [] }
    ] }));
    const trace = await handleMcpRequest({ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "trace_cross_repo_dependency", arguments: { manifestPath: "deps.json", from: "a", to: "b" } } }, root);
    expect(contentText(trace)).toContain('"path"');
    const scan = await handleMcpRequest({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "scan_repository", arguments: { repositoryPath: "repo" } } }, root);
    expect(scan?.result).toMatchObject({ isError: false });
    expect(contentText(scan)).toContain("repositoryHash");
    const outside = await handleMcpRequest({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "scan_repository", arguments: { repositoryPath: "../../etc" } } }, root);
    expect(outside?.error).toBeUndefined();
    expect(outside?.result).toMatchObject({ isError: true });
    expect(contentText(outside)).toContain("outside CAUSEHOUND_ROOT");
  });

  it("returns JSON-RPC errors for unknown methods", async () => {
    const response = await handleMcpRequest({ jsonrpc: "2.0", id: "x", method: "unknown" });
    expect(response?.error).toMatchObject({ code: -32601 });
  });

  it("handles ping, notifications and invalid JSON-RPC requests", async () => {
    expect(await handleMcpRequest({ jsonrpc: "2.0", id: 10, method: "ping" })).toEqual({ jsonrpc: "2.0", id: 10, result: {} });
    expect(await handleMcpRequest({ jsonrpc: "2.0", method: "notifications/initialized" })).toBeNull();
    expect(await handleMcpRequest({ jsonrpc: "1.0", id: 11, method: "ping" } as never)).toMatchObject({ error: { code: -32600 } });
  });

  it("lists providers and reviews an incident inside the authorized root", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-mcp-review-"));
    tempDirs.push(root);
    await fs.copyFile(path.join(process.cwd(), "data/demo/RC-02.json"), path.join(root, "incident.json"));
    const providers = await handleMcpRequest({ jsonrpc: "2.0", id: 12, method: "tools/call", params: { name: "list_providers", arguments: {} } }, root);
    expect(contentText(providers)).toContain('"id": "local"');
    const review = await handleMcpRequest({ jsonrpc: "2.0", id: 13, method: "tools/call", params: { name: "review_incident", arguments: { analysisPath: "incident.json" } } }, root);
    expect(contentText(review)).toContain('"decision": "accept"');
    const outside = await handleMcpRequest({ jsonrpc: "2.0", id: 14, method: "tools/call", params: { name: "review_incident", arguments: { analysisPath: "../outside.json" } } }, root);
    expect(outside?.error).toBeUndefined();
    expect(outside?.result).toMatchObject({ isError: true });
    expect(contentText(outside)).toContain("outside CAUSEHOUND_ROOT");
  }, 30_000);

  it("verifies a patch inside the authorized root", async () => {
    const root = process.cwd();
    const result = await handleMcpRequest({
      jsonrpc: "2.0",
      id: 18,
      method: "tools/call",
      params: {
        name: "verify_patch",
        arguments: {
          repositoryPath: "benchmarks/RC-02-cache-invalidation/repo",
          patchPath: "benchmarks/RC-02-cache-invalidation/fix.patch",
          runTests: true
        }
      }
    }, root);
    const payload = JSON.parse(contentText(result));
    expect(payload).toMatchObject({
      status: "passed",
      patchApplied: true,
      testsRun: true,
      failingBefore: true,
      passingAfter: true
    });

    const outside = await handleMcpRequest({
      jsonrpc: "2.0",
      id: 19,
      method: "tools/call",
      params: {
        name: "verify_patch",
        arguments: {
          repositoryPath: "benchmarks/RC-02-cache-invalidation/repo",
          patchPath: "../outside.patch"
        }
      }
    }, root);
    expect(outside?.error).toBeUndefined();
    expect(outside?.result).toMatchObject({ isError: true });
    expect(contentText(outside)).toContain("Patch path is outside CAUSEHOUND_ROOT");
  }, 30_000);

  it("verifies a reviewed patch when the MCP process cwd is an external workspace", async () => {
    const repoRoot = process.cwd();
    const external = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-mcp-external-"));
    tempDirs.push(external);
    process.chdir(external);
    try {
      const result = await handleMcpRequest({
        jsonrpc: "2.0",
        id: 20,
        method: "tools/call",
        params: {
          name: "verify_patch",
          arguments: {
            repositoryPath: "benchmarks/RC-02-cache-invalidation/repo",
            patchPath: "benchmarks/RC-02-cache-invalidation/fix.patch",
            runTests: true
          }
        }
      }, repoRoot);
      const payload = JSON.parse(contentText(result));
      expect(payload).toMatchObject({ status: "passed", patchApplied: true, testsRun: true, failingBefore: true, passingAfter: true });
    } finally {
      process.chdir(repoRoot);
    }
  }, 30_000);

  it("supports applicability-only patch verification when runTests is disabled", async () => {
    const root = process.cwd();
    const result = await handleMcpRequest({
      jsonrpc: "2.0",
      id: 21,
      method: "tools/call",
      params: {
        name: "verify_patch",
        arguments: {
          repositoryPath: "benchmarks/RC-02-cache-invalidation/repo",
          patchPath: "benchmarks/RC-02-cache-invalidation/fix.patch",
          runTests: false
        }
      }
    }, root);
    expect(JSON.parse(contentText(result))).toMatchObject({ status: "not-run", patchApplied: true, testsRun: false });
  }, 30_000);

  it("rejects missing or non-integer tool arguments as tool errors", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-mcp-args-"));
    tempDirs.push(root);
    await fs.writeFile(path.join(root, "file.ts"), "export const x = 1;\n");
    const missing = await handleMcpRequest({ jsonrpc: "2.0", id: 15, method: "tools/call", params: { name: "scan_repository", arguments: {} } }, root);
    expect(missing?.result).toMatchObject({ isError: true });
    expect(contentText(missing)).toContain("Missing string argument: repositoryPath");
    const notDirectory = await handleMcpRequest({ jsonrpc: "2.0", id: 16, method: "tools/call", params: { name: "scan_repository", arguments: { repositoryPath: "file.ts" } } }, root);
    expect(notDirectory?.result).toMatchObject({ isError: true });
    expect(contentText(notDirectory)).toContain("not a directory");
    const badLine = await handleMcpRequest({ jsonrpc: "2.0", id: 17, method: "tools/call", params: { name: "ownership", arguments: { repositoryPath: ".", filePath: "file.ts", startLine: 1.5, endLine: 2 } } }, root);
    expect(badLine?.result).toMatchObject({ isError: true });
    expect(contentText(badLine)).toContain("Missing integer argument: startLine");
  });

  it("scopes audit export and causal memory to the configured tenant", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-mcp-state-"));
    tempDirs.push(root);
    const previous = { cwd: process.cwd(), memory: process.env.CAUSEHOUND_MEMORY_FILE, operator: process.env.CAUSEHOUND_OPERATOR_MEMORY_FILE, ledger: process.env.CAUSEHOUND_EVIDENCE_LEDGER, inbox: process.env.CAUSEHOUND_INBOX_DIR, tenant: process.env.CAUSEHOUND_TENANT_ID };
    process.chdir(root);
    process.env.CAUSEHOUND_MEMORY_FILE = path.join(root, "memory.json");
    process.env.CAUSEHOUND_OPERATOR_MEMORY_FILE = path.join(root, "operator-memory.json");
    process.env.CAUSEHOUND_EVIDENCE_LEDGER = path.join(root, "ledger.jsonl");
    process.env.CAUSEHOUND_INBOX_DIR = path.join(root, "inbox");
    process.env.CAUSEHOUND_TENANT_ID = "acme";
    try {
      await new EvidenceLedger().append({ kind: "review", actor: "acme-admin", tenant: "acme", subject: "acme-incident", payload: { decision: "accept" } });
      await new EvidenceLedger().append({ kind: "review", actor: "beta-admin", tenant: "beta", subject: "beta-incident", payload: { decision: "reject" } });
      const audit = await handleMcpRequest({ jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "audit_export", arguments: {} } }, root);
      expect(audit?.result).toMatchObject({ isError: false });
      expect(contentText(audit)).toContain('"entries": 1');
      expect(contentText(audit)).toContain("acme-incident");
      expect(contentText(audit)).not.toContain("beta-incident");

      const analysis = IncidentAnalysisSchema.parse(JSON.parse(await fs.readFile(path.join(previous.cwd, "data/demo/RC-02.json"), "utf8")));
      await new CausalMemory().remember(analysis, "acme");
      await new CausalMemory().remember(analysis, "beta");
      const memory = await handleMcpRequest({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "search_causal_memory", arguments: { query: "stale cache profile", limit: 1 } } }, root);
      expect(memory?.result).toMatchObject({ isError: false });
      expect(contentText(memory)).toContain('"tenant": "acme"');
      expect(contentText(memory)).not.toContain('"tenant": "beta"');

      await new OperatorMemory().rememberPractice({
        repositoryName: "acme-repo", repositoryHash: "a".repeat(64), packageManager: "pnpm", testRunner: "vitest",
        lint: [{ tool: "eslint", path: ".eslintrc.json", rules: ["semi"] }],
        format: { indent: "2 spaces", quotes: "single", semicolons: true, trailingComma: true, sources: [".prettierrc"] },
        conventions: ["eslint via .eslintrc.json (semi)"], digest: "b".repeat(64)
      }, "acme");
      await new OperatorMemory().rememberPractice({
        repositoryName: "beta-repo", repositoryHash: "c".repeat(64), packageManager: "npm", testRunner: "jest",
        lint: [], format: { indent: "4 spaces", quotes: "double", semicolons: false, trailingComma: false, sources: [] },
        conventions: ["double quotes"], digest: "d".repeat(64)
      }, "beta");
      const operator = await handleMcpRequest({ jsonrpc: "2.0", id: 8, method: "tools/call", params: { name: "get_operator_memory", arguments: {} } }, root);
      expect(operator?.result).toMatchObject({ isError: false });
      expect(contentText(operator)).toContain("acme-repo");
      expect(contentText(operator)).not.toContain("beta-repo");
    } finally {
      process.chdir(previous.cwd);
      for (const [key, value] of Object.entries({
        CAUSEHOUND_MEMORY_FILE: previous.memory,
        CAUSEHOUND_OPERATOR_MEMORY_FILE: previous.operator,
        CAUSEHOUND_EVIDENCE_LEDGER: previous.ledger,
        CAUSEHOUND_INBOX_DIR: previous.inbox,
        CAUSEHOUND_TENANT_ID: previous.tenant
      })) {
        if (value === undefined) delete process.env[key]; else process.env[key] = value;
      }
    }
  });

  it("binds cross-repository dependency tracing to the configured tenant", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-mcp-deps-"));
    tempDirs.push(root);
    await fs.writeFile(path.join(root, "deps.json"), JSON.stringify({ repositories: [
      { id: "acme-svc", service: "acme", tenant: "acme", dependsOn: ["acme-lib"] },
      { id: "acme-lib", service: "acme", tenant: "acme", dependsOn: [] },
      { id: "beta-svc", service: "beta", tenant: "beta", dependsOn: [] }
    ] }));
    const previous = process.env.CAUSEHOUND_TENANT_ID;
    process.env.CAUSEHOUND_TENANT_ID = "acme";
    try {
      const allowed = await handleMcpRequest({ jsonrpc: "2.0", id: 8, method: "tools/call", params: { name: "trace_cross_repo_dependency", arguments: { manifestPath: "deps.json", from: "acme-svc", to: "acme-lib" } } }, root);
      expect(allowed?.result).toMatchObject({ isError: false });
      expect(contentText(allowed)).toContain("acme-svc");
      expect(contentText(allowed)).not.toContain("beta-svc");

      const override = await handleMcpRequest({ jsonrpc: "2.0", id: 9, method: "tools/call", params: { name: "trace_cross_repo_dependency", arguments: { manifestPath: "deps.json", from: "acme-svc", tenant: "beta" } } }, root);
      expect(override?.error).toBeUndefined();
      expect(override?.result).toMatchObject({ isError: true });
      expect(contentText(override)).toContain("CAUSEHOUND_TENANT_ID");
      expect(contentText(override)).not.toContain("beta-svc");
    } finally {
      if (previous === undefined) delete process.env.CAUSEHOUND_TENANT_ID; else process.env.CAUSEHOUND_TENANT_ID = previous;
    }
  });

  it("runs the investigate repair loop and publication preview without publishing", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-mcp-investigate-"));
    tempDirs.push(root);
    await fs.mkdir(path.join(root, "repo", "src"), { recursive: true });
    await fs.writeFile(path.join(root, "repo", "src", "a.ts"), "export const a = 1;\n");
    const previousCache = process.env.CAUSEHOUND_ANALYSIS_CACHE_DIR;
    process.env.CAUSEHOUND_ANALYSIS_CACHE_DIR = path.join(root, "cache");
    try {
      const unauthorized = await handleMcpRequest({ jsonrpc: "2.0", id: 35, method: "tools/call", params: { name: "investigate", arguments: { repositoryPath: "repo", bugReport: "add returns the wrong total" } } }, root);
      expect(unauthorized?.result).toMatchObject({ isError: true });
      expect(contentText(unauthorized)).toContain("explicit authorization");

      const missingCommand = await handleMcpRequest({ jsonrpc: "2.0", id: 36, method: "tools/call", params: { name: "investigate", arguments: { repositoryPath: "repo", bugReport: "add returns the wrong total", offline: true, runTests: true } } }, root);
      expect(missingCommand?.result).toMatchObject({ isError: true });
      expect(contentText(missingCommand)).toContain("--run-tests requires --test-command");

      const cacheMiss = await handleMcpRequest({ jsonrpc: "2.0", id: 38, method: "tools/call", params: { name: "investigate", arguments: { repositoryPath: "repo", bugReport: "add returns the wrong total", offline: true } } }, root);
      expect(cacheMiss?.result).toMatchObject({ isError: true });
      expect(contentText(cacheMiss)).toContain("No cached analysis matches");

      const outside = await handleMcpRequest({ jsonrpc: "2.0", id: 39, method: "tools/call", params: { name: "investigate", arguments: { repositoryPath: "../../etc", bugReport: "add returns the wrong total", offline: true } } }, root);
      expect(outside?.result).toMatchObject({ isError: true });
      expect(contentText(outside)).toContain("outside CAUSEHOUND_ROOT");

      await fs.copyFile(path.join(process.cwd(), "data/demo/RC-02.json"), path.join(root, "incident.json"));
      const preview = await handleMcpRequest({ jsonrpc: "2.0", id: 37, method: "tools/call", params: { name: "publication_preview", arguments: { analysisPath: "incident.json" } } }, root);
      expect(preview?.result).toMatchObject({ isError: false });
      expect(JSON.parse(contentText(preview))).toMatchObject({ title: expect.stringContaining("Causehound repair:") });
    } finally {
      if (previousCache === undefined) delete process.env.CAUSEHOUND_ANALYSIS_CACHE_DIR; else process.env.CAUSEHOUND_ANALYSIS_CACHE_DIR = previousCache;
    }
  });

  it("returns a tool error for an unknown tool", async () => {
    const response = await handleMcpRequest({ jsonrpc: "2.0", id: 10, method: "tools/call", params: { name: "missing", arguments: {} } });
    expect(response?.error).toBeUndefined();
    expect(response?.result).toMatchObject({ isError: true });
    expect(contentText(response)).toContain("Unknown tool: missing");
  });

  it("keeps the verifier child environment restricted while enabling Electron Node mode", () => {
    const env = verifyChildEnvironment("/tmp/causehound-scratch");
    expect(env).toMatchObject({
      NODE_ENV: "test",
      HOME: "/tmp/causehound-scratch",
      TMPDIR: "/tmp/causehound-scratch",
      ELECTRON_RUN_AS_NODE: "1"
    });
    expect(env).not.toHaveProperty("SUBQ_API_KEY");
    expect(env).not.toHaveProperty("CAUSEHOUND_MODEL_API_KEY");
    expect(env).not.toHaveProperty("CAUSEHOUND_SESSION_SECRET");
  });
  it("lists and reads only the configured tenant's cached analyses", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-mcp-cache-"));
    tempDirs.push(root);
    const previous = { cache: process.env.CAUSEHOUND_ANALYSIS_CACHE_DIR, tenant: process.env.CAUSEHOUND_TENANT_ID, postgres: process.env.CAUSEHOUND_POSTGRES_URL };
    process.env.CAUSEHOUND_ANALYSIS_CACHE_DIR = path.join(root, "cache");
    process.env.CAUSEHOUND_TENANT_ID = "acme";
    delete process.env.CAUSEHOUND_POSTGRES_URL;
    try {
      const base = IncidentAnalysisSchema.parse(JSON.parse(await fs.readFile("data/demo/RC-02.json", "utf8")));
      const cache = new FileAnalysisCache(process.env.CAUSEHOUND_ANALYSIS_CACHE_DIR);
      const usage = { inputTokens: 1, outputTokens: 1, reasoningTokens: 0, cachedTokens: 0 };
      const record = (cacheKey: string, title: string, tenant?: string, incident: unknown = null) => ({
        cacheKey,
        createdAt: new Date().toISOString(),
        ...(tenant ? { tenant } : {}),
        model: "subq-savant-1.4",
        promptVersion: "p",
        schemaVersion: "s",
        responseHash: "r",
        latencyMs: 1,
        usage,
        modelAnalysis: null as never,
        incident: incident as never
      });
      await cache.set(record("a".repeat(64), "Acme cached analysis", "acme", { ...base, caseId: "CACHE-ACME", title: "Acme cached analysis" }));
      await cache.set(record("b".repeat(64), "Beta cached analysis", "beta", { ...base, caseId: "CACHE-BETA", title: "Beta cached analysis" }));
      await cache.set(record("c".repeat(64), "Legacy cached analysis", undefined, { ...base, caseId: "CACHE-LEGACY", title: "Legacy cached analysis" }));
      await cache.set(record("d".repeat(64), "Directory report only", "acme", null));

      const acmeList = await handleMcpRequest({ jsonrpc: "2.0", id: 30, method: "tools/call", params: { name: "list_analyses", arguments: { limit: 10 } } }, root);
      expect(acmeList?.result).toMatchObject({ isError: false });
      expect(JSON.parse(contentText(acmeList))).toMatchObject({
        tenant: "acme",
        total: 1,
        analyses: [{ cacheKey: "a".repeat(64), title: "Acme cached analysis", caseId: "CACHE-ACME" }]
      });
      expect(contentText(acmeList)).not.toContain("Beta cached analysis");
      expect(contentText(acmeList)).not.toContain("Legacy cached analysis");

      const acme = await handleMcpRequest({ jsonrpc: "2.0", id: 31, method: "tools/call", params: { name: "get_analysis", arguments: { cacheKey: "a".repeat(64) } } }, root);
      expect(JSON.parse(contentText(acme))).toMatchObject({ tenant: "acme", incident: { title: "Acme cached analysis", caseId: "CACHE-ACME" } });

      const beta = await handleMcpRequest({ jsonrpc: "2.0", id: 32, method: "tools/call", params: { name: "get_analysis", arguments: { cacheKey: "b".repeat(64) } } }, root);
      expect(beta?.result).toMatchObject({ isError: true });
      expect(contentText(beta)).toContain("not found for the configured tenant");

      process.env.CAUSEHOUND_TENANT_ID = "default";
      const legacyList = await handleMcpRequest({ jsonrpc: "2.0", id: 33, method: "tools/call", params: { name: "list_analyses", arguments: {} } }, root);
      expect(JSON.parse(contentText(legacyList))).toMatchObject({ tenant: "default", total: 1, analyses: [{ cacheKey: "c".repeat(64), title: "Legacy cached analysis" }] });
      const legacy = await handleMcpRequest({ jsonrpc: "2.0", id: 34, method: "tools/call", params: { name: "get_analysis", arguments: { cacheKey: "c".repeat(64) } } }, root);
      expect(JSON.parse(contentText(legacy))).toMatchObject({ incident: { title: "Legacy cached analysis" } });
    } finally {
      for (const [key, value] of Object.entries({
        CAUSEHOUND_ANALYSIS_CACHE_DIR: previous.cache,
        CAUSEHOUND_TENANT_ID: previous.tenant,
        CAUSEHOUND_POSTGRES_URL: previous.postgres
      })) {
        if (value === undefined) delete process.env[key]; else process.env[key] = value;
      }
    }
  });

});
