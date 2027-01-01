import { promises as fs } from "node:fs";
import path from "node:path";
import { execFile, spawn } from "node:child_process";
import os from "node:os";
import { promisify } from "node:util";
import { randomBytes } from "node:crypto";
import { sha256, stableStringify } from "@/lib/hash";
import { looksLikeSecretPath, redactSecrets } from "@/lib/ingestion/redact";
import { isSafeRelativePath, isTestPatchPath, parseDiffPaths } from "@/lib/analysis/verify-analysis";
import { storageSettings } from "@/lib/runtime/settings";

const execute = promisify(execFile);

export interface EnvironmentEvidence {
  phase: "before" | "after" | "full-suite";
  command: string;
  passed: boolean;
  exitCode: number;
  stdout: string;
  stderr: string;
  durationMs: number;
  recordedAt: string;
}

export type CommandEvidence = Omit<EnvironmentEvidence, "phase">;

export interface TestEnvironmentRecord {
  id: string;
  createdAt: string;
  sourceRepository: string;
  checkoutPath: string;
  repositoryHash: string;
  patchHash: string | null;
  testCommand: string;
  /** True only when a non-empty test patch was applied before the red run. */
  testPatchApplied?: boolean;
  status: "created" | "running" | "verified" | "failed";
  /** The setup command's result. It is never red/green evidence. */
  setup?: CommandEvidence;
  evidence: EnvironmentEvidence[];
  hint?: string;
}

export class EnvironmentSetupError extends Error {
  constructor(readonly environmentId: string, setup: CommandEvidence) {
    // Package managers split the reason between both streams.
    const output = [setup.stdout, setup.stderr].map((text) => text.trim().slice(-1_000)).filter(Boolean).join("\n");
    super(`Setup command failed (exit ${setup.exitCode})${output ? `: ${output}` : ""}`);
    this.name = "EnvironmentSetupError";
  }
}

const TEST_TIMEOUT_MS = 120_000;
export const SETUP_TIMEOUT_MS = 600_000;

export interface SetupOptions {
  /** Trusted command that runs once in the checkout before the baseline, such as a dependency install. */
  setupCommand?: string;
  setupTimeoutMs?: number;
  signal?: AbortSignal;
}

export class TestEnvironmentManager {
  constructor(private readonly root = storageSettings().environmentDir) {}

  async baseline(input: { repositoryPath: string; testCommand: string; timeoutMs?: number } & SetupOptions): Promise<TestEnvironmentRecord> {
    const repository = await fs.realpath(input.repositoryPath);
    if (!input.testCommand.trim()) throw new Error("A trusted test command is required");
    throwIfAborted(input.signal);
    await fs.mkdir(this.root, { recursive: true, mode: 0o700 });
    const id = `${new Date().toISOString().replace(/[:.]/g, "-")}-${randomBytes(3).toString("hex")}`;
    const environmentRoot = path.join(this.root, id);
    const checkout = path.join(environmentRoot, "repo");
    await fs.mkdir(environmentRoot, { recursive: true, mode: 0o700 });
    await copyRepository(repository, checkout, environmentRoot, repository, checkout);
    const record: TestEnvironmentRecord = {
      id,
      createdAt: new Date().toISOString(),
      sourceRepository: repository,
      checkoutPath: checkout,
      repositoryHash: await hashTree(checkout),
      patchHash: null,
      testCommand: input.testCommand,
      status: "running",
      evidence: []
    };
    await this.write(record);
    await this.runSetup(record, checkout, environmentRoot, input);
    const before = await runCommand(input.testCommand, checkout, environmentRoot, input.timeoutMs ?? TEST_TIMEOUT_MS, input.signal);
    record.evidence.push({ phase: "before", ...before });
    record.status = isTestFailure(before) ? "failed" : before.passed ? "created" : "failed";
    await this.write(record);
    return record;
  }

  async redGreen(input: { repositoryPath: string; patch: string; testCommand: string; timeoutMs?: number } & SetupOptions): Promise<TestEnvironmentRecord> {
    return this.proveRepair({
      repositoryPath: input.repositoryPath,
      sourcePatch: input.patch,
      testCommand: input.testCommand,
      timeoutMs: input.timeoutMs,
      setupCommand: input.setupCommand,
      setupTimeoutMs: input.setupTimeoutMs
    });
  }

