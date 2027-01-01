import { promises as fs } from "node:fs";
import { resolveContainedPath } from "@/lib/security/path-containment";
import { authSettings, storageSettings } from "@/lib/runtime/settings";
import readline from "node:readline";
import { AnalysisModeSchema, IncidentAnalysisSchema } from "@/lib/contracts";
import { scanRepository } from "@/lib/ingestion/scan-repository";
import { packRepositoryContext } from "@/lib/ingestion/pack-context";
import { buildAutonomousReview } from "@/lib/analysis/autonomous-review";
import { analysisBelongsToTenant, getAnalysisCache } from "@/lib/persistence/file-store";
import { BENCHMARK_TEST_COMMAND, verifyPatch } from "@/lib/analysis/verify-patch";
import { collectOwnership } from "@/lib/ownership/ownership";
import { collectAuditEntries, auditToMarkdown } from "@/lib/audit/export";
import { providerAvailability } from "@/lib/metrics/provider-metrics";
import { CausalMemory } from "@/lib/memory/causal-memory";
import { OperatorMemory } from "@/lib/memory/operator-memory";
import { rememberSafely } from "@/lib/memory/recall";
import { blastRadius, buildCrossRepoGraph, findDependencyPath } from "@/lib/graph/cross-repo-graph";
import { runInvestigation } from "@/lib/analysis/investigate";
import { buildPublicationPreview } from "@/lib/codehost/publication-preview";

interface RpcRequest { jsonrpc: "2.0"; id?: string | number | null; method: string; params?: Record<string, unknown> }
interface RpcResponse { jsonrpc: "2.0"; id: string | number | null; result?: unknown; error?: { code: number; message: string } }

const TOOLS = [
  { name: "list_providers", description: "List execution providers and availability.", inputSchema: { type: "object", properties: {}, additionalProperties: false } },
  { name: "scan_repository", description: "Scan an authorized repository and return its context receipt.", inputSchema: { type: "object", properties: { repositoryPath: { type: "string" } }, required: ["repositoryPath"], additionalProperties: false } },
  { name: "review_incident", description: "Run the deterministic local review on an incident JSON file.", inputSchema: { type: "object", properties: { analysisPath: { type: "string" } }, required: ["analysisPath"], additionalProperties: false } },
  { name: "verify_patch", description: "Apply a unified diff in a disposable checkout. With runTests, run the fixed benchmark test command only for reviewed benchmark snapshots.", inputSchema: { type: "object", properties: { repositoryPath: { type: "string" }, patchPath: { type: "string" }, runTests: { type: "boolean" } }, required: ["repositoryPath", "patchPath"], additionalProperties: false } },
  { name: "ownership", description: "Blame a file range, resolve CODEOWNERS and draft rollback candidates.", inputSchema: { type: "object", properties: { repositoryPath: { type: "string" }, filePath: { type: "string" }, startLine: { type: "number" }, endLine: { type: "number" } }, required: ["repositoryPath", "filePath", "startLine", "endLine"], additionalProperties: false } },
  { name: "audit_export", description: "Export the configured tenant's local audit trail as Markdown.", inputSchema: { type: "object", properties: {}, additionalProperties: false } },
  { name: "search_causal_memory", description: "Find similar past incidents in the tenant-scoped causal memory.", inputSchema: { type: "object", properties: { query: { type: "string" }, limit: { type: "number" } }, required: ["query"], additionalProperties: false } },
  { name: "get_operator_memory", description: "Read tenant-scoped coding practices, codebase memory and prior repair outcomes.", inputSchema: { type: "object", properties: {}, additionalProperties: false } },
  { name: "trace_cross_repo_dependency", description: "Trace a service dependency path and reverse blast radius across repositories.", inputSchema: { type: "object", properties: { manifestPath: { type: "string" }, from: { type: "string" }, to: { type: "string" } }, required: ["manifestPath", "from"], additionalProperties: false } },
  { name: "list_analyses", description: "List cached incident analyses for the configured tenant.", inputSchema: { type: "object", properties: { limit: { type: "number" } }, additionalProperties: false } },
  { name: "get_analysis", description: "Read one cached incident analysis for the configured tenant.", inputSchema: { type: "object", properties: { cacheKey: { type: "string" } }, required: ["cacheKey"], additionalProperties: false } },
  { name: "investigate", description: "Run the same repair loop as huse investigate: understand the bug, optionally prove the proposed tests and source fix with an operator-supplied trusted command, and return the local review plus publication preview. Live model calls require authorizeRemoteAnalysis. Never publishes.", inputSchema: { type: "object", properties: { repositoryPath: { type: "string" }, bugReport: { type: "string" }, mode: { type: "string" }, omitPath: { type: "string" }, offline: { type: "boolean" }, authorizeRemoteAnalysis: { type: "boolean" }, runTests: { type: "boolean" }, testCommand: { type: "string" }, fullTestCommand: { type: "string" }, setupCommand: { type: "string" } }, required: ["repositoryPath", "bugReport"], additionalProperties: false } },
  { name: "publication_preview", description: "Build the draft pull-request preview for a saved incident JSON. Does not publish.", inputSchema: { type: "object", properties: { analysisPath: { type: "string" } }, required: ["analysisPath"], additionalProperties: false } }
] as const;

