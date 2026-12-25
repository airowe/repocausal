import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { TestEnvironmentManager } from "@/lib/environments/test-environment";
import { looksLikeSecretPath } from "@/lib/ingestion/redact";
import { ArtifactQuarantine } from "@/lib/mobile/artifact-quarantine";
import { ExecutionGateway } from "./gateway";
import { BrowserStackMaestroAdapter } from "./browserstack";
import type { CommandResult, CommandRunner, ExecutionEvidence, ExecutionRequest, ProviderAdapter, ProviderDescriptor } from "./types";
import { isAirGapped } from "@/lib/runtime/policy";

const DOCKER_PROBE = ["info", "--format", "{{.ServerVersion}}"];
const CONTAINER_ALREADY_GONE = /no such container|no container with/i;
const INFRASTRUCTURE_EXIT_CODES = new Set([124, 125, 126, 127]);

type Descriptor = Omit<ProviderDescriptor, "available" | "unavailableReason">;

abstract class BaseAdapter implements ProviderAdapter {
  abstract descriptor: Descriptor;
  abstract availability(runner: CommandRunner): Promise<{ available: boolean; reason?: string }>;
  abstract execute(request: ExecutionRequest, runner: CommandRunner): Promise<ExecutionEvidence>;

  protected evidence(request: ExecutionRequest, steps: ExecutionEvidence["steps"], status: ExecutionEvidence["status"], startedAt: string, metadata: Record<string, string> = {}): ExecutionEvidence {
    return {
      environmentId: `${this.descriptor.id}-${randomUUID().slice(0, 8)}`,
      provider: { id: this.descriptor.id, label: this.descriptor.label, kind: this.descriptor.kind, isolation: this.descriptor.isolation },
      status,
      steps,
      artifacts: [],
      startedAt,
      completedAt: new Date().toISOString(),
      cleanup: "not-required",
      metadata: { repositoryPath: request.repositoryPath, ...metadata }
    };
  }
}

export class LocalCheckoutAdapter extends BaseAdapter {
  descriptor: Descriptor = {
    id: "local",
    label: "Local isolated checkout",
    kind: "local",
    capabilities: ["checkout", "apply-patch", "run-command"],
    isolation: "process"
  };

  async availability(runner: CommandRunner) {
    const git = await runner.run("git", ["--version"], { cwd: process.cwd(), timeoutMs: 10_000 });
    return git.exitCode === 0 ? { available: true } : { available: false, reason: "git is not installed" };
  }

  async execute(request: ExecutionRequest): Promise<ExecutionEvidence> {
    if (!request.patch || !request.testCommand) throw new Error("Local red/green execution requires patch and testCommand");
    const root = stringParam(request, "environmentRoot");
    const record = await new TestEnvironmentManager(root || undefined).redGreen({ repositoryPath: request.repositoryPath, patch: request.patch, testCommand: request.testCommand, timeoutMs: request.timeoutMs });
    return {
      environmentId: record.id,
      provider: { id: this.descriptor.id, label: this.descriptor.label, kind: this.descriptor.kind, isolation: this.descriptor.isolation },
      status: record.status === "verified" ? "verified" : "failed",
      steps: record.evidence.map((item) => ({ phase: item.phase, command: [item.command], exitCode: item.exitCode, durationMs: item.durationMs, stdout: item.stdout, stderr: item.stderr })),
      artifacts: [{ name: "metadata", path: path.join(root || path.join(process.cwd(), ".causehound", "environments"), record.id, "metadata.json"), url: null, digest: record.repositoryHash }],
      startedAt: record.createdAt,
      completedAt: new Date().toISOString(),
      cleanup: "not-required",
      metadata: { checkoutPath: record.checkoutPath, repositoryHash: record.repositoryHash }
    };
  }
}

interface CliConfig {
  descriptor: Descriptor;
  executable: string;
  readiness: { executable: string; args: string[]; ready?: (stdout: string) => boolean; reason: string };
  buildArgs(request: ExecutionRequest): string[];
}

export class CliProviderAdapter extends BaseAdapter {
  descriptor: Descriptor;
  constructor(private readonly config: CliConfig) {
    super();
    this.descriptor = config.descriptor;
  }

  async availability(runner: CommandRunner) {
    const installed = await runner.run(this.config.executable, ["--help"], { cwd: process.cwd(), timeoutMs: 15_000 });
    if (installed.exitCode !== 0) return { available: false, reason: `${this.config.executable} is not installed` };
    const { executable, args, ready, reason } = this.config.readiness;
    const probe = await runner.run(executable, args, { cwd: process.cwd(), timeoutMs: 15_000 });
    return probe.exitCode === 0 && (ready?.(probe.stdout) ?? true) ? { available: true } : { available: false, reason };
  }

