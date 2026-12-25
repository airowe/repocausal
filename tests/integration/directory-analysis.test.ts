import { afterEach, describe, expect, it, vi } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  analyzeDirectory,
  analyzeDirectoryWithSavant
} from "@/lib/analysis/directory-analysis";
import {
  DIRECTORY_PROMPT_VERSION,
  DIRECTORY_REPORT_SCHEMA_VERSION,
  DIRECTORY_SECTION_KEYS,
  DirectoryReportSchema,
  type ModelDirectoryReport
} from "@/lib/contracts";
import { FileAnalysisCache } from "@/lib/persistence/file-store";
import { scanSingleFile } from "@/lib/ingestion/scan-repository";

const tempDirs: string[] = [];
afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe("directory analysis", () => {
  it("produces a thorough verified report with every required section, questions and certainty labels", async () => {
    const { repo, cache } = await fixture();
    const progress: string[] = [];
    const result = await analyzeDirectory({
      directoryPath: repo,
      questions: ["how does caching work?"],
      authorizeRemoteAnalysis: true,
      cache,
      onProgress: (event) => progress.push(event.stage),
      savant: async () => ({
        report: modelReport(),
        usage: { inputTokens: 1_000, outputTokens: 500, reasoningTokens: 200, cachedTokens: 0 },
        latencyMs: 25,
        responseHashInput: "response-body",
        requestId: "resp_dir"
      })
    });

    expect(result.cacheHit).toBe(false);
    expect(progress).toEqual(expect.arrayContaining([
      "scan", "pack", "cache-check", "savant-request", "validate", "evidence", "cache-write", "complete"
    ]));
    const report = DirectoryReportSchema.parse(result.report);
    expect(Object.keys(report.sections)).toEqual([...DIRECTORY_SECTION_KEYS]);
    expect(report.provenance).toMatchObject({
      mode: "live",
      model: "subq-savant-1.4",
      promptVersion: DIRECTORY_PROMPT_VERSION,
      schemaVersion: DIRECTORY_REPORT_SCHEMA_VERSION,
      label: "Live subq-savant-1.4 directory report"
    });
    expect(report.provenance.cacheKey).toMatch(/^[a-f0-9]{64}$/);
    expect(report.provenance.responseHash).toMatch(/^[a-f0-9]{64}$/);
    expect(report.directory).toMatchObject({
      name: path.basename(repo),
      filesIncluded: 7,
      filesExcluded: 0,
      truncated: false
    });

    expect(report.files.map((file) => file.path)).toEqual([
      "config/app.yaml",
      "docs/adr-001-cache.md",
      "package.json",
      "README.md",
      "src/cache.test.ts",
      "src/cache.ts",
      "src/token.ts"
    ]);
    expect(report.files.every((file) => file.lines > 0 && file.sha256.length === 64)).toBe(true);

    expect(report.questions).toHaveLength(1);
    expect(report.questions[0].question).toBe("how does caching work?");
    expect(report.questions[0].certainty).toBe("confirmed");
    expect(report.questions[0].evidence).toHaveLength(2);
    expect(report.questions[0].evidence[0]).toMatchObject({
      filePath: "src/cache.ts",
      startLine: 3,
      endLine: 5,
      check: "nl -ba 'src/cache.ts' | sed -n '3,5p'",
      verified: true,
      quote: "export function getProfile(id: string): string | undefined {\n  return entries.get(id);\n}"
    });
    expect(report.questions[0].evidence[1]).toMatchObject({
      filePath: "README.md",
      startLine: 3,
      endLine: 3,
      verified: true,
      quote: "The service caches profile lookups for 60 seconds."
    });

    const architecture = report.sections.architecture.findings[0];
    expect(architecture.evidence[0]).toMatchObject({
      filePath: "docs/adr-001-cache.md",
      startLine: 3,
      endLine: 4,
      verified: true,
      quote: "Decision: cache profile lookups in process memory.\nConsequence: entries only expire when the process restarts."
    });
    const behavior = report.sections.behavior.findings;
    expect(behavior[0].certainty).toBe("confirmed");
    expect(behavior[0].evidence[0].quote).toContain("export function getProfile");
    expect(behavior[1].certainty).toBe("likely");
    expect(behavior[1].evidence.map((item) => item.filePath)).toEqual(["config/app.yaml", "src/cache.ts"]);

    expect(report.sections.data.findings[0].evidence).toHaveLength(2);
    expect(report.sections.quality.findings[0].evidence[0].quote).toContain('setProfile("u1", "ada@example.com")');
    expect(report.sections.security.findings[0].certainty).toBe("likely");
    expect(report.sections.documentation.findings[1].evidence[0].filePath).toBe("docs/adr-001-cache.md");
    expect(report.sections.dependencies.findings[0].evidence[0]).toMatchObject({
      filePath: "package.json",
      startLine: 1,
      endLine: 7
    });

    expect(report.verification.evidenceTotal).toBe(17);
    expect(report.verification.evidenceVerified).toBe(15);
    expect(report.verification.rejectedEvidence).toEqual([
      expect.objectContaining({
        filePath: "src/cache.ts",
        startLine: 3,
        endLine: 5,
        reason: expect.stringContaining("quote does not match")
      }),
      expect.objectContaining({
        filePath: "src/missing.ts",
        startLine: 1,
        endLine: 1,
        reason: expect.stringContaining("not present in the supplied context")
      })
    ]);

    const invalidQuality = report.sections.quality.findings[1];
    expect(invalidQuality.certainty).toBe("unverified");
    expect(invalidQuality.evidence).toEqual([]);
    const missingAuth = report.sections.security.findings.find((finding) => finding.id === "sec-3");
    expect(missingAuth).toMatchObject({
      certainty: "unverified",
      notFound: true
    });
    expect(missingAuth?.detail).toBe("Not found in repository: No authentication layer is present.");
    expect(report.sections.operations.findings[1].certainty).toBe("unverified");
    expect(report.sections.gaps.findings.every((finding) => finding.notFound)).toBe(true);
    expect(report.verification.issues).toEqual(expect.arrayContaining([
      expect.stringContaining('Finding "qual-2" in section "quality" was downgraded to unverified'),
      expect.stringContaining('Finding "sec-3" in section "security" was downgraded to unverified')
    ]));

    expect(JSON.stringify(result.report)).not.toContain("sk-1234567890abcdefghijklmnop");
    expect(result.sources["src/token.ts"]).toContain("[REDACTED]");
    expect(report.contextReceipt.manifestSha256).toMatch(/^[a-f0-9]{64}$/);
  });

  it("replays a cached directory report offline without calling Savant again", async () => {
    const { repo, cache } = await fixture();
    const savant = vi.fn(async () => ({
      report: modelReport(),
      usage: { inputTokens: 1_000, outputTokens: 500, reasoningTokens: 200, cachedTokens: 0 },
      latencyMs: 25,
      responseHashInput: "response-body",
      requestId: "resp_dir"
    }));
    const live = await analyzeDirectory({
      directoryPath: repo,
      questions: ["how does caching work?"],
      authorizeRemoteAnalysis: true,
      cache,
      savant
    });
    const replay = await analyzeDirectory({
      directoryPath: repo,
      questions: ["how does caching work?"],
      offline: true,
      cache,
      savant
    });
    expect(savant).toHaveBeenCalledTimes(1);
    expect(replay.cacheHit).toBe(true);
    expect(replay.report.id).toBe(live.report.id);
    expect(replay.report.provenance).toMatchObject({
      mode: "cached",
      label: "Cached directory report",
      responseHash: live.report.provenance.responseHash
    });
    expect(replay.report.questions[0].evidence).toHaveLength(2);
    expect(replay.report.verification.evidenceVerified).toBe(15);
  });

  it("does not replay one tenant's directory report to another tenant", async () => {
    const { repo, cache } = await fixture();
    const savant = vi.fn(async () => ({
      report: modelReport(),
      usage: { inputTokens: 1_000, outputTokens: 500, reasoningTokens: 200, cachedTokens: 0 },
      latencyMs: 25,
      responseHashInput: "response-body",
      requestId: "resp_dir"
    }));
    await analyzeDirectory({ directoryPath: repo, questions: ["how does caching work?"], authorizeRemoteAnalysis: true, cache, savant, tenant: "acme", useMemory: false });
    await expect(analyzeDirectory({ directoryPath: repo, questions: ["how does caching work?"], offline: true, cache, savant, tenant: "beta", useMemory: false })).rejects.toThrow("No cached directory report");
    expect(savant).toHaveBeenCalledTimes(1);
  });

  it("fails clearly on cache misses, missing authorization, unanswered questions and tampered cache", async () => {
    const { repo, cache } = await fixture();
    const savant = vi.fn(async () => ({
      report: modelReport(),
      usage: { inputTokens: 1_000, outputTokens: 500, reasoningTokens: 200, cachedTokens: 0 },
      latencyMs: 25,
      responseHashInput: "response-body",
      requestId: "resp_dir"
    }));
    await expect(analyzeDirectory({ directoryPath: repo, offline: true, cache, savant })).rejects.toThrow("No cached directory report matches");
    await expect(analyzeDirectory({ directoryPath: repo, cache, savant })).rejects.toThrow("explicit authorization");
    expect(savant).not.toHaveBeenCalled();

    await expect(analyzeDirectory({
      directoryPath: repo,
      questions: ["what does the scheduler do?"],
      authorizeRemoteAnalysis: true,
      cache,
      savant
    })).rejects.toThrow("did not answer the question");

    const live = await analyzeDirectory({
      directoryPath: repo,
      authorizeRemoteAnalysis: true,
      cache,
      savant
    });
    expect(live.report.questions).toEqual([]);
    const record = await cache.get(live.cacheKey);
    expect(record?.directoryReport).not.toBeNull();
    record!.responseHash = "f".repeat(64);
    await cache.set(record!);
    await expect(analyzeDirectory({ directoryPath: repo, offline: true, cache })).rejects.toThrow("Cached provenance does not match");
  });

  it("uses different cache entries for different questions and ignores unrequested answers", async () => {
    const { repo, cache } = await fixture();
    const savant = vi.fn(async () => ({
      report: modelReport(),
      usage: { inputTokens: 1_000, outputTokens: 500, reasoningTokens: 200, cachedTokens: 0 },
      latencyMs: 25,
      responseHashInput: "response-body",
      requestId: "resp_dir"
    }));
    const first = await analyzeDirectory({
      directoryPath: repo,
      authorizeRemoteAnalysis: true,
      cache,
      savant
    });
    expect(first.report.verification.issues).toEqual(expect.arrayContaining([
      "Ignored 1 question answer(s) that were not requested."
    ]));
    const second = await analyzeDirectory({
      directoryPath: repo,
      questions: ["how does caching work?"],
      authorizeRemoteAnalysis: true,
      cache,
      savant
    });
    expect(first.cacheKey).not.toBe(second.cacheKey);
    expect(savant).toHaveBeenCalledTimes(2);
  });

  it("scans a single file, redacts secrets and refuses secret-bearing paths", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-single-"));
    tempDirs.push(root);
    const target = path.join(root, "token.ts");
    await fs.writeFile(target, 'export const apiKey = "sk-1234567890abcdefghijklmnop";\n');
    const scan = await scanSingleFile(target);
    expect(scan.files).toHaveLength(1);
    expect(scan.files[0].path).toBe("token.ts");
    expect(scan.files[0].content).not.toContain("sk-1234567890abcdefghijklmnop");

    const savant = vi.fn(async () => ({
      report: singleFileReport(),
      usage: { inputTokens: 100, outputTokens: 50, reasoningTokens: 0, cachedTokens: 0 },
      latencyMs: 5,
      responseHashInput: "single-response",
      requestId: "resp_single"
    }));
    const result = await analyzeDirectory({
      directoryPath: target,
      authorizeRemoteAnalysis: true,
      cache: new FileAnalysisCache(path.join(root, "cache")),
      savant
    });
    expect(result.report.directory.name).toBe("token.ts");
    expect(result.report.files).toHaveLength(1);
    expect(result.report.sections.inventory.findings[0].evidence[0]).toMatchObject({
      filePath: scan.files[0].path,
      startLine: 1,
      endLine: 1,
      verified: true
    });
    expect(result.report.sections.inventory.findings[0].evidence[0].quote).not.toContain("sk-1234567890abcdefghijklmnop");

    await fs.writeFile(path.join(root, ".env"), "TOKEN=1\n");
    await expect(scanSingleFile(path.join(root, ".env"))).rejects.toThrow("secret-bearing path");
    await expect(scanSingleFile(path.join(root, "missing.ts"))).rejects.toThrow("does not exist");
  });

  it("refuses an empty directory before any model call", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-empty-"));
    tempDirs.push(root);
    const savant = vi.fn();
    await expect(analyzeDirectory({
      directoryPath: root,
      authorizeRemoteAnalysis: true,
      cache: new FileAnalysisCache(path.join(root, "cache")),
      savant
    })).rejects.toThrow("No eligible files found");
    expect(savant).not.toHaveBeenCalled();
  });

  it("rejects blank questions, non-file targets and secret-bearing single files, and redacts question text", async () => {
    const { repo, cache } = await fixture();
    const savant = vi.fn();
    await expect(analyzeDirectory({
      directoryPath: repo,
      questions: ["   "],
      authorizeRemoteAnalysis: true,
      cache,
      savant
    })).rejects.toThrow("--ask requires a non-empty question");
    await expect(analyzeDirectory({
      directoryPath: "/dev/null",
      authorizeRemoteAnalysis: true,
      cache,
      savant
    })).rejects.toThrow("not a file or directory");
    expect(savant).not.toHaveBeenCalled();

    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-secret-segment-"));
    tempDirs.push(root);
    await fs.mkdir(path.join(root, "secrets"), { recursive: true });
    const secretFile = path.join(root, "secrets", "config.ts");
    await fs.writeFile(secretFile, "export const token = 1;\n");
    await expect(scanSingleFile(secretFile)).rejects.toThrow("secret-bearing path");

    const seen: string[][] = [];
    const result = await analyzeDirectory({
      directoryPath: repo,
      questions: ["why is sk-1234567890abcdefghijklmnop cached?"],
      authorizeRemoteAnalysis: true,
      cache,
      savant: async (request) => {
        seen.push(request.questions);
        return {
          report: {
            ...modelReport(),
            questions: [{
              question: request.questions[0],
              answer: "The redacted value is stored in the Map.",
              certainty: "confirmed",
              evidence: [{ filePath: "src/cache.ts", startLine: 1, endLine: 1, quote: "const entries = new Map<string, string>();" }]
            }]
          },
          usage: { inputTokens: 100, outputTokens: 50, reasoningTokens: 0, cachedTokens: 0 },
          latencyMs: 5,
          responseHashInput: "redacted-question",
          requestId: "resp_question"
        };
      }
    });
    expect(seen).toEqual([["why is [REDACTED] cached?"]]);
    expect(result.report.questions[0].question).toBe("why is [REDACTED] cached?");
    expect(JSON.stringify(result.report)).not.toContain("sk-1234567890abcdefghijklmnop");
  });

  it("uses the configured analysis cache directory when no cache is injected", async () => {
    const { repo } = await fixture();
    const cacheDir = path.join(path.dirname(repo), "configured-cache");
    const previous = process.env.CAUSEHOUND_ANALYSIS_CACHE_DIR;
    process.env.CAUSEHOUND_ANALYSIS_CACHE_DIR = cacheDir;
    try {
      const live = await analyzeDirectory({
        directoryPath: repo,
        authorizeRemoteAnalysis: true,
        savant: async () => ({
          report: modelReport(),
          usage: { inputTokens: 100, outputTokens: 50, reasoningTokens: 0, cachedTokens: 0 },
          latencyMs: 5,
          responseHashInput: "configured-cache",
          requestId: "resp_cache"
        })
      });
      expect(live.cacheHit).toBe(false);
      const replay = await analyzeDirectory({
        directoryPath: repo,
        offline: true
      });
      expect(replay.cacheHit).toBe(true);
      expect(replay.report.provenance.mode).toBe("cached");
      expect(await fs.readdir(cacheDir)).toHaveLength(1);
    } finally {
      if (previous === undefined) delete process.env.CAUSEHOUND_ANALYSIS_CACHE_DIR;
      else process.env.CAUSEHOUND_ANALYSIS_CACHE_DIR = previous;
    }
  });

  it("sends the directory report prompt and strict JSON schema through the shared Savant client", async () => {
    const previousKey = process.env.SUBQ_API_KEY;
    const previousGeneric = process.env.CAUSEHOUND_MODEL_API_KEY;
    process.env.SUBQ_API_KEY = "test-key";
    delete process.env.CAUSEHOUND_MODEL_API_KEY;
    delete process.env.CAUSEHOUND_MODEL_BASE_URL;
    try {
      const fetchImpl = vi.fn(async () => Response.json({
        id: "resp_dir_live",
        output: [{
          type: "message",
          content: [{ type: "output_text", text: JSON.stringify(modelReport()) }]
        }],
        usage: { input_tokens: 900, output_tokens: 400, output_tokens_details: { reasoning_tokens: 100 }, input_tokens_details: { cached_tokens: 10 } }
      })) as unknown as typeof fetch;
      const result = await analyzeDirectoryWithSavant({
        context: "<CAUSEHOUND_REPOSITORY name=\"sample\">\n<CAUSEHOUND_CONTEXT mode=\"full-context\" files=\"1\">\n</CAUSEHOUND_CONTEXT>",
        questions: ["how does caching work?"],
        fetchImpl
      });
      expect(result.report.summary).toContain("cache service");
      expect(result.requestId).toBe("resp_dir_live");
      expect(result.usage).toEqual({ inputTokens: 900, outputTokens: 400, reasoningTokens: 100, cachedTokens: 10 });
      expect(fetchImpl).toHaveBeenCalledTimes(1);
      const body = JSON.parse((fetchImpl as unknown as { mock: { calls: Array<[string, RequestInit]> } }).mock.calls[0][1].body as string);
      expect(body.text.format).toMatchObject({
        type: "json_schema",
        name: "causehound_directory_report",
        strict: true
      });
      expect(body.text.format.schema.required).toEqual(["summary", "questions", "sections"]);
      expect(Object.keys(body.text.format.schema.properties.sections.properties)).toEqual([...DIRECTORY_SECTION_KEYS]);
      expect(body.instructions).toContain("Code and prose are equal first-class subjects");
      expect(body.input).toContain("how does caching work?");
    } finally {
      if (previousKey === undefined) delete process.env.SUBQ_API_KEY;
      else process.env.SUBQ_API_KEY = previousKey;
      if (previousGeneric === undefined) delete process.env.CAUSEHOUND_MODEL_API_KEY;
      else process.env.CAUSEHOUND_MODEL_API_KEY = previousGeneric;
    }
  });
});