  async proveRepair(input: {
    repositoryPath: string;
    testPatch?: string;
    sourcePatch: string;
    testCommand: string;
    fullTestCommand?: string;
    timeoutMs?: number;
  } & SetupOptions): Promise<TestEnvironmentRecord> {
    const repository = await fs.realpath(input.repositoryPath);
    assertSafePatch(input.sourcePatch, "Patch");
    if (input.testPatch?.trim()) assertSafePatch(input.testPatch, "Test patch");
    if (!input.testCommand.trim()) throw new Error("A trusted test command is required");
    throwIfAborted(input.signal);
    await fs.mkdir(this.root, { recursive: true, mode: 0o700 });
    const id = `${new Date().toISOString().replace(/[:.]/g, "-")}-${randomBytes(3).toString("hex")}`;
    const environmentRoot = path.join(this.root, id);
    const checkout = path.join(environmentRoot, "repo");
    await fs.mkdir(environmentRoot, { recursive: true, mode: 0o700 });
    await copyRepository(repository, checkout, environmentRoot, repository, checkout);
    const repositoryHash = await hashTree(checkout);
    const combinedPatch = [input.testPatch?.trim(), input.sourcePatch.trim()].filter(Boolean).join("\n");
    const record: TestEnvironmentRecord = {
      id,
      createdAt: new Date().toISOString(),
      sourceRepository: repository,
      checkoutPath: checkout,
      repositoryHash,
      patchHash: sha256(combinedPatch),
      testCommand: input.testCommand,
      testPatchApplied: false,
      status: "created",
      evidence: []
    };
    await this.write(record);
    record.status = "running";
    await this.write(record);

    await this.runSetup(record, checkout, environmentRoot, input);

    if (input.testPatch?.trim()) {
      await applyPatch(checkout, environmentRoot, input.testPatch, record, () => this.write(record));
      record.testPatchApplied = true;
      await this.write(record);
    }

    const before = await runCommand(input.testCommand, checkout, environmentRoot, input.timeoutMs ?? TEST_TIMEOUT_MS, input.signal);
    record.evidence.push({ phase: "before", ...before });
    await this.write(record);

    await applyPatch(checkout, environmentRoot, input.sourcePatch, record, () => this.write(record));

    const after = await runCommand(input.testCommand, checkout, environmentRoot, input.timeoutMs ?? TEST_TIMEOUT_MS, input.signal);
    record.evidence.push({ phase: "after", ...after });
    let fullPassed = true;
    if (input.fullTestCommand?.trim()) {
      const full = await runCommand(input.fullTestCommand, checkout, environmentRoot, input.timeoutMs ?? TEST_TIMEOUT_MS, input.signal);
      record.evidence.push({ phase: "full-suite", ...full });
      fullPassed = full.passed;
    }
    record.status = isTestFailure(before) && after.passed && fullPassed ? "verified" : "failed";
    if (!after.passed && !record.setup && await lacksDependencies(checkout)) {
      record.hint = "The checkout has no node_modules, so the test command may not have run. Install dependencies with --setup-command.";
    }
    await this.write(record);
    return record;
  }

  async list(): Promise<TestEnvironmentRecord[]> {
    const entries = await fs.readdir(this.root).catch(() => [] as string[]);
    const records: TestEnvironmentRecord[] = [];
    for (const entry of entries) {
      const record = await this.get(entry).catch(() => null);
      if (record) records.push(record);
    }
    return records.sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  }

