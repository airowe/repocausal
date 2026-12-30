import { redactSecrets } from "@/lib/ingestion/redact";
import { authSettings, savantSettings } from "@/lib/runtime/settings";
import { ModelAnalysisSchema, IncidentAnalysisSchema, SCHEMA_VERSION, PROMPT_VERSION, LEGACY_PROMPT_VERSIONS, type AnalysisMode, type AnalysisProgress, type IncidentAnalysis, type RetrievalComparison, type VerificationResult } from "@/lib/contracts";
import { sha256, shortHash, stableStringify } from "@/lib/hash";
import { packRepositoryContext } from "@/lib/ingestion/pack-context";
import { scanRepository } from "@/lib/ingestion/scan-repository";
import { analysisBelongsToTenant, getAnalysisCache, type AnalysisCache } from "@/lib/persistence/file-store";
import { analyzeWithSavant, type SavantResult } from "./savant-client";
import { verifyModelAnalysis } from "./verify-analysis";
import { verifyPatch } from "./verify-patch";
import { isAirGapped } from "@/lib/runtime/policy";
import { CausalMemory } from "@/lib/memory/causal-memory";
import { OperatorMemory } from "@/lib/memory/operator-memory";
import { recallSafely, rememberSafely } from "@/lib/memory/recall";

export interface AnalyzeRepositoryOptions {
  repositoryPath: string;
  tenant?: string;
  bugReport: string;
  mode?: AnalysisMode;
  offline?: boolean;
  authorizeRemoteAnalysis?: boolean;
  testCommand?: string | null;
  caseId?: string | null;
  retrievalComparison?: RetrievalComparison | null;
  contextWindowTokens?: number;
  retrievalFileLimit?: number;
  omitPaths?: string[];
  cache?: AnalysisCache;
  savant?: (input: Parameters<typeof analyzeWithSavant>[0]) => Promise<SavantResult>;
  verifyPatchResult?: boolean;
  onProgress?: (event: AnalysisProgress) => void;
  useMemory?: boolean;
  causalMemory?: CausalMemory;
  operatorMemory?: OperatorMemory;
}

export interface AnalyzeRepositoryResult {
  incident: IncidentAnalysis;
  sources: Record<string, string>;
  cacheHit: boolean;
  cacheKey: string;
}

