import { z } from "zod";

export const SCHEMA_VERSION = "repocausal.analysis.v1";
export const PROMPT_VERSION = "repocausal.prompt.v1";

export const AnalysisModeSchema = z.enum(["full-context", "retrieval", "counterfactual"]);
export type AnalysisMode = z.infer<typeof AnalysisModeSchema>;

export const ProvenanceModeSchema = z.enum(["live", "cached", "fixture"]);
export type ProvenanceMode = z.infer<typeof ProvenanceModeSchema>;

export const EvidenceKindSchema = z.enum(["source", "config", "test", "documentation", "schema", "dependency"]);
export type EvidenceKind = z.infer<typeof EvidenceKindSchema>;

export const CausalNodeKindSchema = z.enum([
  "symptom",
  "mechanism",
  "root-cause",
  "contributor",
  "evidence",
  "repair"
]);
export type CausalNodeKind = z.infer<typeof CausalNodeKindSchema>;

export const CausalEdgeRelationSchema = z.enum([
  "causes",
  "enables",
  "correlates",
  "contradicts",
  "repairs"
]);
export type CausalEdgeRelation = z.infer<typeof CausalEdgeRelationSchema>;

export const HypothesisStatusSchema = z.enum(["supported", "rejected", "open"]);
export type HypothesisStatus = z.infer<typeof HypothesisStatusSchema>;

export const EvidenceSchema = z.object({
  id: z.string().min(1),
  filePath: z.string().min(1),
  startLine: z.number().int().positive(),
  endLine: z.number().int().positive(),
  kind: EvidenceKindSchema,
  claim: z.string().min(1),
  excerpt: z.string(),
  verified: z.boolean(),
  relevance: z.number().min(0).max(1)
});
export type Evidence = z.infer<typeof EvidenceSchema>;

export const CausalNodeSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  kind: CausalNodeKindSchema,
  summary: z.string().min(1),
  filePath: z.string().nullable(),
  startLine: z.number().int().positive().nullable(),
  confidence: z.number().min(0).max(1)
});
export type CausalNode = z.infer<typeof CausalNodeSchema>;

export const CausalEdgeSchema = z.object({
  id: z.string().min(1),
  source: z.string().min(1),
  target: z.string().min(1),
  relation: CausalEdgeRelationSchema,
  rationale: z.string().min(1)
});
export type CausalEdge = z.infer<typeof CausalEdgeSchema>;

export const HypothesisSchema = z.object({
  id: z.string().min(1),
  statement: z.string().min(1),
  confidence: z.number().min(0).max(1),
  status: HypothesisStatusSchema,
  supportingEvidenceIds: z.array(z.string()),
  falsificationCheck: z.string().min(1),
  result: z.string().min(1)
});
export type Hypothesis = z.infer<typeof HypothesisSchema>;

export const PatchProposalSchema = z.object({
  summary: z.string().min(1),
  diff: z.string(),
  touchedFiles: z.array(z.string()),
  risk: z.enum(["low", "medium", "high"]),
  rationale: z.string().min(1)
});
export type PatchProposal = z.infer<typeof PatchProposalSchema>;

export const RegressionTestSchema = z.object({
  name: z.string().min(1),
  filePath: z.string().min(1),
  rationale: z.string().min(1)
});
export type RegressionTest = z.infer<typeof RegressionTestSchema>;

export const ContextFileSchema = z.object({
  path: z.string(),
  bytes: z.number().int().nonnegative(),
  estimatedTokens: z.number().int().nonnegative(),
  sha256: z.string(),
  category: z.enum(["manifest", "source", "test", "config", "documentation", "schema", "other"]),
  reason: z.string()
});
export type ContextFile = z.infer<typeof ContextFileSchema>;

export const ExcludedFileSchema = z.object({
  path: z.string(),
  reason: z.enum([
    "ignored",
    "binary",
    "secret",
    "generated",
    "dependency",
    "build-output",
    "too-large",
    "budget",
    "unsupported"
  ]),
  bytes: z.number().int().nonnegative()
});
export type ExcludedFile = z.infer<typeof ExcludedFileSchema>;