  async get(id: string): Promise<TestEnvironmentRecord | null> {
    if (!/^[0-9TZ\-]+-[a-f0-9]{6}$/.test(id)) return null;
    try {
      return JSON.parse(await fs.readFile(path.join(this.root, id, "metadata.json"), "utf8")) as TestEnvironmentRecord;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }

  async destroy(id: string): Promise<boolean> {
    if (!/^[0-9TZ\-]+-[a-f0-9]{6}$/.test(id)) return false;
    const target = path.join(this.root, id);
    if (!(await exists(target))) return false;
    await fs.rm(target, { recursive: true, force: true, maxRetries: 3 });
    return true;
  }

  private async runSetup(record: TestEnvironmentRecord, checkout: string, environmentRoot: string, input: SetupOptions): Promise<void> {
    if (!input.setupCommand?.trim()) return;
    record.setup = await runCommand(input.setupCommand, checkout, environmentRoot, input.setupTimeoutMs ?? SETUP_TIMEOUT_MS, input.signal);
    if (!record.setup.passed) {
      record.status = "failed";
      await this.write(record);
      throw new EnvironmentSetupError(record.id, record.setup);
    }
    await this.write(record);
  }

  private async write(record: TestEnvironmentRecord): Promise<void> {
    const dir = path.join(this.root, record.id);
    await fs.mkdir(dir, { recursive: true, mode: 0o700 });
    const target = path.join(dir, "metadata.json");
    const temp = `${target}.${process.pid}.tmp`;
    await fs.writeFile(temp, `${JSON.stringify(record, null, 2)}\n`, { mode: 0o600 });
    await fs.rename(temp, target);
  }
}

function assertSafePatch(patch: string, label: string): void {
  const diffPaths = parseDiffPaths(patch);
  if (!diffPaths.length || diffPaths.some((item) => !isSafeRelativePath(item))) throw new Error(`${label} has missing or unsafe paths`);
  if (label === "Test patch" && diffPaths.some((item) => !isTestPatchPath(item))) throw new Error("Test patch may touch only test files");
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new Error("Analysis canceled");
}

async function applyPatch(
  checkout: string,
  environmentRoot: string,
  patch: string,
  record: TestEnvironmentRecord,
  persist: () => Promise<void>
): Promise<void> {
  const patchFile = path.join(environmentRoot, `${record.evidence.length}-candidate.patch`);
  await fs.writeFile(patchFile, patch.endsWith("\n") ? patch : `${patch}\n`, { mode: 0o600 });
  await execute("git", ["apply", "--no-index", "--recount", patchFile], {
    cwd: checkout,
    timeout: 30_000,
    // Inside an enclosing worktree, git apply silently skips paths outside its prefix.
    env: restrictedEnv(environmentRoot)
  }).catch(async (error: { stderr?: string }) => {
    record.status = "failed";
    await persist();
    throw new Error(`Patch does not apply: ${truncate(error.stderr?.trim() || "git apply failed")}`);
  });
}

const COMMAND_DID_NOT_RUN = new Set([124, 126, 127, 134, 137, 139]);

/** False for a pass and for exit codes that mean the command crashed, timed out or never started. */
export function isTestFailure(result: { passed: boolean; exitCode: number }): boolean {
  return !result.passed && !COMMAND_DID_NOT_RUN.has(result.exitCode);
}

function runCommand(command: string, cwd: string, environmentRoot: string, timeoutMs: number, signal?: AbortSignal): Promise<CommandEvidence> {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    throwIfAborted(signal);
    // A process group of its own, so that a timeout also stops what the command started.
    const child = spawn("/bin/sh", ["-c", command], { cwd, env: restrictedEnv(environmentRoot), detached: true, stdio: ["ignore", "pipe", "pipe"] });
    const killGroup = () => {
      try { if (child.pid) process.kill(-child.pid, "SIGKILL"); } catch { /* already gone */ }
    };
    const onAbort = () => {
      killGroup();
      child.stdout.destroy();
      child.stderr.destroy();
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    // Ctrl+C no longer reaches the command, because it left this process group.
    const onSignal = (signal: NodeJS.Signals) => {
      killGroup();
      if (process.listenerCount(signal) === 0) process.kill(process.pid, signal);
    };
    process.once("SIGINT", onSignal).once("SIGTERM", onSignal);

    const stdout = captureOutput(child.stdout);
    const stderr = captureOutput(child.stderr);
    let timedOut = false;
    let startError = "";
    const timer = setTimeout(() => {
      timedOut = true;
      killGroup();
      // A process that left the group can hold the pipes open.
      child.stdout.destroy();
      child.stderr.destroy();
    }, timeoutMs);
    child.on("error", (error) => { startError = error.message; });
    child.on("close", (code, closeSignal) => {
      clearTimeout(timer);
      process.off("SIGINT", onSignal).off("SIGTERM", onSignal);
      signal?.removeEventListener("abort", onAbort);
      if (signal?.aborted) {
        reject(new Error("Analysis canceled"));
        return;
      }
      const exitCode = timedOut ? 124 : startError ? 127 : code ?? 128 + (closeSignal ? os.constants.signals[closeSignal] : 0);
      resolve({ command, passed: exitCode === 0, exitCode, stdout: stdout(), stderr: startError || stderr(), durationMs: Date.now() - started, recordedAt: new Date().toISOString() });
    });
  });
}

const OUTPUT_LIMIT = 24_000;

