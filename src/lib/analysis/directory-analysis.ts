import { promises as fs } from "node:fs";
import path from "node:path";
import {
  DIRECTORY_PROMPT_VERSION,
  DIRECTORY_REPORT_SCHEMA_VERSION,
  DIRECTORY_SECTION_KEYS,
  DirectoryReportSchema,
  ModelDirectoryReportSchema,
  type AnalysisProgress,
  type DirectoryCertainty,
  type DirectoryEvidence,
  type DirectoryFile,
  type DirectoryFinding,
  type DirectoryQuestionAnswer,
  type DirectoryRejectedEvidence,
  type DirectoryReport,
  type DirectorySection,
  type DirectorySectionKey,
  type DirectoryVerification,
  type ModelDirectoryEvidence,
  type ModelDirectoryFinding,
  type ModelDirectoryQuestion,
  type ModelDirectoryReport,
  type Usage
} from "@/lib/contracts";
import { sha256, shortHash, stableStringify } from "@/lib/hash";
import { packRepositoryContext } from "@/lib/ingestion/pack-context";
import { redactSecrets } from "@/lib/ingestion/redact";
import { scanRepository, scanSingleFile } from "@/lib/ingestion/scan-repository";
import type { RepositoryScan, ScannedFile } from "@/lib/ingestion/types";
import { analysisBelongsToTenant, getAnalysisCache, type AnalysisCache } from "@/lib/persistence/file-store";
import { authSettings, savantSettings } from "@/lib/runtime/settings";
import { isAirGapped } from "@/lib/runtime/policy";
import { CausalMemory } from "@/lib/memory/causal-memory";
import { OperatorMemory } from "@/lib/memory/operator-memory";
import { recallSafely } from "@/lib/memory/recall";
import { MODEL_DIRECTORY_REPORT_JSON_SCHEMA } from "./directory-json-schema";
import { buildDirectoryPrompt } from "./directory-prompt";
import { requestSavantStructured } from "./savant-client";

export interface DirectorySavantRequest {
  context: string;
  questions: string[];
  memory?: string;
}

export interface DirectorySavantOptions extends DirectorySavantRequest {
  fetchImpl?: typeof fetch;
  maxRetries?: number;
  timeoutMs?: number;
}

export interface DirectorySavantResult {
  report: ModelDirectoryReport;
  usage: Usage;
  latencyMs: number;
  responseHashInput: string;
  requestId: string | null;
}

export interface AnalyzeDirectoryOptions {
  directoryPath: string;
  questions?: string[];
  offline?: boolean;
  authorizeRemoteAnalysis?: boolean;
  cache?: AnalysisCache;
  savant?: (request: DirectorySavantRequest) => Promise<DirectorySavantResult>;
  onProgress?: (event: AnalysisProgress) => void;
  useMemory?: boolean;
  tenant?: string;
  causalMemory?: CausalMemory;
  operatorMemory?: OperatorMemory;
}

export interface AnalyzeDirectoryResult {
  report: DirectoryReport;
  sources: Record<string, string>;
  cacheHit: boolean;
  cacheKey: string;
}

export interface VerifiedDirectoryReport {
  summary: string;
  questions: DirectoryQuestionAnswer[];
  sections: Record<DirectorySectionKey, DirectorySection>;
  verification: DirectoryVerification;
}