export const ContextReceiptSchema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  repositoryName: z.string(),
  repositoryHash: z.string(),
  generatedAt: z.string(),
  packingStrategy: z.string(),
  contextWindowTokens: z.number().int().positive(),
  estimatedTokens: z.number().int().nonnegative(),
  utilization: z.number().min(0),
  totalBytes: z.number().int().nonnegative(),
  filesIncluded: z.array(ContextFileSchema),
  filesExcluded: z.array(ExcludedFileSchema),
  redactions: z.number().int().nonnegative(),
  manifestSha256: z.string(),
  truncated: z.boolean()
});
export type ContextReceipt = z.infer<typeof ContextReceiptSchema>;

export const UsageSchema = z.object({
  inputTokens: z.number().int().nonnegative().nullable(),
  outputTokens: z.number().int().nonnegative().nullable(),
  reasoningTokens: z.number().int().nonnegative().nullable(),
  cachedTokens: z.number().int().nonnegative().nullable()
});
export type Usage = z.infer<typeof UsageSchema>;

export const AnalysisProvenanceSchema = z.object({
  mode: ProvenanceModeSchema,
  analysisMode: AnalysisModeSchema,
  model: z.string(),
  promptVersion: z.string(),
  schemaVersion: z.string(),
  generatedAt: z.string(),
  responseHash: z.string(),
  cacheKey: z.string().nullable(),
  latencyMs: z.number().int().nonnegative().nullable(),
  usage: UsageSchema,
  label: z.string()
});
export type AnalysisProvenance = z.infer<typeof AnalysisProvenanceSchema>;

export const VerificationResultSchema = z.object({
  status: z.enum(["passed", "failed", "not-run", "patch-invalid"]),
  patchApplied: z.boolean(),
  testsRun: z.boolean(),
  command: z.string().nullable(),
  exitCode: z.number().int().nullable(),
  failingBefore: z.boolean().nullable(),
  passingAfter: z.boolean().nullable(),
  stdout: z.string(),
  stderr: z.string(),
  durationMs: z.number().int().nonnegative(),
  isolatedPath: z.string(),
  checkedAt: z.string()
});
export type VerificationResult = z.infer<typeof VerificationResultSchema>;

export const RetrievalComparisonSchema = z.object({
  mode: AnalysisModeSchema,
  rootCauseCorrect: z.boolean().nullable(),
  evidencePrecision: z.number().min(0).max(1).nullable(),
  evidenceRecall: z.number().min(0).max(1).nullable(),
  causalChainCoverage: z.number().min(0).max(1).nullable(),
  patchApplicable: z.boolean().nullable(),
  regressionPassRate: z.number().min(0).max(1).nullable(),
  inputTokens: z.number().int().nonnegative().nullable(),
  latencyMs: z.number().int().nonnegative().nullable(),
  structuredOutputValid: z.boolean(),
  notes: z.string()
});
export type RetrievalComparison = z.infer<typeof RetrievalComparisonSchema>;

export const RootCauseSchema = z.object({
  title: z.string().min(1),
  explanation: z.string().min(1),
  confidence: z.number().min(0).max(1),
  filePath: z.string().min(1),
  startLine: z.number().int().positive(),
  endLine: z.number().int().positive(),
  verified: z.boolean()
});
export type RootCause = z.infer<typeof RootCauseSchema>;

export const ModelRootCauseSchema = z.object({
  title: z.string().min(1),
  explanation: z.string().min(1),
  confidence: z.number().min(0).max(1),
  filePath: z.string().min(1),
  startLine: z.number().int().positive(),
  endLine: z.number().int().positive()
});

export const AnalysisProgressStageSchema = z.enum([
  "scan", "pack", "cache-check", "cache-hit", "savant-request", "validate", "evidence", "patch-verification", "cache-write", "complete"
]);
export type AnalysisProgressStage = z.infer<typeof AnalysisProgressStageSchema>;
export const AnalysisProgressSchema = z.object({ stage: AnalysisProgressStageSchema, message: z.string(), at: z.string() });
export type AnalysisProgress = z.infer<typeof AnalysisProgressSchema>;

