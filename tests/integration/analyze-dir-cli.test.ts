import { afterEach, describe, expect, it } from "vitest";
import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { analyzeDirectory } from "@/lib/analysis/directory-analysis";
import {
  DIRECTORY_SECTION_KEYS,
  DirectoryReportSchema,
  type ModelDirectoryReport
} from "@/lib/contracts";
import { FileAnalysisCache } from "@/lib/persistence/file-store";

const execute = promisify(execFile);
const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function tempDir(prefix: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

async function cli(args: string[], env: Record<string, string | undefined>): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  const root = process.cwd();
  const merged: NodeJS.ProcessEnv = { ...process.env, ...env };
  delete merged.SUBQ_API_KEY;
  delete merged.CAUSEHOUND_MODEL_API_KEY;
  delete merged.CAUSEHOUND_POSTGRES_URL;
  try {
    const { stdout, stderr } = await execute(
      process.execPath,
      [path.join(root, "node_modules/tsx/dist/cli.mjs"), "scripts/cli.ts", "analyze-dir", ...args],
      { cwd: root, env: merged, timeout: 60_000 }
    );
    return { stdout, stderr, exitCode: 0 };
  } catch (error) {
    const failure = error as { stdout?: string; stderr?: string; code?: number };
    return { stdout: failure.stdout ?? "", stderr: failure.stderr ?? "", exitCode: failure.code ?? 1 };
  }
}

describe("huse analyze-dir CLI", () => {
  it("prints a machine-readable cached report, brief text and an --out file", async () => {
    const root = await tempDir("causehound-cli-dir-");
    const repo = path.join(root, "sample");
    const cacheDir = path.join(root, "cache");
    await fs.mkdir(path.join(repo, "src"), { recursive: true });
    await fs.writeFile(path.join(repo, "README.md"), "# Sample\n\nCaches profiles for 60 seconds.\n");
    await fs.writeFile(path.join(repo, "src", "cache.ts"), [
      "const entries = new Map<string, string>();",
      "export function getProfile(id: string) {",
      "  return entries.get(id);",
      "}",
      ""
    ].join("\n"));
    await analyzeDirectory({
      directoryPath: repo,
      questions: ["how does caching work?"],
      authorizeRemoteAnalysis: true,
      cache: new FileAnalysisCache(cacheDir),
      savant: async () => ({
        report: cliModelReport(),
        usage: { inputTokens: 100, outputTokens: 50, reasoningTokens: 0, cachedTokens: 0 },
        latencyMs: 8,
        responseHashInput: "cli-response",
        requestId: "resp_cli"
      })
    });
    const env = { CAUSEHOUND_ANALYSIS_CACHE_DIR: cacheDir };

    const jsonRun = await cli([repo, "--ask", "how does caching work?", "--offline", "--json"], env);
    expect(jsonRun.exitCode).toBe(0);
    expect(jsonRun.stderr).toBe("");
    const report = DirectoryReportSchema.parse(JSON.parse(jsonRun.stdout));
    expect(report.provenance.mode).toBe("cached");
    expect(report.provenance.label).toBe("Cached directory report");
    expect(Object.keys(report.sections)).toEqual([...DIRECTORY_SECTION_KEYS]);
    expect(report.questions[0]).toMatchObject({
      question: "how does caching work?",
      certainty: "confirmed"
    });
    expect(report.files.map((file) => file.path)).toEqual(["README.md", "src/cache.ts"]);

    const outFile = path.join(root, "out", "report.json");
    const textRun = await cli([repo, "--ask", "how does caching work?", "--offline", "--out", outFile], env);
    expect(textRun.exitCode).toBe(0);
    expect(textRun.stdout).toContain("Causehound directory report");
    expect(textRun.stdout).toContain("Answer [CONFIRMED]:");
    expect(textRun.stdout).toContain("src/cache.ts:1-4 (verified)");
    expect(textRun.stdout).toContain("1 │ const entries = new Map<string, string>();");
    expect(textRun.stdout).toContain("Inventory files (2)");
    expect(JSON.parse(await fs.readFile(outFile, "utf8"))).toEqual(report);

    const briefRun = await cli([repo, "--ask", "how does caching work?", "--offline", "--brief"], env);
    expect(briefRun.exitCode).toBe(0);
    expect(briefRun.stdout).toContain("Causehound directory report (brief)");
    expect(briefRun.stdout).toContain("- Q: how does caching work?");
    expect(briefRun.stdout).not.toContain("Inventory files (");
    expect(briefRun.stdout.length).toBeLessThan(textRun.stdout.length);
  }, 30_000);

  it("fails clearly when no cached report exists and no live analysis was authorized", async () => {
    const root = await tempDir("causehound-cli-dir-miss-");
    const repo = path.join(root, "sample");
    const cacheDir = path.join(root, "empty-cache");
    await fs.mkdir(repo, { recursive: true });
    await fs.writeFile(path.join(repo, "README.md"), "# Sample\n");
    const offline = await cli([repo, "--offline"], { CAUSEHOUND_ANALYSIS_CACHE_DIR: cacheDir });
    expect(offline.exitCode).toBe(1);
    expect(offline.stderr).toContain("No cached directory report matches");

    const unauthorized = await cli([repo], { CAUSEHOUND_ANALYSIS_CACHE_DIR: cacheDir });
    expect(unauthorized.exitCode).toBe(1);
    expect(unauthorized.stderr).toContain("explicit authorization");
    expect(await fs.readdir(cacheDir).catch(() => [])).toEqual([]);
  }, 30_000);

  it("documents the command and its options in --help", async () => {
    const root = process.cwd();
    const { stdout } = await execute(
      process.execPath,
      [path.join(root, "node_modules/tsx/dist/cli.mjs"), "scripts/cli.ts", "analyze-dir", "--help"],
      { cwd: root, timeout: 30_000 }
    );
    expect(stdout).toContain("Usage: huse analyze-dir [options] <dir>");
    expect(stdout).toContain("--ask <question>");
    expect(stdout).toContain("--json");
    expect(stdout).toContain("--brief");
    expect(stdout).toContain("--out <file>");
    expect(stdout).toContain("--offline");
    expect(stdout).toContain("--authorize");
  }, 30_000);
});