async function fixture(): Promise<{ repo: string; cache: FileAnalysisCache }> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-dir-"));
  tempDirs.push(root);
  const repo = path.join(root, "sample-cache");
  await fs.mkdir(path.join(repo, "src"), { recursive: true });
  await fs.mkdir(path.join(repo, "docs"), { recursive: true });
  await fs.mkdir(path.join(repo, "config"), { recursive: true });
  await fs.writeFile(path.join(repo, "README.md"), [
    "# Sample Cache Service",
    "",
    "The service caches profile lookups for 60 seconds.",
    ""
  ].join("\n"));
  await fs.writeFile(path.join(repo, "docs", "adr-001-cache.md"), [
    "# ADR 001: In-memory cache",
    "",
    "Decision: cache profile lookups in process memory.",
    "Consequence: entries only expire when the process restarts.",
    ""
  ].join("\n"));
  await fs.writeFile(path.join(repo, "package.json"), [
    "{",
    '  "name": "sample-cache",',
    '  "version": "1.0.0",',
    '  "scripts": {',
    '    "test": "vitest run"',
    "  }",
    "}",
    ""
  ].join("\n"));
  await fs.writeFile(path.join(repo, "src", "cache.ts"), [
    "const entries = new Map<string, string>();",
    "",
    "export function getProfile(id: string): string | undefined {",
    "  return entries.get(id);",
    "}",
    "",
    "export function setProfile(id: string, value: string): void {",
    "  entries.set(id, value);",
    "}",
    ""
  ].join("\n"));
  await fs.writeFile(path.join(repo, "src", "cache.test.ts"), [
    'import { getProfile, setProfile } from "./cache";',
    "",
    'test("round-trips a profile", () => {',
    '  setProfile("u1", "ada@example.com");',
    '  expect(getProfile("u1")).toBe("ada@example.com");',
    "});",
    ""
  ].join("\n"));
  await fs.writeFile(path.join(repo, "config", "app.yaml"), [
    "server:",
    "  port: 3000",
    "cache:",
    "  ttlSeconds: 60",
    ""
  ].join("\n"));
  await fs.writeFile(path.join(repo, "src", "token.ts"), 'export const apiKey = "sk-1234567890abcdefghijklmnop";\n');
  return { repo, cache: new FileAnalysisCache(path.join(root, "cache")) };
}