export const IncidentAnalysisSchema = z.object({
  id: z.string(),
  caseId: z.string().nullable(),
  title: z.string(),
  repositoryName: z.string(),
  repositoryHash: z.string(),
  bugReport: z.string(),
  rootCause: RootCauseSchema,
  causalChain: z.object({ nodes: z.array(CausalNodeSchema), edges: z.array(CausalEdgeSchema) }),
  evidence: z.array(EvidenceSchema),
  hypotheses: z.array(HypothesisSchema),
  patch: PatchProposalSchema,
  regressionTests: z.array(RegressionTestSchema),
  contextReceipt: ContextReceiptSchema,
  provenance: AnalysisProvenanceSchema,
  verification: VerificationResultSchema.nullable(),
  retrievalComparison: RetrievalComparisonSchema.nullable(),
  summary: z.string(),
  unknowns: z.array(z.string())
});
export type IncidentAnalysis = z.infer<typeof IncidentAnalysisSchema>;

export const ModelEvidenceSchema = z.object({
  id: z.string().min(1),
  filePath: z.string().min(1),
  startLine: z.number().int().positive(),
  endLine: z.number().int().positive(),
  kind: EvidenceKindSchema,
  claim: z.string().min(1),
  relevance: z.number().min(0).max(1)
});

export const ModelCausalNodeSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  kind: CausalNodeKindSchema,
  summary: z.string().min(1),
  filePath: z.string(),
  startLine: z.number().int().nonnegative(),
  confidence: z.number().min(0).max(1)
});

export const ModelCausalEdgeSchema = z.object({
  id: z.string().min(1),
  source: z.string().min(1),
  target: z.string().min(1),
  relation: CausalEdgeRelationSchema,
  rationale: z.string().min(1)
});

export const ModelHypothesisSchema = z.object({
  id: z.string().min(1),
  statement: z.string().min(1),
  confidence: z.number().min(0).max(1),
  status: HypothesisStatusSchema,
  supportingEvidenceIds: z.array(z.string()),
  falsificationCheck: z.string().min(1),
  result: z.string().min(1)
});

export const ModelRegressionTestSchema = z.object({
  name: z.string().min(1),
  filePath: z.string().min(1),
  rationale: z.string().min(1)
});

export const ModelAnalysisSchema = z.object({
  summary: z.string().min(1),
  rootCause: ModelRootCauseSchema,
  causalChain: z.object({
    nodes: z.array(ModelCausalNodeSchema).min(2),
    edges: z.array(ModelCausalEdgeSchema).min(1)
  }),
  evidence: z.array(ModelEvidenceSchema).min(1),
  hypotheses: z.array(ModelHypothesisSchema).min(1),
  patch: z.object({
    summary: z.string().min(1),
    diff: z.string(),
    touchedFiles: z.array(z.string()),
    risk: z.enum(["low", "medium", "high"]),
    rationale: z.string().min(1)
  }),
  regressionTests: z.array(ModelRegressionTestSchema),
  unknowns: z.array(z.string())
});
export type ModelAnalysis = z.infer<typeof ModelAnalysisSchema>;

export const BenchmarkCaseManifestSchema = z.object({
  id: z.string(),
  title: z.string(),
  category: z.string(),
  bugReport: z.string(),
  testCommand: z.string(),
  failingTestPath: z.string(),
  expectedRootCause: z.object({
    filePath: z.string(),
    startLine: z.number().int().positive(),
    endLine: z.number().int().positive()
  }),
  expectedEvidence: z.array(z.object({
    filePath: z.string(),
    startLine: z.number().int().positive(),
    endLine: z.number().int().positive()
  })),
  expectedCausalHops: z.array(z.string()),
  knownGoodPatchPath: z.string(),
  distractorFiles: z.array(z.string()),
  scoring: z.object({
    rootCauseWeight: z.number(),
    evidencePrecisionWeight: z.number(),
    evidenceRecallWeight: z.number(),
    causalCoverageWeight: z.number(),
    patchWeight: z.number(),
    testsWeight: z.number()
  })
});
export type BenchmarkCaseManifest = z.infer<typeof BenchmarkCaseManifestSchema>;