function cliModelReport(): ModelDirectoryReport {
  const sections = Object.fromEntries(
    DIRECTORY_SECTION_KEYS.map((key) => [key, { summary: `Checked ${key}; nothing else found.`, findings: [] }])
  ) as unknown as ModelDirectoryReport["sections"];
  sections.inventory = {
    summary: "A README and one TypeScript cache module.",
    findings: [{
      id: "inv-1",
      title: "Two files",
      detail: "The directory contains a README and a cache module.",
      certainty: "confirmed",
      notFound: false,
      howToCheck: "ls -R",
      evidence: [{
        filePath: "src/cache.ts",
        startLine: 1,
        endLine: 4,
        quote: [
          "const entries = new Map<string, string>();",
          "export function getProfile(id: string) {",
          "  return entries.get(id);",
          "}"
        ].join("\n")
      }]
    }]
  };
  sections.documentation = {
    summary: "The README documents a 60-second cache.",
    findings: [{
      id: "doc-1",
      title: "README documents the TTL",
      detail: "The README says profiles are cached for 60 seconds.",
      certainty: "confirmed",
      notFound: false,
      howToCheck: "cat README.md",
      evidence: [{
        filePath: "README.md",
        startLine: 3,
        endLine: 3,
        quote: "Caches profiles for 60 seconds."
      }]
    }]
  };
  return {
    summary: "A tiny in-memory cache.",
    questions: [{
      question: "how does caching work?",
      answer: "Profiles are stored in an in-memory Map and returned with getProfile.",
      certainty: "confirmed",
      evidence: [{
        filePath: "src/cache.ts",
        startLine: 1,
        endLine: 4,
        quote: [
          "const entries = new Map<string, string>();",
          "export function getProfile(id: string) {",
          "  return entries.get(id);",
          "}"
        ].join("\n")
      }]
    }],
    sections
  };
}