  async execute(request: ExecutionRequest, runner: CommandRunner): Promise<ExecutionEvidence> {
    const startedAt = new Date().toISOString();
    const args = this.config.buildArgs(request);
    const result = await runner.run(this.config.executable, args, { cwd: request.repositoryPath, timeoutMs: request.timeoutMs ?? 300_000 });
    return this.evidence(request, [{ phase: "provider", command: [this.config.executable, ...args], ...step(result) }], result.exitCode === 0 ? "completed" : "failed", startedAt, { executable: this.config.executable });
  }
}

export class GitHubActionsAdapter extends BaseAdapter {
  descriptor: Descriptor = {
    id: "github-actions",
    label: "GitHub Actions",
    kind: "ci",
    capabilities: ["run-command", "browser-e2e", "ci"],
    isolation: "managed-sandbox"
  };

  async availability(runner: CommandRunner) {
    const result = await runner.run("gh", ["auth", "status"], { cwd: process.cwd(), timeoutMs: 15_000 });
    return result.exitCode === 0 ? { available: true } : { available: false, reason: "GitHub CLI is not authenticated" };
  }

  async execute(request: ExecutionRequest, runner: CommandRunner): Promise<ExecutionEvidence> {
    const workflow = requiredParam(request, "workflow");
    const ref = requiredParam(request, "ref");
    const startedAt = new Date().toISOString();
    const steps: ExecutionEvidence["steps"] = [];
    const triggerArgs = ["workflow", "run", workflow, "--ref", ref, ...fields(request)];
    steps.push({ phase: "trigger", command: ["gh", ...triggerArgs], ...step(await runner.run("gh", triggerArgs, { cwd: request.repositoryPath, timeoutMs: 60_000 })) });
    if (steps[0].exitCode !== 0) return this.evidence(request, steps, "failed", startedAt);
    const runId = /\/actions\/runs\/(\d+)/.exec(steps[0].stdout)?.[1];
    if (!runId) return this.evidence(request, steps, "infrastructure-error", startedAt, { reason: "gh did not return the triggered run; upgrade the GitHub CLI" });
    const watch = await runner.run("gh", ["run", "watch", runId, "--exit-status"], { cwd: request.repositoryPath, timeoutMs: request.timeoutMs ?? 300_000 });
    steps.push({ phase: "wait", command: ["gh", "run", "watch", runId, "--exit-status"], ...step(watch) });
    const logs = await runner.run("gh", ["run", "view", runId, "--log"], { cwd: request.repositoryPath, timeoutMs: 60_000 });
    steps.push({ phase: "artifact", command: ["gh", "run", "view", runId, "--log"], ...step(logs) });
    const artifactList = await runner.run("gh", ["run", "view", runId, "--json", "artifacts"], { cwd: request.repositoryPath, timeoutMs: 60_000 });
    steps.push({ phase: "artifact", command: ["gh", "run", "view", runId, "--json", "artifacts"], ...step(artifactList) });
    let artifacts: ExecutionEvidence["artifacts"] = [];
    try {
      const parsed = JSON.parse(artifactList.stdout) as { artifacts?: Array<{ name?: string; archive_download_url?: string; url?: string; digest?: string }> };
      artifacts = (parsed.artifacts ?? []).slice(0, 50).map((artifact) => ({ name: artifact.name ?? "artifact", path: null, url: artifact.archive_download_url ?? artifact.url ?? null, digest: artifact.digest ?? null }));
    } catch { /* malformed artifact metadata is visible in the recorded step */ }
    return { ...this.evidence(request, steps, watch.exitCode === 0 ? "completed" : "failed", startedAt, { runId }), artifacts };
  }
}

export class OciContainerAdapter extends BaseAdapter {
  descriptor: Descriptor = {
    id: "oci",
    label: "OCI container",
    kind: "container",
    capabilities: ["checkout", "apply-patch", "run-command", "network-isolation"],
    isolation: "container"
  };

  async availability(runner: CommandRunner) {
    return await detectRuntime(runner) ? { available: true } : { available: false, reason: "No running Docker or Podman daemon" };
  }

