import { promises as fs } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import type { VerificationResult } from "@/lib/contracts";
import { reviewedRepairs, reviewedAlternatives } from "@/lib/benchmark/reviewed-snapshots";
import { isSafeRelativePath, parseDiffPaths } from "./verify-analysis";

export interface VerifyPatchOptions {
  repositoryPath: string;
  diff: string;
  testCommand?: string | null;
  timeoutMs?: number;
}

const execute = promisify(execFile);
export const BENCHMARK_TEST_COMMAND = 'pnpm exec vitest run --config "$PWD/vitest.benchmark.config.ts" --root {repo} --reporter=dot';
const excluded = new Set([".git", "node_modules", ".next", "dist", "coverage", ".causehound"]);
const hash = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");

export function verifyChildEnvironment(scratch: string): NodeJS.ProcessEnv {
  return {
    NODE_ENV: "test",
    PATH: "/usr/bin:/bin",
    HOME: scratch,
    TMPDIR: scratch,
    TZ: "America/New_York",
    GIT_CONFIG_NOSYSTEM: "1",
    ELECTRON_RUN_AS_NODE: "1"
  };
}

async function resolveBenchmarkRuntimeRoot(): Promise<string> {
  let current = path.dirname(fileURLToPath(import.meta.url));
  while (true) {
    try {
      await Promise.all([
        fs.access(path.join(current, "vitest.benchmark.config.ts")),
        fs.access(path.join(current, "node_modules", "vitest", "vitest.mjs"))
      ]);
      return current;
    } catch {
      // Keep walking toward the Causehound installation root.
    }
    const parent = path.dirname(current);
    if (parent === current) throw new Error("Causehound benchmark runtime files were not found");
    current = parent;
  }
}

// Hash every regular file and its path. A recognized test name alone would
// allow a modified import, config or dependency to execute arbitrary code.
async function snapshot(root: string) {
  const entries: [string, string][] = [];
  for (const entry of await fs.readdir(root, { recursive: true, withFileTypes: true })) {
    if (entry.isDirectory()) continue;
    if (!entry.isFile()) throw new Error("Unsupported file type in checkout");
    const file = path.join(entry.parentPath, entry.name);
    entries.push([path.relative(root, file).split(path.sep).join("/"), hash(await fs.readFile(file))]);
  }
  entries.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  return hash(JSON.stringify(entries));
}

export async function verifyPatch(options: VerifyPatchOptions): Promise<VerificationResult> {
  const startedAt = Date.now();
  const scratch = await fs.mkdtemp(path.join(tmpdir(), "causehound-"));
  const checkout = path.join(scratch, "repo");
  const original = path.join(scratch, "original");
  const env = verifyChildEnvironment(scratch);
  const result = (fields: Partial<VerificationResult>): VerificationResult => ({
    status: "patch-invalid", patchApplied: false, testsRun: false, command: null,
    exitCode: null, failingBefore: null, passingAfter: null, stdout: "", stderr: "",
    durationMs: Date.now() - startedAt, isolatedPath: path.basename(scratch),
    checkedAt: new Date().toISOString(), ...fields
  });
  try {
    const paths = parseDiffPaths(options.diff);
    if (!paths.length || paths.some((name) => !isSafeRelativePath(name))) {
      return result({ stderr: "Missing or unsafe patch paths." });
    }
    const root = await fs.realpath(options.repositoryPath);
    await fs.cp(root, checkout, {
      recursive: true,
      filter: async (source) => {
        if (source === scratch || excluded.has(path.basename(source))) return false;
        const stat = await fs.lstat(source);
        return stat.isDirectory() || stat.isFile();
      }
    });
    const originalDigest = options.testCommand === BENCHMARK_TEST_COMMAND ? await snapshot(checkout) : "";
    const expected = reviewedRepairs.get(originalDigest);
    if (expected) await fs.cp(checkout, original, { recursive: true });

    const proposal = path.join(scratch, "proposal.patch");
    await fs.writeFile(proposal, options.diff.endsWith("\n") ? options.diff : options.diff + "\n");
    // Outside the user's Git worktree. Git enforces path containment, refuses
    // symlink traversal, and applies the whole diff atomically without hooks.
    await execute("git", ["apply", "--no-index", "--recount", proposal], {
      cwd: checkout, env: { ...env, GIT_CEILING_DIRECTORIES: scratch }, timeout: 30_000, maxBuffer: 24_000
    });
    if (!expected || ![expected, ...reviewedAlternatives.get(originalDigest) ?? []].includes(await snapshot(checkout))) {
      return result({
        status: "not-run", patchApplied: true,
        stdout: "Patch applied in a disposable checkout.",
        stderr: options.testCommand ? "Test execution restricted to reviewed benchmark snapshots and the fixed Vitest command." : ""
      });
    }

    let runtimeRoot: string;
    try {
      runtimeRoot = await resolveBenchmarkRuntimeRoot();
    } catch {
      return result({
        status: "not-run", patchApplied: true,
        stdout: "Patch applied in a disposable checkout.",
        stderr: "Benchmark test runtime files were not found in this installation."
      });
    }
    // Make the project runner available only after both snapshot checks.
    await fs.symlink(path.join(runtimeRoot, "node_modules"), path.join(scratch, "node_modules"), "dir");
    const test = async (repo: string) => {
      try {
        const output = await execute(process.execPath, [
          path.join(runtimeRoot, "node_modules/vitest/vitest.mjs"), "run", "--config", path.join(runtimeRoot, "vitest.benchmark.config.ts"),
          "--root", repo, "--reporter=json", "--outputFile", path.join(repo, "result.json")
        ], { cwd: scratch, env, encoding: "utf8", timeout: options.timeoutMs ?? 120_000, maxBuffer: 256_000 });
        return { code: 0, ...output };
      } catch (error) {
        const failure = error as { code?: number; stdout?: string; stderr?: string };
        return { code: typeof failure.code === "number" ? failure.code : 127, stdout: failure.stdout ?? "", stderr: failure.stderr ?? "" };
      }
    };
    const before = await test(original);
    const after = await test(checkout);
    const counts = async (repo: string) => {
      try { return JSON.parse(await fs.readFile(path.join(repo, "result.json"), "utf8")); } catch { return null; }
    };
    const failingBefore = before.code === 1 && (await counts(original))?.numFailedTests > 0;
    const passingAfter = after.code === 0 && (await counts(checkout))?.numPassedTests > 0;
    return result({
      status: failingBefore && passingAfter ? "passed" : "failed", patchApplied: true, testsRun: true,
      command: "node node_modules/vitest/vitest.mjs run --config vitest.benchmark.config.ts --root {repo} --reporter=json --outputFile {repo}/result.json", exitCode: after.code, failingBefore, passingAfter,
      stdout: `Regression failed before: ${failingBefore}. Passed after: ${passingAfter}.`,
      stderr: [before.stderr, after.stderr].join("\n").trim().replaceAll(scratch, "<scratch>").slice(0, 24_000)
    });
  } catch {
    return result({ stderr: "Could not prepare the checkout or apply this diff safely." });
  } finally {
    await fs.rm(scratch, { recursive: true, force: true });
  }
}