export async function analyzeDirectory(options: AnalyzeDirectoryOptions): Promise<AnalyzeDirectoryResult> {
  const progress = (stage: AnalysisProgress["stage"], message: string) =>
    options.onProgress?.({ stage, message, at: new Date().toISOString() });
  const rawQuestions = options.questions ?? [];
  if (rawQuestions.some((question) => !question.trim())) {
    throw new Error("--ask requires a non-empty question");
  }
  const questions = rawQuestions.map((question) => redactSecrets(question.trim()).content);

  progress("scan", "Scanning and filtering the directory");
  const scan = await scanDirectoryTarget(options.directoryPath);
  if (scan.files.length === 0) {
    throw new Error(`No eligible files found in ${scan.name}. Nothing was sent to SubQ.`);
  }
  progress("pack", "Packing deterministic context and receipt");
  const packed = packRepositoryContext(scan, { mode: "full-context" });
  const sources = Object.fromEntries(packed.includedFiles.map((file) => [file.path, file.content]));
  const model = savantSettings().model;
  const tenant = options.tenant?.trim() || authSettings().tenant;
  const memory = options.useMemory === false ? null : await recallSafely({
    tenant,
    scan,
    repositoryHash: packed.repositoryHash,
    bugReport: questions.join("\n") || scan.name,
    causalMemory: options.causalMemory,
    operatorMemory: options.operatorMemory
  });
  const cacheKey = sha256(stableStringify({
    kind: "directory-report",
    repositoryHash: packed.repositoryHash,
    contextManifest: packed.receipt.manifestSha256,
    packingStrategy: packed.receipt.packingStrategy,
    questions,
    model,
    promptVersion: DIRECTORY_PROMPT_VERSION,
    schemaVersion: DIRECTORY_REPORT_SCHEMA_VERSION,
    ...(tenant === "default" ? {} : { tenant }),
    ...(memory ? { memoryDigest: memory.digest } : {})
  }));
  const cache = options.cache ?? await getAnalysisCache();
  progress("cache-check", "Checking the directory report cache");
  const found = await cache.get(cacheKey);
  const cached = found && analysisBelongsToTenant(found, tenant) ? found : null;
  if (cached?.directoryReport && cached.modelDirectoryReport) {
    const replay = DirectoryReportSchema.parse(cached.directoryReport);
    if (
      replay.provenance.cacheKey !== cacheKey ||
      replay.provenance.responseHash !== cached.responseHash ||
      replay.directory.repositoryHash !== packed.repositoryHash ||
      replay.contextReceipt.manifestSha256 !== packed.receipt.manifestSha256
    ) {
      throw new Error("Cached provenance does not match the requested directory context");
    }
    const modelDirectoryReport = ModelDirectoryReportSchema.parse(cached.modelDirectoryReport);
    if (cached.modelDirectoryReportHash && cached.modelDirectoryReportHash !== sha256(stableStringify(modelDirectoryReport))) {
      throw new Error("Cached provenance does not match the requested directory context");
    }
    const checked = verifyDirectoryReport(
      modelDirectoryReport,
      packed.includedFiles,
      questions
    );
    replay.summary = checked.summary;
    replay.questions = checked.questions;
    replay.sections = checked.sections;
    replay.verification = checked.verification;
    progress("cache-hit", "Replaying a cached directory report");
    progress("complete", "Cached directory report ready");
    return {
      report: {
        ...replay,
        provenance: {
          ...replay.provenance,
          mode: "cached",
          label: "Cached directory report"
        }
      },
      sources,
      cacheHit: true,
      cacheKey
    };
  }
  if (options.offline) {
    if (memory && options.useMemory !== false) {
      return analyzeDirectory({ ...options, useMemory: false });
    }
    throw new Error("No cached directory report matches this directory, questions, and model. Run once with API access to create the replay.");
  }
  if (isAirGapped()) {
    throw new Error("Remote analysis is disabled in air-gapped mode.");
  }
  if (!options.authorizeRemoteAnalysis) {
    throw new Error("Remote analysis requires explicit authorization to send repository context to the configured model provider.");
  }

  const savant = options.savant ?? analyzeDirectoryWithSavant;
  progress("savant-request", "Waiting for the model directory report");
  const result = await savant({ context: packed.context, questions, memory: memory?.text });
  progress("validate", "Validating the structured directory report");
  const verified = verifyDirectoryReport(result.report, packed.includedFiles, questions);
  progress("evidence", "Resolving evidence paths, line ranges, and verbatim quotes");
  const responseHash = sha256(result.responseHashInput);
  const generatedAt = new Date().toISOString();
  const report: DirectoryReport = {
    id: `dir-${shortHash(cacheKey, 14)}`,
    schemaVersion: DIRECTORY_REPORT_SCHEMA_VERSION,
    generatedAt,
    directory: {
      name: scan.name,
      repositoryHash: packed.repositoryHash,
      filesIncluded: packed.includedFiles.length,
      filesExcluded: packed.receipt.filesExcluded.length,
      estimatedTokens: packed.receipt.estimatedTokens,
      truncated: packed.receipt.truncated
    },
    summary: verified.summary,
    questions: verified.questions,
    sections: verified.sections,
    files: buildFileInventory(packed.includedFiles),
    excluded: packed.receipt.filesExcluded,
    verification: verified.verification,
    contextReceipt: packed.receipt,
    provenance: {
      mode: "live",
      model,
      promptVersion: DIRECTORY_PROMPT_VERSION,
      schemaVersion: DIRECTORY_REPORT_SCHEMA_VERSION,
      generatedAt,
      responseHash,
      cacheKey,
      latencyMs: result.latencyMs,
      usage: result.usage,
      label: `Live ${model} directory report`
    }
  };

  progress("cache-write", "Persisting the verified directory report");
  await cache.set({
    cacheKey,
    createdAt: generatedAt,
    tenant,
    model,
    promptVersion: DIRECTORY_PROMPT_VERSION,
    schemaVersion: DIRECTORY_REPORT_SCHEMA_VERSION,
    responseHash,
    modelDirectoryReportHash: sha256(stableStringify(result.report)),
    latencyMs: result.latencyMs,
    usage: result.usage,
    modelDirectoryReport: result.report,
    directoryReport: report
  });
  progress("complete", "Directory report ready");
  return { report, sources, cacheHit: false, cacheKey };
}

