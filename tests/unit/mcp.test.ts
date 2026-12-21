import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { handleMcpRequest } from "@/lib/mcp/server";
import { EvidenceLedger } from "@/lib/audit/evidence-ledger";
import { CausalMemory } from "@/lib/memory/causal-memory";
import { IncidentAnalysisSchema } from "@/lib/contracts";

const tempDirs: string[] = [];
afterEach(async () => { await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))); });

describe("RepoCausal MCP server", () => {
  it("initializes and lists tools", async () => {
    const init = await handleMcpRequest({ jsonrpc: "2.0", id: 1, method: "initialize" });
    expect(init?.result).toMatchObject({ protocolVersion: "2024-11-05", serverInfo: { name: "repocausal" } });
    const list = await handleMcpRequest({ jsonrpc: "2.0", id: 2, method: "tools/list" });
    expect((list?.result as { tools: Array<{ name: string }> }).tools.map((tool) => tool.name)).toContain("scan_repository");
  });

  it("runs local tools and rejects paths outside the authorized root", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "repocausal-mcp-"));
    tempDirs.push(root);
    await fs.mkdir(path.join(root, "repo", "src"), { recursive: true });
    await fs.writeFile(path.join(root, "repo", "src", "a.ts"), "export const a = 1;\n");
    await fs.writeFile(path.join(root, "deps.json"), JSON.stringify({ repositories: [
      { id: "a", service: "a", tenant: "default", dependsOn: ["b"] },
      { id: "b", service: "b", tenant: "default", dependsOn: [] }
    ] }));
    const trace = await handleMcpRequest({ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "trace_cross_repo_dependency", arguments: { manifestPath: "deps.json", from: "a", to: "b" } } }, root);
    expect((trace?.result as { content: Array<{ text: string }> }).content[0].text).toContain('\"path\"');
    const scan = await handleMcpRequest({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "scan_repository", arguments: { repositoryPath: "repo" } } }, root);
    expect(scan?.result).toMatchObject({ isError: false });
    expect((scan?.result as { content: Array<{ text: string }> }).content[0].text).toContain("repositoryHash");
    const outside = await handleMcpRequest({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "scan_repository", arguments: { repositoryPath: "../../etc" } } }, root);
    expect(outside?.error?.message).toContain("outside REPOCAUSAL_ROOT");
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
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "repocausal-mcp-review-"));
    tempDirs.push(root);
    await fs.copyFile(path.join(process.cwd(), "data/demo/RC-02.json"), path.join(root, "incident.json"));
    const providers = await handleMcpRequest({ jsonrpc: "2.0", id: 12, method: "tools/call", params: { name: "list_providers", arguments: {} } }, root);
    const providerText = (providers?.result as { content: Array<{ text: string }> }).content[0].text;
    expect(providerText).toContain('"id": "local"');
    const review = await handleMcpRequest({ jsonrpc: "2.0", id: 13, method: "tools/call", params: { name: "review_incident", arguments: { analysisPath: "incident.json" } } }, root);
    expect((review?.result as { content: Array<{ text: string }> }).content[0].text).toContain('"decision": "accept"');
    const outside = await handleMcpRequest({ jsonrpc: "2.0", id: 14, method: "tools/call", params: { name: "review_incident", arguments: { analysisPath: "../outside.json" } } }, root);
    expect(outside?.error?.message).toContain("outside REPOCAUSAL_ROOT");
  }, 30_000);

  it("rejects missing or non-integer tool arguments", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "repocausal-mcp-args-"));
    tempDirs.push(root);
    await fs.writeFile(path.join(root, "file.ts"), "export const x = 1;\n");
    const missing = await handleMcpRequest({ jsonrpc: "2.0", id: 15, method: "tools/call", params: { name: "scan_repository", arguments: {} } }, root);
    expect(missing?.error?.message).toContain("Missing string argument: repositoryPath");
    const notDirectory = await handleMcpRequest({ jsonrpc: "2.0", id: 16, method: "tools/call", params: { name: "scan_repository", arguments: { repositoryPath: "file.ts" } } }, root);
    expect(notDirectory?.error?.message).toContain("not a directory");
    const badLine = await handleMcpRequest({ jsonrpc: "2.0", id: 17, method: "tools/call", params: { name: "ownership", arguments: { repositoryPath: ".", filePath: "file.ts", startLine: 1.5, endLine: 2 } } }, root);
    expect(badLine?.error?.message).toContain("Missing integer argument: startLine");
  });

  it("exports the audit ledger and searches tenant-scoped causal memory", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "repocausal-mcp-state-"));
    tempDirs.push(root);
    const previous = { cwd: process.cwd(), memory: process.env.REPOCAUSAL_MEMORY_FILE, tenant: process.env.REPOCAUSAL_TENANT_ID };
    process.chdir(root);
    process.env.REPOCAUSAL_MEMORY_FILE = path.join(root, "memory.json");
    process.env.REPOCAUSAL_TENANT_ID = "acme";
    try {
      await new EvidenceLedger().append({ kind: "review", actor: "admin", tenant: "acme", subject: "incident", payload: { decision: "accept" } });
      const audit = await handleMcpRequest({ jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "audit_export", arguments: {} } }, root);
      const auditText = (audit?.result as { content: Array<{ text: string }> }).content[0].text;
      expect(auditText).toContain('"entries": 1');
      expect(auditText).toContain("review");

      const analysis = IncidentAnalysisSchema.parse(JSON.parse(await fs.readFile(path.resolve(previous.cwd, "data/demo/RC-02.json"), "utf8")));
      await new CausalMemory().remember(analysis, "acme");
      const memory = await handleMcpRequest({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "search_causal_memory", arguments: { query: "stale cache profile", limit: 1 } } }, root);
      const memoryText = (memory?.result as { content: Array<{ text: string }> }).content[0].text;
      expect(memoryText).toContain('"tenant": "acme"');
      expect(memoryText).toContain("RC-02");
    } finally {
      process.chdir(previous.cwd);
      if (previous.memory === undefined) delete process.env.REPOCAUSAL_MEMORY_FILE; else process.env.REPOCAUSAL_MEMORY_FILE = previous.memory;
      if (previous.tenant === undefined) delete process.env.REPOCAUSAL_TENANT_ID; else process.env.REPOCAUSAL_TENANT_ID = previous.tenant;
    }
  });

  it("returns a tool error for an unknown tool", async () => {
    const response = await handleMcpRequest({ jsonrpc: "2.0", id: 8, method: "tools/call", params: { name: "missing", arguments: {} } });
    expect(response?.error).toMatchObject({ code: -32603, message: "Unknown tool: missing" });
  });
});
