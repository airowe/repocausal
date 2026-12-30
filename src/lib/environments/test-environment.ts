import { promises as fs } from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomBytes } from "node:crypto";
import { sha256, stableStringify } from "@/lib/hash";
import { looksLikeSecretPath } from "@/lib/ingestion/redact";
import { isSafeRelativePath, parseDiffPaths } from "@/lib/analysis/verify-analysis";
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

export interface TestEnvironmentRecord {
  id: string;
  createdAt: string;
  sourceRepository: string;
  checkoutPath: string;
  repositoryHash: string;
  patchHash: string | null;
  testCommand: string;
  status: "created" | "running" | "verified" | "failed";
  evidence: EnvironmentEvidence[];
}

export class TestEnvironmentManager {
  constructor(private readonly root = storageSettings().environmentDir) {}

  async baseline(input: { repositoryPath: string; testCommand: string; timeoutMs?: number }): Promise<TestEnvironmentRecord> {
    const repository = await fs.realpath(input.repositoryPath);
    if (!input.testCommand.trim()) throw new Error("A trusted test command is required");
    await fs.mkdir(this.root, { recursive: true, mode: 0o700 });
    const id = `${new Date().toISOString().replace(/[:.]/g, "-")}-${randomBytes(3).toString("hex")}`;
    const environmentRoot = path.join(this.root, id);
    const checkout = path.join(environmentRoot, "repo");
    await fs.mkdir(environmentRoot, { recursive: true, mode: 0o700 });
    await copyRepository(repository, checkout, environmentRoot);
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
    const before = await runCommand(input.testCommand, checkout, environmentRoot, input.timeoutMs ?? 120_000);
    record.evidence.push({ phase: "before", ...before });
    record.status = isTestFailure(before) ? "failed" : before.passed ? "created" : "failed";
    await this.write(record);
    return record;
  }

  async redGreen(input: { repositoryPath: string; patch: string; testCommand: string; timeoutMs?: number }): Promise<TestEnvironmentRecord> {
    return this.proveRepair({
      repositoryPath: input.repositoryPath,
      sourcePatch: input.patch,
      testCommand: input.testCommand,
      timeoutMs: input.timeoutMs
    });
  }

  async proveRepair(input: {
    repositoryPath: string;
    testPatch?: string;
    sourcePatch: string;
    testCommand: string;
    fullTestCommand?: string;
    timeoutMs?: number;
  }): Promise<TestEnvironmentRecord> {
    const repository = await fs.realpath(input.repositoryPath);
    assertSafePatch(input.sourcePatch, "Patch");
    if (input.testPatch?.trim()) assertSafePatch(input.testPatch, "Test patch");
    if (!input.testCommand.trim()) throw new Error("A trusted test command is required");
    await fs.mkdir(this.root, { recursive: true, mode: 0o700 });
    const id = `${new Date().toISOString().replace(/[:.]/g, "-")}-${randomBytes(3).toString("hex")}`;
    const environmentRoot = path.join(this.root, id);
    const checkout = path.join(environmentRoot, "repo");
    await fs.mkdir(environmentRoot, { recursive: true, mode: 0o700 });
    await copyRepository(repository, checkout, environmentRoot);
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
      status: "created",
      evidence: []
    };
    await this.write(record);
    record.status = "running";
    await this.write(record);

    if (input.testPatch?.trim()) {
      await applyPatch(checkout, environmentRoot, input.testPatch, record, () => this.write(record));
    }

    const before = await runCommand(input.testCommand, checkout, environmentRoot, input.timeoutMs ?? 120_000);
    record.evidence.push({ phase: "before", ...before });
    await this.write(record);

    await applyPatch(checkout, environmentRoot, input.sourcePatch, record, () => this.write(record));

    const after = await runCommand(input.testCommand, checkout, environmentRoot, input.timeoutMs ?? 120_000);
    record.evidence.push({ phase: "after", ...after });
    let fullPassed = true;
    if (input.fullTestCommand?.trim()) {
      const full = await runCommand(input.fullTestCommand, checkout, environmentRoot, input.timeoutMs ?? 120_000);
      record.evidence.push({ phase: "full-suite", ...full });
      fullPassed = full.passed;
    }
    record.status = isTestFailure(before) && after.passed && fullPassed ? "verified" : "failed";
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
    await fs.rm(target, { recursive: true, force: true });
    return true;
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

function isTestFailure(result: { passed: boolean; exitCode: number }): boolean {
  return !result.passed && !COMMAND_DID_NOT_RUN.has(result.exitCode);
}

async function runCommand(command: string, cwd: string, environmentRoot: string, timeoutMs: number): Promise<Omit<EnvironmentEvidence, "phase">> {
  const started = Date.now();
  try {
    const result = await execute("/bin/sh", ["-c", command], {
      cwd,
      timeout: timeoutMs,
      maxBuffer: 512_000,
      env: restrictedEnv(environmentRoot)
    });
    return { command, passed: true, exitCode: 0, stdout: truncate(result.stdout), stderr: truncate(result.stderr), durationMs: Date.now() - started, recordedAt: new Date().toISOString() };
  } catch (error) {
    const failure = error as { code?: number; killed?: boolean; stdout?: string; stderr?: string };
    return { command, passed: false, exitCode: typeof failure.code === "number" ? failure.code : failure.killed ? 124 : 1, stdout: truncate(failure.stdout ?? ""), stderr: truncate(failure.stderr ?? ""), durationMs: Date.now() - started, recordedAt: new Date().toISOString() };
  }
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
    GIT_CEILING_DIRECTORIES: home
  };
}

const SKIP_OUTSIDE_DEPENDENCIES = new Set([".next", "dist", "coverage", ".causehound", ".git", "test-results", "playwright-report"]);
const SKIP_INSIDE_DEPENDENCIES = new Set([".git", ".causehound"]);

async function copyRepository(source: string, destination: string, skipRoot: string, insideDependencies = false): Promise<void> {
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
      await fs.symlink(await fs.readlink(from), to);
    } else if (stat.isDirectory()) await copyRepository(from, to, skipRoot, insideDependencies || entry.name === "node_modules");
    else if (stat.isFile()) await fs.copyFile(from, to);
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