export async function analyzeDirectoryWithSavant(request: DirectorySavantOptions): Promise<DirectorySavantResult> {
  const prompt = buildDirectoryPrompt({ context: request.context, questions: request.questions, memory: request.memory });
  const result = await requestSavantStructured({
    instructions: prompt.instructions,
    input: prompt.input,
    schemaName: "causehound_directory_report",
    jsonSchema: MODEL_DIRECTORY_REPORT_JSON_SCHEMA,
    parse: (value) => ModelDirectoryReportSchema.parse(value),
    maxRetries: request.maxRetries,
    timeoutMs: request.timeoutMs,
    fetchImpl: request.fetchImpl
  });
  return {
    report: result.output,
    usage: result.usage,
    latencyMs: result.latencyMs,
    responseHashInput: result.responseHashInput,
    requestId: result.requestId
  };
}

export function verifyDirectoryReport(
  model: ModelDirectoryReport,
  files: ScannedFile[],
  questions: string[] = []
): VerifiedDirectoryReport {
  const fileMap = new Map(files.map((file) => [normalizePath(file.path), file]));
  let evidenceTotal = 0;
  let evidenceVerified = 0;
  const rejectedEvidence: DirectoryRejectedEvidence[] = [];
  const issues: string[] = [];

  const reject = (item: ModelDirectoryEvidence, filePath: string, reason: string): null => {
    rejectedEvidence.push({
      filePath,
      startLine: item.startLine,
      endLine: item.endLine,
      reason
    });
    return null;
  };

  const verifyEvidence = (item: ModelDirectoryEvidence): DirectoryEvidence | null => {
    evidenceTotal += 1;
    const normalized = normalizePath(item.filePath);
    const file = fileMap.get(normalized);
    if (!file) return reject(item, normalized, `path ${normalized} is not present in the supplied context`);
    const lines = file.content.split("\n");
    if (item.startLine < 1 || item.endLine < item.startLine) {
      return reject(item, normalized, "invalid line range");
    }
    if (item.endLine > lines.length) {
      return reject(item, normalized, `line range ${item.startLine}-${item.endLine} exceeds ${lines.length} lines`);
    }
    const matched = matchQuote(lines, item.startLine, item.endLine, item.quote);
    if (!matched) {
      return reject(item, normalized, `quote does not match lines ${item.startLine}-${item.endLine} of ${normalized} verbatim`);
    }
    const quote = lines
      .slice(matched.startLine - 1, matched.endLine)
      .map((line) => line.replace(/\r$/, ""))
      .join("\n");
    evidenceVerified += 1;
    return {
      filePath: normalized,
      startLine: matched.startLine,
      endLine: matched.endLine,
      quote,
      check: evidenceCheckCommand(normalized, matched.startLine, matched.endLine),
      verified: true
    };
  };

  const verifyCertainty = (
    certainty: DirectoryCertainty,
    evidenceCount: number,
    subject: string
  ): DirectoryCertainty => {
    if (certainty === "unverified" || evidenceCount > 0) return certainty;
    issues.push(`${subject} was downgraded to unverified because no evidence citation verified.`);
    return "unverified";
  };

  const verifyFinding = (
    finding: ModelDirectoryFinding,
    section: DirectorySectionKey
  ): DirectoryFinding => {
    const evidence = finding.evidence
      .map(verifyEvidence)
      .filter((item): item is DirectoryEvidence => item !== null);
    const certainty = verifyCertainty(finding.certainty, evidence.length, `Finding "${finding.id}" in section "${section}"`);
    const detail = finding.notFound && !/not found/i.test(finding.detail)
      ? `Not found in repository: ${finding.detail}`
      : finding.detail;
    return {
      id: finding.id,
      title: finding.title,
      detail,
      certainty,
      notFound: finding.notFound,
      howToCheck: finding.howToCheck,
      evidence
    };
  };

  const verifyQuestion = (question: string, answer: ModelDirectoryQuestion): DirectoryQuestionAnswer => {
    const evidence = answer.evidence
      .map(verifyEvidence)
      .filter((item): item is DirectoryEvidence => item !== null);
    return {
      question,
      answer: answer.answer,
      certainty: verifyCertainty(answer.certainty, evidence.length, `Answer to "${question}"`),
      evidence
    };
  };

  const requested = questions.map((question) => question.trim()).filter(Boolean);
  const answers: DirectoryQuestionAnswer[] = [];
  if (requested.length === 0) {
    if (model.questions.length > 0) {
      issues.push(`Ignored ${model.questions.length} question answer(s) that were not requested.`);
    }
  } else {
    const used = new Set<number>();
    for (const question of requested) {
      const matchIndex = model.questions.findIndex((candidate, candidateIndex) =>
        !used.has(candidateIndex) && normalizeQuestion(candidate.question) === normalizeQuestion(question)
      );
      if (matchIndex === -1) {
        throw new Error(`Directory report did not answer the question: ${question}`);
      }
      used.add(matchIndex);
      answers.push(verifyQuestion(question, model.questions[matchIndex]));
    }
    const ignored = model.questions.filter((_, index) => !used.has(index));
    if (ignored.length > 0) {
      issues.push(`Ignored ${ignored.length} unrequested question answer(s).`);
    }
  }

  const sections = Object.fromEntries(
    DIRECTORY_SECTION_KEYS.map((key) => {
      const section = model.sections[key];
      return [key, {
        summary: section.summary,
        findings: section.findings.map((finding) => verifyFinding(finding, key))
      }];
    })
  ) as Record<DirectorySectionKey, DirectorySection>;

  return {
    summary: model.summary,
    questions: answers,
    sections,
    verification: {
      evidenceTotal,
      evidenceVerified,
      rejectedEvidence,
      issues
    }
  };
}