export async function analyzeRepository(options: AnalyzeRepositoryOptions): Promise<AnalyzeRepositoryResult> {
  const progress = (stage: AnalysisProgress["stage"], message: string) => options.onProgress?.({ stage, message, at: new Date().toISOString() });
  const bugReport = redactSecrets(options.bugReport).content;
  const mode = options.mode ?? "full-context";
  const tenant = options.tenant?.trim() || authSettings().tenant;
  const model = savantSettings().model;
  progress("scan", "Scanning and filtering the repository");
  const scan = await scanRepository(options.repositoryPath);
  if (mode === "counterfactual" && !options.omitPaths?.some(name => scan.files.some(file=>file.path===name))) {
    throw Error("Counterfactual analysis requires an included repository-relative path to omit.");
  }
  progress("pack", "Packing deterministic context and receipt");
  const packed = packRepositoryContext(scan, {
    mode,
    bugReport,
    contextWindowTokens: options.contextWindowTokens,
    retrievalFileLimit: options.retrievalFileLimit,
    omitPaths: options.omitPaths
  });
  const sources = Object.fromEntries(packed.includedFiles.map(file => [file.path, file.content]));
  const memory = options.useMemory === false ? null : await recallSafely({
    tenant,
    scan,
    repositoryHash: packed.repositoryHash,
    bugReport,
    omitPaths: options.omitPaths,
    hideSimilar: mode === "counterfactual",
    causalMemory: options.causalMemory,
    operatorMemory: options.operatorMemory
  });
  const cacheIdentity = {
    repositoryHash: packed.repositoryHash,
    contextManifest: packed.receipt.manifestSha256,
    packingStrategy: packed.receipt.packingStrategy,
    bugReport,
    mode,
    ...(tenant === "default" ? {} : { tenant }),
    model,
    schemaVersion: SCHEMA_VERSION,
    ...(memory ? { memoryDigest: memory.digest } : {})
  };
  const cacheKey = sha256(stableStringify({ ...cacheIdentity, promptVersion: PROMPT_VERSION }));
  const cache = options.cache ?? await getAnalysisCache();
  progress("cache-check", "Checking the analysis cache");
  let found = await cache.get(cacheKey);
  if (!found && options.offline) {
    for (const promptVersion of LEGACY_PROMPT_VERSIONS) {
      found = await cache.get(sha256(stableStringify({ ...cacheIdentity, promptVersion })));
      if (found) break;
    }
  }
  const cached = found && analysisBelongsToTenant(found, tenant) ? found : null;
  const replayKey = cached?.cacheKey ?? cacheKey;
  if (cached?.incident) {
    const replay = IncidentAnalysisSchema.parse(cached.incident);
    if (replay.provenance.cacheKey !== replayKey || replay.provenance.responseHash !== cached.responseHash ||
        replay.repositoryHash !== packed.repositoryHash || replay.contextReceipt.manifestSha256 !== packed.receipt.manifestSha256) {
      throw Error("Cached provenance does not match the requested context");
    }
    const modelAnalysis = ModelAnalysisSchema.parse(cached.modelAnalysis);
    if (cached.modelAnalysisHash && cached.modelAnalysisHash !== sha256(stableStringify(modelAnalysis))) {
      throw Error("Cached provenance does not match the requested context");
    }
    const checked = verifyModelAnalysis(modelAnalysis, packed.includedFiles);
    replay.evidence = checked.evidence;
    replay.causalChain = checked.causalChain;
    replay.rootCause = checked.rootCause;
    replay.hypotheses = checked.hypotheses;
    replay.patch = checked.patch;
    replay.testPatch = checked.testPatch;
    replay.regressionTests = checked.regressionTests;
    replay.unknowns = checked.unknowns;
    if (options.verifyPatchResult && replay.patch.diff) {
      replay.verification = await verifyPatch({ repositoryPath: scan.root, diff: replay.patch.diff, testCommand: options.testCommand });
    }
    if (memory) await rememberSafely({ tenant, incident: replay, causalMemory: options.causalMemory, operatorMemory: options.operatorMemory });
    progress("cache-hit", "Replaying a cached analysis");
    progress("complete", "Cached analysis ready");
    return {
      sources,
      cacheHit: true,
      cacheKey: replayKey,
      incident: {
        ...replay,
        provenance: {
          ...cached.incident.provenance,
          mode: "cached",
          label: "Cached analysis"
        }
      }
    };
  }
  if (options.offline) {
    if (memory && options.useMemory !== false) {
      return analyzeRepository({ ...options, useMemory: false });
    }
    throw new Error("No cached analysis matches this repository, incident, and mode. Run once with API access to create the replay.");
  }
  if (isAirGapped()) {
    throw new Error("Remote analysis is disabled in air-gapped mode.");
  }
  if (!options.authorizeRemoteAnalysis) {
    throw new Error("Remote analysis requires explicit authorization to send repository context to the configured model provider.");
  }

  const savant = options.savant ?? analyzeWithSavant;
  progress("savant-request", "Waiting for the model analysis");
  const result = await savant({
    context: packed.context,
    bugReport,
    mode,
    memory: memory?.text,
    repositoryName: packed.receipt.repositoryName,
    truncated: packed.receipt.truncated,
    excludedBudgetFiles: packed.receipt.filesExcluded.filter((file) => file.reason === "budget").length
  });
  progress("validate", "Validating the structured response");
  const verified = verifyModelAnalysis(result.analysis, packed.includedFiles);
  progress("evidence", "Resolving evidence paths and line ranges");
  const responseHash = sha256(result.responseHashInput);
  let verification: VerificationResult | null = null;
  if (options.verifyPatchResult && verified.patch.diff) {
    progress("patch-verification", "Applying the repair in an isolated checkout");
    verification = await verifyPatch({
      repositoryPath: scan.root,
      diff: verified.patch.diff,
      testCommand: options.testCommand
    });
  }
  const incident: IncidentAnalysis = {
    id: `rc-${shortHash(cacheKey, 14)}`,
    caseId: options.caseId ?? null,
    title: verified.rootCause.title,
    repositoryName: scan.name,
    repositoryHash: packed.repositoryHash,
    bugReport,
    rootCause: verified.rootCause,
    causalChain: verified.causalChain,
    evidence: verified.evidence,
    hypotheses: verified.hypotheses,
    patch: verified.patch,
    testPatch: verified.testPatch,
    regressionTests: verified.regressionTests,
    contextReceipt: packed.receipt,
    provenance: {
      mode: "live",
      analysisMode: mode,
      model,
      promptVersion: PROMPT_VERSION,
      schemaVersion: SCHEMA_VERSION,
      generatedAt: new Date().toISOString(),
      responseHash,
      cacheKey,
      latencyMs: result.latencyMs,
      usage: result.usage,
      label: mode === "full-context" ? `Live ${model} full-context analysis` : `Live ${model} ${mode} analysis`
    },
    verification,
    retrievalComparison: options.retrievalComparison ?? null,
    summary: verified.summary,
    unknowns: verified.unknowns
  };

  progress("cache-write", "Persisting the validated analysis");
  await cache.set({
    cacheKey,
    createdAt: new Date().toISOString(),
    tenant,
    model,
    promptVersion: PROMPT_VERSION,
    schemaVersion: SCHEMA_VERSION,
    responseHash,
    modelAnalysisHash: sha256(stableStringify(result.analysis)),
    latencyMs: result.latencyMs,
    usage: result.usage,
    modelAnalysis: result.analysis,
    incident
  });
  if (memory) await rememberSafely({ tenant, incident, causalMemory: options.causalMemory, operatorMemory: options.operatorMemory });

  progress("complete", "Analysis ready");
  return { sources, incident, cacheHit: false, cacheKey };
}