export async function handleMcpRequest(request: RpcRequest, root = storageSettings().root ?? process.cwd()): Promise<RpcResponse | null> {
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
      try {
        const result = await callTool(name, args, root);
        return { jsonrpc: "2.0", id, result: { content: [{ type: "text", text: JSON.stringify(result, null, 2).slice(0, 200_000) }], isError: false } };
      } catch (error) {
        return {
          jsonrpc: "2.0",
          id,
          result: {
            content: [{ type: "text", text: error instanceof Error ? error.message : "Tool failed" }],
            isError: true
          }
        };
      }
    }
    return rpcError(id, -32601, `Unknown method: ${request.method}`);
  } catch (error) {
    return rpcError(id, -32603, error instanceof Error ? error.message : "Tool failed");
  }
}

async function callTool(name: string, args: Record<string, unknown>, root: string): Promise<unknown> {
  if (name === "list_providers") return (await providerAvailability.load()).map((provider) => ({ id: provider.id, label: provider.label, isolation: provider.isolation, available: provider.available, capabilities: provider.capabilities, reason: provider.unavailableReason }));
  if (name === "scan_repository") {
    const repository = await authorizedRepository(requiredString(args, "repositoryPath"), root);
    const scan = await scanRepository(repository);
    const packed = packRepositoryContext(scan, { mode: "full-context" });
    return { repositoryHash: packed.receipt.repositoryHash, manifestSha256: packed.receipt.manifestSha256, files: packed.receipt.filesIncluded.length, estimatedTokens: packed.receipt.estimatedTokens, redactions: packed.receipt.redactions, excluded: packed.receipt.filesExcluded.length };
  }
  if (name === "review_incident") {
    const analysisPath = await resolveContainedPath(root, requiredString(args, "analysisPath"), "Path");
    const analysis = IncidentAnalysisSchema.parse(JSON.parse(await fs.readFile(analysisPath, "utf8")));
    const review = buildAutonomousReview(analysis);
    await rememberSafely({ tenant: configuredTenant(), incident: analysis, reviewDecision: review.decision });
    return review;
  }
  if (name === "verify_patch") {
    const repository = await authorizedRepository(requiredString(args, "repositoryPath"), root);
    const patchPath = await resolveContainedPath(root, requiredString(args, "patchPath"), "Patch path");
    const diff = await fs.readFile(patchPath, "utf8");
    return verifyPatch({
      repositoryPath: repository,
      diff,
      testCommand: args.runTests === true ? BENCHMARK_TEST_COMMAND : null
    });
  }
  if (name === "ownership") {
    const repository = await authorizedRepository(requiredString(args, "repositoryPath"), root);
    return collectOwnership({ repositoryPath: repository, filePath: requiredString(args, "filePath"), startLine: requiredNumber(args, "startLine"), endLine: requiredNumber(args, "endLine") });
  }
  if (name === "audit_export") {
    const entries = await collectAuditEntries({ tenant: configuredTenant() });
    return { entries: entries.length, markdown: auditToMarkdown(entries).slice(0, 200_000) };
  }
  if (name === "search_causal_memory") {
    return new CausalMemory().search({ tenant: configuredTenant(), query: requiredString(args, "query"), limit: typeof args.limit === "number" ? args.limit : undefined });
  }
  if (name === "get_operator_memory") {
    return new OperatorMemory().list(configuredTenant());
  }
  if (name === "trace_cross_repo_dependency") {
    if (args.tenant !== undefined) {
      throw new Error("The tenant is fixed by CAUSEHOUND_TENANT_ID and cannot be supplied as an argument.");
    }
    const manifestPath = await resolveContainedPath(root, requiredString(args, "manifestPath"), "Path");
    const graph = buildCrossRepoGraph(JSON.parse(await fs.readFile(manifestPath, "utf8")), configuredTenant());
    const from = requiredString(args, "from");
    const to = typeof args.to === "string" ? args.to : null;
    return { path: to ? findDependencyPath(graph, from, to) : null, blastRadius: blastRadius(graph, from), cycles: graph.cycles, nodes: graph.nodes.length, edges: graph.edges.length };
  }
  if (name === "list_analyses") {
    const tenant = configuredTenant();
    const limit = typeof args.limit === "number" && Number.isFinite(args.limit)
      ? Math.max(1, Math.min(50, Math.floor(args.limit)))
      : 20;
    const records = (await (await getAnalysisCache()).list())
      .filter((record) => record.incident && analysisBelongsToTenant(record, tenant));
    return {
      tenant,
      total: records.length,
      analyses: records.slice(0, limit).map((record) => ({
        cacheKey: record.cacheKey,
        id: record.incident!.id,
        caseId: record.incident!.caseId,
        title: record.incident!.title,
        createdAt: record.createdAt,
        repositoryName: record.incident!.repositoryName,
        rootCausePath: record.incident!.rootCause.filePath,
        rootCauseLines: `${record.incident!.rootCause.startLine}-${record.incident!.rootCause.endLine}`,
        evidenceCount: record.incident!.evidence.length,
        verificationStatus: record.incident!.verification?.status ?? null,
        provenanceMode: record.incident!.provenance.mode,
        provenanceLabel: record.incident!.provenance.label
      }))
    };
  }
  if (name === "investigate") {
    const bugReport = requiredString(args, "bugReport");
    if (bugReport.trim().length < 10) throw new Error("Bug report must be at least 10 characters.");
    const offline = args.offline === true;
    const authorizeRemoteAnalysis = args.authorizeRemoteAnalysis === true;
    if (!offline && !authorizeRemoteAnalysis) {
      throw new Error("Remote analysis requires explicit authorization to send repository context to the configured model provider.");
    }
    const repository = await authorizedRepository(requiredString(args, "repositoryPath"), root);
    const mode = typeof args.mode === "string" ? AnalysisModeSchema.parse(args.mode) : "full-context";
    const result = await runInvestigation({
      repositoryPath: repository,
      tenant: configuredTenant(),
      bugReport,
      mode,
      omitPaths: typeof args.omitPath === "string" && args.omitPath.trim() ? [args.omitPath.trim()] : [],
      offline,
      authorizeRemoteAnalysis,
      runTests: args.runTests === true,
      testCommand: typeof args.testCommand === "string" ? args.testCommand : undefined,
      fullTestCommand: typeof args.fullTestCommand === "string" ? args.fullTestCommand : undefined,
      setupCommand: typeof args.setupCommand === "string" ? args.setupCommand : undefined,
      cleanup: true
    });
    const preview = buildPublicationPreview(result.incident);
    return {
      incident: result.incident,
      review: { decision: result.review.decision, riskScore: result.review.riskScore, confidence: result.review.confidence, summary: result.review.summary },
      cacheHit: result.cacheHit,
      cacheKey: result.cacheKey,
      publicationPreview: { ready: preview.ready, blockers: preview.blockers, title: preview.title, body: preview.body }
    };
  }
  if (name === "publication_preview") {
    const analysisPath = await resolveContainedPath(root, requiredString(args, "analysisPath"), "Path");
    const analysis = IncidentAnalysisSchema.parse(JSON.parse(await fs.readFile(analysisPath, "utf8")));
    return buildPublicationPreview(analysis);
  }
  if (name === "get_analysis") {
    const cacheKey = requiredString(args, "cacheKey");
    const record = await (await getAnalysisCache()).get(cacheKey);
    if (!record || !record.incident || !analysisBelongsToTenant(record, configuredTenant())) {
      throw new Error("Cached analysis was not found for the configured tenant.");
    }
    return {
      cacheKey: record.cacheKey,
      createdAt: record.createdAt,
      tenant: record.tenant?.trim() || null,
      incident: record.incident
    };
  }
  throw new Error(`Unknown tool: ${name}`);
}

async function authorizedRepository(value: string, root: string): Promise<string> {
  const resolved = await resolveContainedPath(root, value, "Path");
  const stat = await fs.stat(resolved);
  if (!stat.isDirectory()) throw new Error("Repository path is not a directory");
  return resolved;
}

function configuredTenant(): string {
  return authSettings().tenant.trim() || "default";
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