export function evidenceCheckCommand(filePath: string, startLine: number, endLine: number): string {
  const quoted = `'${filePath.replaceAll("'", `'\\''`)}'`;
  return `nl -ba ${quoted} | sed -n '${startLine},${endLine}p'`;
}

async function scanDirectoryTarget(targetPath: string): Promise<RepositoryScan> {
  const resolved = path.resolve(targetPath);
  const stat = await fs.stat(resolved).catch(() => null);
  if (!stat) throw new Error(`Path does not exist: ${resolved}`);
  if (stat.isDirectory()) return scanRepository(resolved);
  if (stat.isFile()) return scanSingleFile(resolved);
  throw new Error(`Path is not a file or directory: ${resolved}`);
}

function buildFileInventory(files: ScannedFile[]): DirectoryFile[] {
  return [...files]
    .sort((left, right) => left.path.localeCompare(right.path, "en-US"))
    .map((file) => ({
      path: file.path,
      bytes: file.bytes,
      lines: countTextLines(file.content),
      estimatedTokens: file.estimatedTokens,
      category: file.category,
      sha256: file.sha256
    }));
}

function countTextLines(content: string): number {
  if (!content) return 0;
  const lines = content.split("\n");
  return content.endsWith("\n") ? lines.length - 1 : lines.length;
}

function matchQuote(
  lines: string[],
  startLine: number,
  endLine: number,
  rawQuote: string
): { startLine: number; endLine: number } | null {
  const quoteLines = normalizeQuotedLines(rawQuote);
  if (quoteLines.length === 0) return null;
  const candidate = lines.slice(startLine - 1, endLine);
  if (sameLines(candidate, quoteLines)) return { startLine, endLine };
  const searchLimit = Math.min(candidate.length, 2_000);
  for (let offset = 0; offset + quoteLines.length <= searchLimit; offset += 1) {
    if (sameLines(candidate.slice(offset, offset + quoteLines.length), quoteLines)) {
      return {
        startLine: startLine + offset,
        endLine: startLine + offset + quoteLines.length - 1
      };
    }
  }
  return null;
}

function normalizeQuotedLines(quote: string): string[] {
  const lines = quote
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.replace(/\r$/, "").replace(/[ \t]+$/u, ""));
  while (lines.length > 0 && lines[0] === "") lines.shift();
  while (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

function sameLines(left: string[], right: string[]): boolean {
  return left.length === right.length && left.every((line, index) =>
    line.replace(/\r$/, "").replace(/[ \t]+$/u, "") === right[index]
  );
}

function normalizeQuestion(value: string): string {
  return value.trim().replace(/\s+/g, " ").replace(/[?.!]+$/u, "").toLowerCase();
}

function normalizePath(value: string): string {
  return value.replaceAll("\\", "/").replace(/^\.\//, "");
}