  async execute(request: ExecutionRequest, runner: CommandRunner): Promise<ExecutionEvidence> {
    if (!request.testCommand) throw new Error("OCI execution requires testCommand");
    const runtime = stringParam(request, "runtime") ?? await detectRuntime(runner);
    if (runtime !== "docker" && runtime !== "podman") throw new Error("OCI runtime must be docker or podman");
    const image = stringParam(request, "image") || "node:24-bookworm-slim";
    const network = !isAirGapped() && stringParam(request, "network") === "bridge" ? "bridge" : "none";
    const scratch = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-oci-"));
    const checkout = path.join(scratch, "repo");
    await fs.cp(path.resolve(request.repositoryPath), checkout, {
      recursive: true,
      filter: async (source) => {
        const base = path.basename(source);
        if ([".git", "node_modules", ".next", "dist", "coverage", ".causehound"].includes(base)) return false;
        if (looksLikeSecretPath(path.relative(request.repositoryPath, source))) return false;
        const stat = await fs.lstat(source);
        return stat.isDirectory() || stat.isFile();
      }
    });
    const startedAt = new Date().toISOString();
    const steps: ExecutionEvidence["steps"] = [];
    const testCommand = request.testCommand;
    let cleanup: ExecutionEvidence["cleanup"] = "confirmed";
    const runTest = async (phase: "before" | "after") => {
      const name = `causehound-${randomUUID()}`;
      const args = containerArgs(name, checkout, image, network, testCommand);
      const result = await runner.run(runtime, args, { cwd: scratch, timeoutMs: request.timeoutMs ?? 180_000 });
      steps.push({ phase, command: [runtime, ...args], ...step(result) });
      const removed = await runner.run(runtime, ["rm", "-f", name], { cwd: scratch, timeoutMs: 30_000 });
      if (removed.exitCode !== 0 && !CONTAINER_ALREADY_GONE.test(removed.stderr)) cleanup = "failed";
      return result.exitCode;
    };
    const finish = (status: ExecutionEvidence["status"]): ExecutionEvidence => ({ ...this.evidence(request, steps, status, startedAt, { image, network }), cleanup });
    const evidence = await (async () => {
      const before = await runTest("before");
      if (INFRASTRUCTURE_EXIT_CODES.has(before)) return finish("infrastructure-error");
      if (request.patch) {
        const patchFile = path.join(scratch, "candidate.patch");
        await fs.writeFile(patchFile, request.patch.endsWith("\n") ? request.patch : `${request.patch}\n`);
        const applied = await runner.run("git", ["apply", "--no-index", "--recount", patchFile], { cwd: checkout, timeoutMs: 30_000, env: { GIT_CEILING_DIRECTORIES: scratch, GIT_CONFIG_NOSYSTEM: "1" } });
        steps.push({ phase: "provider", command: ["git", "apply", "--no-index", "--recount", patchFile], ...step(applied) });
        if (applied.exitCode !== 0) return finish("failed");
      }
      const after = await runTest("after");
      if (INFRASTRUCTURE_EXIT_CODES.has(after)) return finish("infrastructure-error");
      return finish(after !== 0 ? "failed" : request.patch && before !== 0 ? "verified" : "completed");
    })().finally(() => fs.rm(scratch, { recursive: true, force: true }));
    return evidence;
  }
}

async function detectRuntime(runner: CommandRunner): Promise<"docker" | "podman" | null> {
  if ((await runner.run("docker", DOCKER_PROBE, { cwd: process.cwd(), timeoutMs: 10_000 })).exitCode === 0) return "docker";
  if ((await runner.run("podman", ["info", "--format", "{{.Version.Version}}"], { cwd: process.cwd(), timeoutMs: 10_000 })).exitCode === 0) return "podman";
  return null;
}

export class UnavailableAdapter extends BaseAdapter {
  constructor(readonly descriptor: Descriptor, private readonly reason: string) { super(); }
  async availability() { return { available: false, reason: this.reason }; }
  async execute(): Promise<ExecutionEvidence> { throw new Error(this.reason); }
}

