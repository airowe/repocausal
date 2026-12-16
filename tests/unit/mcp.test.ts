import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { handleMcpRequest } from "@/lib/mcp/server";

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
});
