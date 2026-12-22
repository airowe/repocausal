import { promises as fs } from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { IncidentAnalysisSchema } from "@/lib/contracts";
import { scanRepository } from "@/lib/ingestion/scan-repository";
import { packRepositoryContext } from "@/lib/ingestion/pack-context";
import { buildAutonomousReview } from "@/lib/analysis/autonomous-review";
import { collectOwnership } from "@/lib/ownership/ownership";
import { collectAuditEntries, auditToMarkdown } from "@/lib/audit/export";
import { createDefaultGateway } from "@/lib/execution/adapters";
import { CausalMemory } from "@/lib/memory/causal-memory";
import { blastRadius, buildCrossRepoGraph, findDependencyPath } from "@/lib/graph/cross-repo-graph";

interface RpcRequest { jsonrpc: "2.0"; id?: string | number | null; method: string; params?: Record<string, unknown> }
interface RpcResponse { jsonrpc: "2.0"; id: string | number | null; result?: unknown; error?: { code: number; message: string } }

const TOOLS = [
  { name: "list_providers", description: "List execution providers and availability.", inputSchema: { type: "object", properties: {}, additionalProperties: false } },
  { name: "scan_repository", description: "Scan an authorized repository and return its context receipt.", inputSchema: { type: "object", properties: { repositoryPath: { type: "string" } }, required: ["repositoryPath"], additionalProperties: false } },
  { name: "review_incident", description: "Run the deterministic local review on an incident JSON file.", inputSchema: { type: "object", properties: { analysisPath: { type: "string" } }, required: ["analysisPath"], additionalProperties: false } },
  { name: "ownership", description: "Blame a file range, resolve CODEOWNERS and draft rollback candidates.", inputSchema: { type: "object", properties: { repositoryPath: { type: "string" }, filePath: { type: "string" }, startLine: { type: "number" }, endLine: { type: "number" } }, required: ["repositoryPath", "filePath", "startLine", "endLine"], additionalProperties: false } },
  { name: "audit_export", description: "Export the local audit trail as Markdown.", inputSchema: { type: "object", properties: {}, additionalProperties: false } },
  { name: "search_causal_memory", description: "Find similar past incidents in the tenant-scoped causal memory.", inputSchema: { type: "object", properties: { query: { type: "string" }, limit: { type: "number" } }, required: ["query"], additionalProperties: false } },
  { name: "trace_cross_repo_dependency", description: "Trace a service dependency path and reverse blast radius across repositories.", inputSchema: { type: "object", properties: { manifestPath: { type: "string" }, from: { type: "string" }, to: { type: "string" }, tenant: { type: "string" } }, required: ["manifestPath", "from"], additionalProperties: false } }
] as const;

export async function handleMcpRequest(request: RpcRequest, root = process.env.CAUSEHOUND_ROOT ?? process.cwd()): Promise<RpcResponse | null> {
  const id = request.id ?? null;
  if (request.jsonrpc !== "2.0" || typeof request.method !== "string") return rpcError(id, -32600, "Invalid JSON-RPC request");
  try {
    if (request.method === "initialize") {
      return { jsonrpc: "2.0", id, result: { protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "causehound", version: "0.1.0" } } };
    }
    if (request.method === "notifications/initialized") return null;
    if (request.method === "ping") return { jsonrpc: "2.0", id, result: {} };
    if (request.method === "tools/list") return { jsonrpc: "2.0", id, result: { tools: TOOLS } };
    if (request.method === "tools/call") {
      const name = String(request.params?.name ?? "");
      const args = (request.params?.arguments ?? {}) as Record<string, unknown>;
      const result = await callTool(name, args, root);
      return { jsonrpc: "2.0", id, result: { content: [{ type: "text", text: JSON.stringify(result, null, 2).slice(0, 200_000) }], isError: false } };
    }
    return rpcError(id, -32601, `Unknown method: ${request.method}`);
  } catch (error) {
    return rpcError(id, -32603, error instanceof Error ? error.message : "Tool failed");
  }
}