export function createDefaultGateway(runner?: CommandRunner): ExecutionGateway {
  const adapters: ProviderAdapter[] = [
    new LocalCheckoutAdapter(),
    new OciContainerAdapter(),
    new RevylAdapter(),
    new ExpoAdapter(),
    new ExpoSimulatorAdapter(),
    new CircleCiAdapter(),
    new GitHubActionsAdapter(),
    new BrowserStackMaestroAdapter(),
    new UnavailableAdapter({ id: "shipyard", label: "Shipyard", kind: "device-cloud", capabilities: ["ios-simulator", "android-emulator", "physical-device", "interactive-debug"], isolation: "managed-sandbox" }, "No Shipyard CLI or documented adapter contract is installed"),
    new UnavailableAdapter({ id: "e2e-testing-army", label: "E2E Testing Army", kind: "device-cloud", capabilities: ["ios-simulator", "android-emulator", "physical-device", "interactive-debug"], isolation: "managed-sandbox" }, "No E2E Testing Army CLI or documented adapter contract is installed")
  ];
  return new ExecutionGateway(adapters, runner);
}

class RevylAdapter extends CliProviderAdapter {
  constructor() {
    super({
      descriptor: { id: "revyl", label: "Revyl device cloud", kind: "device-cloud", capabilities: ["ios-simulator", "android-emulator", "physical-device", "interactive-debug"], isolation: "managed-sandbox" },
      executable: "revyl",
      readiness: { executable: "revyl", args: ["auth", "status", "--json"], ready: (stdout) => !/"authenticated":\s*false/.test(stdout), reason: "Revyl CLI is not authenticated" },
      buildArgs: (request) => {
        const args = ["test", "run", requiredParam(request, "testName"), "--json"];
        if (booleanParam(request, "build")) args.push("--build");
        const device = stringParam(request, "deviceModel"); if (device) args.push("--device-model", device);
        const osVersion = stringParam(request, "osVersion"); if (osVersion) args.push("--os-version", osVersion);
        const platform = stringParam(request, "platform"); if (platform) args.push("--platform", platform);
        const timeout = stringParam(request, "providerTimeoutSeconds"); if (timeout) args.push("--timeout", timeout);
        return args;
      }
    });
  }

  override async execute(request: ExecutionRequest, runner: CommandRunner): Promise<ExecutionEvidence> {
    const evidence = await super.execute(request, runner);
    if (!booleanParam(request, "collectRunEvidence") || evidence.status !== "completed") return evidence;
    const taskId = parseTaskId(evidence.steps[0]?.stdout ?? "");
    if (!taskId) return { ...evidence, metadata: { ...evidence.metadata, evidenceCollection: "run id missing" } };
    const logs = await runner.run("revyl", ["run", "logs", taskId, "--json"], { cwd: request.repositoryPath, timeoutMs: request.timeoutMs ?? 300_000 });
    const summary = await runner.run("revyl", ["run", "summary", taskId, "--json"], { cwd: request.repositoryPath, timeoutMs: request.timeoutMs ?? 300_000 });
    const steps: ExecutionEvidence["steps"] = [
      ...evidence.steps,
      { phase: "artifact", command: ["revyl", "run", "logs", taskId, "--json"], exitCode: logs.exitCode, durationMs: logs.durationMs, stdout: truncate(logs.stdout), stderr: truncate(logs.stderr) },
      { phase: "artifact", command: ["revyl", "run", "summary", taskId, "--json"], exitCode: summary.exitCode, durationMs: summary.durationMs, stdout: truncate(summary.stdout), stderr: truncate(summary.stderr) }
    ];
    const quarantine = new ArtifactQuarantine(stringParam(request, "quarantineDir") || undefined);
    const artifacts = [...evidence.artifacts];
    if (logs.stdout) {
      const artifact = await quarantine.ingest({ content: logs.stdout, filename: `revyl-${taskId}-logs.json`, source: "revyl" });
      artifacts.push({ name: "revyl-logs", path: artifact.id, url: null, digest: artifact.digest });
    }
    if (summary.stdout) {
      const artifact = await quarantine.ingest({ content: summary.stdout, filename: `revyl-${taskId}-summary.json`, source: "revyl" });
      artifacts.push({ name: "revyl-summary", path: artifact.id, url: null, digest: artifact.digest });
    }
    return {
      ...evidence,
      status: logs.exitCode === 0 && summary.exitCode === 0 ? "completed" : "failed",
      steps,
      artifacts,
      metadata: { ...evidence.metadata, taskId }
    };
  }
}