export const BenchmarkRunMetricsSchema = z.object({
  caseId: z.string(),
  mode: AnalysisModeSchema,
  runId: z.string(),
  model: z.string(),
  promptVersion: z.string(),
  schemaVersion: z.string(),
  repositoryHash: z.string(),
  inputTokens: z.number().int().nonnegative().nullable(),
  outputTokens: z.number().int().nonnegative().nullable(),
  latencyMs: z.number().int().nonnegative().nullable(),
  validationOutcome: z.enum(["valid", "invalid", "error"]),
  rootCauseAccuracy: z.number().min(0).max(1),
  evidencePrecision: z.number().min(0).max(1),
  evidenceRecall: z.number().min(0).max(1),
  causalChainCoverage: z.number().min(0).max(1),
  patchApplicable: z.boolean(),
  regressionTestPassRate: z.number().min(0).max(1),
  structuredOutputReliability: z.number().min(0).max(1),
  responseHash: z.string(),
  notes: z.string()
});
export type BenchmarkRunMetrics = z.infer<typeof BenchmarkRunMetricsSchema>;

export const BenchmarkReportSchema = z.object({
  generatedAt: z.string(),
  cases: z.array(z.string()),
  modes: z.array(AnalysisModeSchema),
  runs: z.array(BenchmarkRunMetricsSchema),
  aggregates: z.array(z.object({
    mode: AnalysisModeSchema,
    runs: z.number().int(),
    rootCauseAccuracy: z.number(),
    evidencePrecision: z.number(),
    evidenceRecall: z.number(),
    causalChainCoverage: z.number(),
    patchApplicability: z.number(),
    regressionPassRate: z.number(),
    structuredOutputReliability: z.number(),
    averageInputTokens: z.number().nullable(),
    averageLatencyMs: z.number().nullable()
  })),
  notes: z.array(z.string())
});
export type BenchmarkReport = z.infer<typeof BenchmarkReportSchema>;

export const AnalysisRequestSchema = z.object({
  repositoryPath: z.string().min(1),
  bugReport: z.string().min(10),
  mode: AnalysisModeSchema.default("full-context"),
  authorizeRemoteAnalysis: z.boolean().default(false),
  testCommand: z.string().optional(),
  caseId: z.string().optional()
});
export type AnalysisRequest = z.infer<typeof AnalysisRequestSchema>;

export const ModelPatchCritiqueSchema = z.object({
  verdict: z.enum(["accept", "revise", "reject"]),
  summary: z.string().min(1),
  risks: z.array(z.object({
    severity: z.enum(["critical", "high", "medium", "low"]),
    title: z.string().min(1),
    detail: z.string().min(1),
    filePath: z.string(),
    startLine: z.number().int().nonnegative()
  })),
  missingTests: z.array(z.string()),
  recommendedChanges: z.array(z.string()),
  confidence: z.number().min(0).max(1)
});
export type ModelPatchCritique = z.infer<typeof ModelPatchCritiqueSchema>;

export const PatchCritiqueSchema = ModelPatchCritiqueSchema.extend({
  id: z.string(),
  caseId: z.string(),
  candidateHash: z.string(),
  model: z.string(),
  promptVersion: z.string(),
  schemaVersion: z.string(),
  generatedAt: z.string(),
  latencyMs: z.number().int().nonnegative(),
  usage: UsageSchema,
  responseHash: z.string(),
  provenance: z.enum(["live", "cached"])
});
export type PatchCritique = z.infer<typeof PatchCritiqueSchema>;

export const AnalysisStreamEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("progress"), stage: AnalysisProgressStageSchema, message: z.string(), at: z.string() }),
  z.object({ type: z.literal("result"), incident: IncidentAnalysisSchema, sources: z.record(z.string(), z.string()), cacheHit: z.boolean() }),
  z.object({ type: z.literal("error"), error: z.string() })
]);
export type AnalysisStreamEvent = z.infer<typeof AnalysisStreamEventSchema>;