async function callTool(name: string, args: Record<string, unknown>, root: string): Promise<unknown> {
  if (name === "list_providers") return (await createDefaultGateway().providers()).map((provider) => ({ id: provider.id, label: provider.label, isolation: provider.isolation, available: provider.available, capabilities: provider.capabilities, reason: provider.unavailableReason }));
  if (name === "scan_repository") {
    const repository = await authorizedRepository(requiredString(args, "repositoryPath"), root);
    const scan = await scanRepository(repository);
    const packed = packRepositoryContext(scan, { mode: "full-context" });
    return { repositoryHash: packed.receipt.repositoryHash, manifestSha256: packed.receipt.manifestSha256, files: packed.receipt.filesIncluded.length, estimatedTokens: packed.receipt.estimatedTokens, redactions: packed.receipt.redactions, excluded: packed.receipt.filesExcluded.length };
  }
  if (name === "review_incident") {
    const analysisPath = await authorizedPath(requiredString(args, "analysisPath"), root);
    const analysis = IncidentAnalysisSchema.parse(JSON.parse(await fs.readFile(analysisPath, "utf8")));
    return buildAutonomousReview(analysis);
  }
  if (name === "ownership") {
    const repository = await authorizedRepository(requiredString(args, "repositoryPath"), root);
    return collectOwnership({ repositoryPath: repository, filePath: requiredString(args, "filePath"), startLine: requiredNumber(args, "startLine"), endLine: requiredNumber(args, "endLine") });
  }
  if (name === "audit_export") {
    const entries = await collectAuditEntries();
    return { entries: entries.length, markdown: auditToMarkdown(entries).slice(0, 200_000) };
  }
  if (name === "search_causal_memory") {
    return new CausalMemory().search({ tenant: process.env.CAUSEHOUND_TENANT_ID ?? "default", query: requiredString(args, "query"), limit: typeof args.limit === "number" ? args.limit : undefined });
  }
  if (name === "trace_cross_repo_dependency") {
    const manifestPath = await authorizedPath(requiredString(args, "manifestPath"), root);
    const tenant = typeof args.tenant === "string" ? args.tenant : process.env.CAUSEHOUND_TENANT_ID ?? "default";
    const graph = buildCrossRepoGraph(JSON.parse(await fs.readFile(manifestPath, "utf8")), tenant);
    const from = requiredString(args, "from");
    const to = typeof args.to === "string" ? args.to : null;
    return { path: to ? findDependencyPath(graph, from, to) : null, blastRadius: blastRadius(graph, from), cycles: graph.cycles, nodes: graph.nodes.length, edges: graph.edges.length };
  }
  throw new Error(`Unknown tool: ${name}`);
}

async function authorizedRepository(value: string, root: string): Promise<string> {
  const resolved = await authorizedPath(value, root);
  const stat = await fs.stat(resolved);
  if (!stat.isDirectory()) throw new Error("Repository path is not a directory");
  return resolved;
}

async function authorizedPath(value: string, root: string): Promise<string> {
  const realRoot = await fs.realpath(root);
  const lexical = path.resolve(realRoot, value);
  const lexicalRelative = path.relative(realRoot, lexical);
  if (lexicalRelative.startsWith("..") || path.isAbsolute(lexicalRelative)) throw new Error("Path is outside CAUSEHOUND_ROOT");
  const candidate = await fs.realpath(lexical);
  const relative = path.relative(realRoot, candidate);
  if (relative.startsWith("..") || path.isAbsolute(relative)) throw new Error("Path is outside CAUSEHOUND_ROOT");
  return candidate;
}

function requiredString(args: Record<string, unknown>, key: string): string {
  if (typeof args[key] !== "string" || !args[key]) throw new Error(`Missing string argument: ${key}`);
  return args[key] as string;
}
function requiredNumber(args: Record<string, unknown>, key: string): number {
  if (typeof args[key] !== "number" || !Number.isInteger(args[key])) throw new Error(`Missing integer argument: ${key}`);
  return args[key] as number;
}
function rpcError(id: string | number | null, code: number, message: string): RpcResponse {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

export function serveMcp(): void {
  const input = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  input.on("line", async (line) => {
    if (!line.trim()) return;
    try {
      const response = await handleMcpRequest(JSON.parse(line) as RpcRequest);
      if (response) process.stdout.write(`${JSON.stringify(response)}\n`);
    } catch {
      process.stdout.write(`${JSON.stringify(rpcError(null, -32700, "Parse error"))}\n`);
    }
  });
}