function singleFileReport(): ModelDirectoryReport {
  return {
    summary: "A single TypeScript file exporting a redacted API key constant.",
    questions: [],
    sections: {
      ...emptySections(),
      inventory: {
        summary: "A single source file.",
        findings: [{
          id: "inv-1",
          title: "Exports a redacted key constant",
          detail: "The only line declares apiKey and the value is redacted before analysis.",
          certainty: "confirmed",
          notFound: false,
          howToCheck: "Open the file and read line 1.",
          evidence: [{
            filePath: "token.ts",
            startLine: 1,
            endLine: 1,
            quote: "export const apiKey = [REDACTED];"
          }]
        }]
      }
    }
  };
}

function modelReport(): ModelDirectoryReport {
  return {
    summary: "A small TypeScript cache service with in-memory storage, a Vitest test, a YAML config, a README and an ADR.",
    questions: [{
      question: "how does caching work?",
      answer: "Profiles are stored in an in-memory Map keyed by id. The README documents a 60-second cache, but the code never checks a TTL.",
      certainty: "confirmed",
      evidence: [
        {
          filePath: "src/cache.ts",
          startLine: 1,
          endLine: 9,
          quote: [
            "export function getProfile(id: string): string | undefined {",
            "  return entries.get(id);",
            "}"
          ].join("\n")
        },
        {
          filePath: "README.md",
          startLine: 3,
          endLine: 3,
          quote: "The service caches profile lookups for 60 seconds."
        }
      ]
    }],
    sections: {
      inventory: {
        summary: "Seven files: manifest, source, test, config, README, ADR and a token module.",
        findings: [{
          id: "inv-1",
          title: "Manifest declares sample-cache",
          detail: "package.json names the service sample-cache at version 1.0.0.",
          certainty: "confirmed",
          notFound: false,
          howToCheck: "cat package.json",
          evidence: [{
            filePath: "package.json",
            startLine: 1,
            endLine: 3,
            quote: '{\n  "name": "sample-cache",\n  "version": "1.0.0",'
          }]
        }]
      },
      architecture: {
        summary: "One in-memory module with no persistence layer.",
        findings: [{
          id: "arch-1",
          title: "Process-local Map holds cache state",
          detail: "The ADR records an in-memory design whose entries expire only on restart.",
          certainty: "confirmed",
          notFound: false,
          howToCheck: "Read docs/adr-001-cache.md",
          evidence: [{
            filePath: "docs/adr-001-cache.md",
            startLine: 3,
            endLine: 4,
            quote: "Decision: cache profile lookups in process memory.\nConsequence: entries only expire when the process restarts."
          }]
        }]
      },
      behavior: {
        summary: "Reads and writes go directly to the Map; TTL is configured but unused.",
        findings: [{
          id: "beh-1",
          title: "Profile reads and writes use one Map",
          detail: "getProfile and setProfile both operate on entries.",
          certainty: "confirmed",
          notFound: false,
          howToCheck: "Read src/cache.ts lines 3-9",
          evidence: [{
            filePath: "src/cache.ts",
            startLine: 3,
            endLine: 9,
            quote: [
              "export function getProfile(id: string): string | undefined {",
              "  return entries.get(id);",
              "}",
              "",
              "export function setProfile(id: string, value: string): void {",
              "  entries.set(id, value);",
              "}"
            ].join("\n")
          }]
        }, {
          id: "beh-2",
          title: "Configured TTL is never consulted",
          detail: "The config declares ttlSeconds but the cache implementation has no expiry check.",
          certainty: "likely",
          notFound: false,
          howToCheck: "Compare config/app.yaml with src/cache.ts",
          evidence: [{
            filePath: "config/app.yaml",
            startLine: 3,
            endLine: 4,
            quote: "cache:\n  ttlSeconds: 60"
          }, {
            filePath: "src/cache.ts",
            startLine: 1,
            endLine: 1,
            quote: "const entries = new Map<string, string>();"
          }]
        }]
      },
      data: {
        summary: "A single Map stores string values by id.",
        findings: [{
          id: "data-1",
          title: "Values are stored as strings",
          detail: "The Map is string-to-string and writes the raw value.",
          certainty: "confirmed",
          notFound: false,
          howToCheck: "Read src/cache.ts",
          evidence: [{
            filePath: "src/cache.ts",
            startLine: 1,
            endLine: 1,
            quote: "const entries = new Map<string, string>();"
          }, {
            filePath: "src/cache.ts",
            startLine: 7,
            endLine: 9,
            quote: "export function setProfile(id: string, value: string): void {\n  entries.set(id, value);\n}"
          }]
        }]
      },
      operations: {
        summary: "Vitest is the test command; no CI workflow is present.",
        findings: [{
          id: "ops-1",
          title: "Test script runs Vitest",
          detail: "package.json defines test as vitest run.",
          certainty: "confirmed",
          notFound: false,
          howToCheck: "pnpm test",
          evidence: [{
            filePath: "package.json",
            startLine: 4,
            endLine: 6,
            quote: '  "scripts": {\n    "test": "vitest run"\n  }'
          }]
        }, {
          id: "ops-2",
          title: "No CI configuration",
          detail: "No CI workflow files exist.",
          certainty: "confirmed",
          notFound: true,
          howToCheck: "find . -path '*/.github/workflows/*'",
          evidence: []
        }]
      },
      quality: {
        summary: "One happy-path test; an invalid citation is attempted here.",
        findings: [{
          id: "qual-1",
          title: "Only one happy-path test exists",
          detail: "The test round-trips a profile and checks no edge cases.",
          certainty: "confirmed",
          notFound: false,
          howToCheck: "Read src/cache.test.ts",
          evidence: [{
            filePath: "src/cache.test.ts",
            startLine: 3,
            endLine: 6,
            quote: [
              'test("round-trips a profile", () => {',
              '  setProfile("u1", "ada@example.com");',
              '  expect(getProfile("u1")).toBe("ada@example.com");',
              "});"
            ].join("\n")
          }]
        }, {
          id: "qual-2",
          title: "Cache increments returned values",
          detail: "This claim is deliberately backed by an inexact quote.",
          certainty: "confirmed",
          notFound: false,
          howToCheck: "Read src/cache.ts",
          evidence: [{
            filePath: "src/cache.ts",
            startLine: 3,
            endLine: 5,
            quote: "export function getProfile(id: string): string | undefined {\n  return entries.get(id) + 1;\n}"
          }]
        }]
      },
      security: {
        summary: "Raw email strings are cached in memory; authentication is absent.",
        findings: [{
          id: "sec-1",
          title: "Email values are cached in memory",
          detail: "The test stores an email address as a raw cache value.",
          certainty: "likely",
          notFound: false,
          howToCheck: "Read src/cache.test.ts line 4",
          evidence: [{
            filePath: "src/cache.test.ts",
            startLine: 4,
            endLine: 4,
            quote: '  setProfile("u1", "ada@example.com");'
          }]
        }, {
          id: "sec-2",
          title: "Missing citation file",
          detail: "This evidence points at a file that is not in the supplied context.",
          certainty: "confirmed",
          notFound: false,
          howToCheck: "Check for src/missing.ts",
          evidence: [{
            filePath: "src/missing.ts",
            startLine: 1,
            endLine: 1,
            quote: "export {};"
          }]
        }, {
          id: "sec-3",
          title: "No authentication layer",
          detail: "No authentication layer is present.",
          certainty: "confirmed",
          notFound: true,
          howToCheck: "rg -n 'auth|session' src",
          evidence: []
        }]
      },
      documentation: {
        summary: "README and ADR describe intent and one known limitation.",
        findings: [{
          id: "doc-1",
          title: "README promises a 60-second cache",
          detail: "The README states the cache lasts 60 seconds.",
          certainty: "confirmed",
          notFound: false,
          howToCheck: "Read README.md",
          evidence: [{
            filePath: "README.md",
            startLine: 3,
            endLine: 3,
            quote: "The service caches profile lookups for 60 seconds."
          }]
        }, {
          id: "doc-2",
          title: "ADR documents restart-only expiry",
          detail: "The ADR notes that entries expire only on process restart.",
          certainty: "confirmed",
          notFound: false,
          howToCheck: "Read docs/adr-001-cache.md",
          evidence: [{
            filePath: "docs/adr-001-cache.md",
            startLine: 3,
            endLine: 4,
            quote: "Decision: cache profile lookups in process memory.\nConsequence: entries only expire when the process restarts."
          }]
        }]
      },
      dependencies: {
        summary: "The manifest declares no dependencies field.",
        findings: [{
          id: "dep-1",
          title: "No dependencies declared",
          detail: "package.json has only name, version and scripts.",
          certainty: "likely",
          notFound: false,
          howToCheck: "cat package.json",
          evidence: [{
            filePath: "package.json",
            startLine: 1,
            endLine: 7,
            quote: [
              "{",
              '  "name": "sample-cache",',
              '  "version": "1.0.0",',
              '  "scripts": {',
              '    "test": "vitest run"',
              "  }",
              "}"
            ].join("\n")
          }]
        }]
      },
      gaps: {
        summary: "TTL enforcement and CI configuration are absent.",
        findings: [{
          id: "gap-1",
          title: "No TTL enforcement",
          detail: "TTL enforcement was not found; config declares 60 seconds.",
          certainty: "confirmed",
          notFound: true,
          howToCheck: "rg -n 'ttl|expire' src",
          evidence: []
        }, {
          id: "gap-2",
          title: "No CI configuration",
          detail: "Not found in repository: no CI workflow files were found.",
          certainty: "unverified",
          notFound: true,
          howToCheck: "find . -path '*/.github/workflows/*'",
          evidence: []
        }]
      }
    }
  };
}

function emptySections(): ModelDirectoryReport["sections"] {
  return Object.fromEntries(DIRECTORY_SECTION_KEYS.map((key) => [key, { summary: "Nothing reported.", findings: [] }])) as unknown as ModelDirectoryReport["sections"];
}