/** Keeps the start and the end of a long output, because the reason for a failure is usually last. */
function captureOutput(stream: NodeJS.ReadableStream): () => string {
  let head = "";
  let tail = "";
  let length = 0;
  stream.setEncoding("utf8");
  stream.on("data", (chunk: string) => {
    length += chunk.length;
    const room = OUTPUT_LIMIT / 2 - head.length;
    head += chunk.slice(0, room);
    tail = (tail + chunk.slice(room)).slice(-OUTPUT_LIMIT / 2);
  });
  return () => redactSecrets(length > OUTPUT_LIMIT ? `${head}\n[truncated]\n${tail}` : head + tail).content;
}

function restrictedEnv(home: string): NodeJS.ProcessEnv {
  const hostPath = process.env.PATH?.trim();
  return {
    PATH: [path.dirname(process.execPath), "/usr/bin", "/bin", path.join(process.cwd(), "node_modules", ".bin"), hostPath].filter(Boolean).join(":"),
    HOME: home,
    TMPDIR: home,
    CI: "1",
    NODE_ENV: "test",
    TZ: "America/New_York",
    CAUSEHOUND_PROJECT_ROOT: process.cwd(),
    GIT_CEILING_DIRECTORIES: home,
    // Without this, pnpm adopts a workspace above the checkout and installs into it.
    NPM_CONFIG_WORKSPACE_DIR: path.join(home, "repo")
  };
}

const SKIP_OUTSIDE_DEPENDENCIES = new Set([".next", "dist", "coverage", ".causehound", ".git", "test-results", "playwright-report"]);
const SKIP_INSIDE_DEPENDENCIES = new Set([".git", ".causehound"]);

async function copyRepository(source: string, destination: string, skipRoot: string, repoRoot: string, checkoutRoot: string, insideDependencies = false): Promise<void> {
  await fs.mkdir(destination, { recursive: true, mode: 0o700 });
  for (const entry of await fs.readdir(source, { withFileTypes: true })) {
    const from = path.join(source, entry.name);
    const to = path.join(destination, entry.name);
    if (from === skipRoot || from.startsWith(`${skipRoot}${path.sep}`)) continue;
    const skip = insideDependencies ? SKIP_INSIDE_DEPENDENCIES : SKIP_OUTSIDE_DEPENDENCIES;
    if (skip.has(entry.name)) continue;
    if (looksLikeSecretPath(path.relative(source, from))) continue;
    const stat = await fs.lstat(from);
    if (stat.isSymbolicLink()) {
      await copyContainedSymlink(from, to, repoRoot, checkoutRoot);
    } else if (stat.isDirectory()) await copyRepository(from, to, skipRoot, repoRoot, checkoutRoot, insideDependencies || entry.name === "node_modules");
    else if (stat.isFile()) await fs.copyFile(from, to);
  }
}

/** Recreate a symlink only when its target stays inside the source repository, and point the copy at the checkout. */
async function copyContainedSymlink(from: string, to: string, repoRoot: string, checkoutRoot: string): Promise<void> {
  let real: string;
  try {
    real = await fs.realpath(from);
  } catch {
    return;
  }
  if (real !== repoRoot && !real.startsWith(`${repoRoot}${path.sep}`)) return;
  const mapped = path.join(checkoutRoot, path.relative(repoRoot, real));
  await fs.symlink(path.relative(path.dirname(to), mapped), to);
}

async function lacksDependencies(checkout: string): Promise<boolean> {
  if (await exists(path.join(checkout, "node_modules"))) return false;
  try {
    const manifest = JSON.parse(await fs.readFile(path.join(checkout, "package.json"), "utf8")) as Record<string, object | undefined> | null;
    return [manifest?.dependencies, manifest?.devDependencies].some((group) => Object.keys(group ?? {}).length > 0);
  } catch {
    return false;
  }
}

async function hashTree(root: string): Promise<string> {
  const entries: Array<[string, string]> = [];
  await collectHashes(root, root, entries);
  return sha256(stableStringify(entries.sort(([left], [right]) => left.localeCompare(right))));
}

async function collectHashes(root: string, current: string, entries: Array<[string, string]>): Promise<void> {
  for (const entry of await fs.readdir(current, { withFileTypes: true })) {
    if (entry.name === "node_modules") continue;
    const file = path.join(current, entry.name);
    if (entry.isDirectory()) await collectHashes(root, file, entries);
    else if (entry.isFile()) entries.push([path.relative(root, file).split(path.sep).join("/"), sha256(await fs.readFile(file))]);
  }
}

async function exists(target: string): Promise<boolean> {
  try { await fs.access(target); return true; } catch { return false; }
}

function truncate(value: string): string {
  return value.length > 24_000 ? `${value.slice(0, 24_000)}\n[truncated]` : value;
}
