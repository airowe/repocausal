import { spawn } from "node:child_process";
import { describe, expect, it } from "vitest";

interface RpcResponse {
  id?: string | number | null;
  result?: unknown;
  error?: { code: number; message: string };
}

function startMcp() {
  const child = spawn(process.execPath, ["--import", "tsx", "scripts/mcp.ts"], {
    cwd: process.cwd(),
    env: { ...process.env, CAUSEHOUND_ROOT: process.cwd() },
    stdio: ["pipe", "pipe", "pipe"]
  });
  let buffer = "";
  const pending = new Map<number, (response: RpcResponse) => void>();

  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => {
    buffer += chunk;
    let newline = buffer.indexOf("\n");
    while (newline >= 0) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (line) {
        const response = JSON.parse(line) as RpcResponse;
        if (typeof response.id === "number") {
          pending.get(response.id)?.(response);
          pending.delete(response.id);
        }
      }
      newline = buffer.indexOf("\n");
    }
  });

  function request(id: number, method: string, params?: Record<string, unknown>): Promise<RpcResponse> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`MCP timeout: ${method}`));
      }, 20_000);
      pending.set(id, (response) => {
        clearTimeout(timer);
        resolve(response);
      });
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    });
  }

  function notify(method: string): void {
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method })}\n`);
  }

  async function close(): Promise<void> {
    child.stdin.end();
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        child.kill();
        resolve();
      }, 5_000);
      timer.unref();
      child.once("exit", () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }

  return { request, notify, close };
}

describe("Causehound MCP stdio server", () => {
  it("completes the MCP handshake, lists tools and scans a repository over stdio", async () => {
    const server = startMcp();
    try {
      const init = await server.request(1, "initialize", {});
      expect(init.result).toMatchObject({
        protocolVersion: "2024-11-05",
        serverInfo: { name: "causehound" }
      });

      server.notify("notifications/initialized");

      const list = await server.request(2, "tools/list", {});
      const tools = (list.result as { tools: Array<{ name: string }> }).tools.map((tool) => tool.name);
      expect(tools).toContain("scan_repository");
      expect(tools).toContain("verify_patch");
      expect(tools).toContain("investigate");
      expect(tools).toContain("publication_preview");
      expect(tools).toHaveLength(13);

      const scan = await server.request(3, "tools/call", {
        name: "scan_repository",
        arguments: { repositoryPath: "benchmarks/RC-02-cache-invalidation/repo" }
      });
      const text = (scan.result as { content: Array<{ text: string }> }).content[0].text;
      expect(text).toContain("repositoryHash");

      const invalid = await server.request(4, "tools/call", { name: "scan_repository", arguments: {} });
      expect(invalid.error).toBeUndefined();
      expect(invalid.result).toMatchObject({ isError: true });
      expect((invalid.result as { content: Array<{ text: string }> }).content[0].text).toContain("Missing string argument: repositoryPath");
    } finally {
      await server.close();
    }
  }, 30_000);
});