function parseTaskId(output: string): string | null {
  try {
    const value = JSON.parse(output) as Record<string, unknown>;
    for (const key of ["task_id", "taskId", "run_id", "runId", "id"]) if (typeof value[key] === "string" || typeof value[key] === "number") return String(value[key]);
  } catch { /* fall through to text extraction */ }
  return /(?:task|run)[_-]?id["'\s:]+([a-zA-Z0-9-]+)/i.exec(output)?.[1] ?? null;
}

class ExpoAdapter extends CliProviderAdapter {
  constructor() {
    super({
      descriptor: { id: "expo", label: "Expo / EAS workflow", kind: "mobile-build", capabilities: ["mobile-build", "ci"], isolation: "managed-sandbox" },
      executable: "eas",
      readiness: { executable: "eas", args: ["whoami"], reason: "EAS CLI is not authenticated" },
      buildArgs: (request) => {
        const args = ["workflow:run", requiredParam(request, "workflowFile"), "--non-interactive", "--wait", "--json"];
        const ref = stringParam(request, "ref"); if (ref) args.push("--ref", ref);
        for (const [key, value] of Object.entries(inputParams(request))) args.push("-F", `${key}=${value}`);
        return args;
      }
    });
  }
}

class ExpoSimulatorAdapter extends CliProviderAdapter {
  constructor() {
    super({
      descriptor: { id: "expo-simulator", label: "Expo simulator/emulator", kind: "mobile-build", capabilities: ["mobile-build", "ios-simulator", "android-emulator", "interactive-debug"], isolation: "process" },
      executable: "eas",
      readiness: { executable: "eas", args: ["whoami"], reason: "EAS CLI is not authenticated" },
      buildArgs: (request) => {
        const platform = stringParam(request, "platform") ?? "ios";
        if (!["ios", "android"].includes(platform)) throw Error("Expo simulator platform must be ios or android");
        const args = ["build:run", "-p", platform];
        const id = stringParam(request, "buildId"); if (id) args.push("--id", id);
        else {
          const buildPath = stringParam(request, "buildPath"); if (buildPath) args.push("--path", buildPath);
          else {
            const buildUrl = stringParam(request, "buildUrl"); if (buildUrl) args.push("--url", buildUrl);
            else args.push("--latest");
          }
        }
        const simulator = stringParam(request, "simulator"); if (simulator) args.push("--simulator", simulator);
        const profile = stringParam(request, "profile"); if (profile) args.push("--profile", profile);
        return args;
      }
    });
  }
}

class CircleCiAdapter extends CliProviderAdapter {
  constructor() {
    super({
      descriptor: { id: "circleci", label: "CircleCI local job", kind: "ci", capabilities: ["run-command", "browser-e2e", "ci"], isolation: "container" },
      executable: "circleci",
      readiness: { executable: "docker", args: DOCKER_PROBE, reason: "CircleCI local jobs need a running Docker daemon" },
      buildArgs: (request) => {
        const args = ["local", "execute", requiredParam(request, "job")];
        const config = stringParam(request, "config"); if (config) args.push("--config", config);
        for (const [key, value] of Object.entries(envParams(request))) args.push("-e", `${key}=${value}`);
        return args;
      }
    });
  }
}

function containerArgs(name: string, checkout: string, image: string, network: string, command: string): string[] {
  return [
    "run", "--rm", "--name", name, `--network=${network}`, "--cap-drop=ALL", "--security-opt=no-new-privileges",
    "--pids-limit=256", "--memory=2g", "--cpus=2",
    "-v", `${checkout}:/workspace`, "-w", "/workspace", image, "/bin/sh", "-lc", command
  ];
}

function step(result: CommandResult) {
  return { exitCode: result.exitCode, durationMs: result.durationMs, stdout: truncate(result.stdout), stderr: truncate(result.stderr) };
}

function truncate(value: string): string { return value.length > 24_000 ? `${value.slice(0, 24_000)}\n[truncated]` : value; }
function requiredParam(request: ExecutionRequest, key: string): string { const value = stringParam(request, key); if (!value) throw new Error(`Missing provider parameter: ${key}`); return value; }
function stringParam(request: ExecutionRequest, key: string): string | null { const value = request.parameters?.[key]; return typeof value === "string" ? value : Array.isArray(value) ? value[0] ?? null : null; }
function booleanParam(request: ExecutionRequest, key: string): boolean { return request.parameters?.[key] === true; }
function inputParams(request: ExecutionRequest): Record<string, string> { const value = request.parameters?.inputs; if (!value || Array.isArray(value) || typeof value !== "object") return {}; return value; }
function envParams(request: ExecutionRequest): Record<string, string> { const value = request.parameters?.env; if (!value || Array.isArray(value) || typeof value !== "object") return {}; return value; }
function fields(request: ExecutionRequest): string[] { return Object.entries(inputParams(request)).flatMap(([key, value]) => ["--raw-field", `${key}=${value}`]); }
