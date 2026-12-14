import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { TestEnvironmentManager } from "@/lib/environments/test-environment";
import { looksLikeSecretPath } from "@/lib/ingestion/redact";
import { ExecutionGateway } from "./gateway";
import type { CommandResult, CommandRunner, ExecutionEvidence, ExecutionRequest, ProviderAdapter, ProviderDescriptor } from "./types";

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

  async availability() { return { available: true }; }

  async execute(request: ExecutionRequest): Promise<ExecutionEvidence> {
    if (!request.patch || !request.testCommand) throw new Error("Local red/green execution requires patch and testCommand");
    const root = stringParam(request, "environmentRoot");
    const record = await new TestEnvironmentManager(root || undefined).redGreen({ repositoryPath: request.repositoryPath, patch: request.patch, testCommand: request.testCommand, timeoutMs: request.timeoutMs });
    return {
      environmentId: record.id,
      provider: { id: this.descriptor.id, label: this.descriptor.label, kind: this.descriptor.kind, isolation: this.descriptor.isolation },
      status: record.status === "verified" ? "verified" : "failed",
      steps: record.evidence.map((item) => ({ phase: item.phase, command: [item.command], exitCode: item.exitCode, durationMs: item.durationMs, stdout: item.stdout, stderr: item.stderr })),
      artifacts: [{ name: "metadata", path: path.join(root || path.join(process.cwd(), ".repocausal", "environments"), record.id, "metadata.json"), url: null, digest: record.repositoryHash }],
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
  versionArgs?: string[];
  buildArgs(request: ExecutionRequest): string[];
}

export class CliProviderAdapter extends BaseAdapter {
  descriptor: Descriptor;
  constructor(private readonly config: CliConfig) {
    super();
    this.descriptor = config.descriptor;
  }

  async availability(runner: CommandRunner) {
    const result = await runner.run(this.config.executable, this.config.versionArgs ?? ["--version"], { cwd: process.cwd(), timeoutMs: 15_000 });
    return result.exitCode === 0 ? { available: true } : { available: false, reason: `${this.config.executable} is not available` };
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
    const list = await runner.run("gh", ["run", "list", "--workflow", workflow, "--limit", "1", "--json", "databaseId,status,conclusion,url"], { cwd: request.repositoryPath, timeoutMs: 60_000 });
    steps.push({ phase: "wait", command: ["gh", "run", "list", "--workflow", workflow], ...step(list) });
    let runId = "";
    try { runId = String((JSON.parse(list.stdout) as Array<{ databaseId: number }>)[0]?.databaseId ?? ""); } catch { /* evidence below records the parse failure */ }
    if (!runId) return this.evidence(request, steps, "infrastructure-error", startedAt, { reason: "workflow run not found" });
    const watch = await runner.run("gh", ["run", "watch", runId, "--exit-status"], { cwd: request.repositoryPath, timeoutMs: request.timeoutMs ?? 300_000 });
    steps.push({ phase: "wait", command: ["gh", "run", "watch", runId, "--exit-status"], ...step(watch) });
    const logs = await runner.run("gh", ["run", "view", runId, "--log"], { cwd: request.repositoryPath, timeoutMs: 60_000 });
    steps.push({ phase: "artifact", command: ["gh", "run", "view", runId, "--log"], ...step(logs) });
    return this.evidence(request, steps, watch.exitCode === 0 ? "completed" : "failed", startedAt, { runId });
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
    const docker = await runner.run("docker", ["info", "--format", "{{.ServerVersion}}"], { cwd: process.cwd(), timeoutMs: 10_000 });
    if (docker.exitCode === 0) return { available: true };
    const podman = await runner.run("podman", ["info", "--format", "{{.Version}}"], { cwd: process.cwd(), timeoutMs: 10_000 });
    return podman.exitCode === 0 ? { available: true } : { available: false, reason: "No running Docker or Podman daemon" };
  }

  async execute(request: ExecutionRequest, runner: CommandRunner): Promise<ExecutionEvidence> {
    if (!request.testCommand) throw new Error("OCI execution requires testCommand");
    const runtime = stringParam(request, "runtime") || "docker";
    const image = stringParam(request, "image") || "node:24-bookworm-slim";
    const network = stringParam(request, "network") === "bridge" ? "bridge" : "none";
    const scratch = await fs.mkdtemp(path.join(os.tmpdir(), "repocausal-oci-"));
    const checkout = path.join(scratch, "repo");
    await fs.cp(path.resolve(request.repositoryPath), checkout, {
      recursive: true,
      filter: async (source) => {
        const base = path.basename(source);
        if ([".git", "node_modules", ".next", "dist", "coverage", ".repocausal"].includes(base)) return false;
        if (looksLikeSecretPath(path.relative(request.repositoryPath, source))) return false;
        const stat = await fs.lstat(source);
        return stat.isDirectory() || stat.isFile();
      }
    });
    const args = containerArgs(runtime, checkout, image, network, request.testCommand);
    const startedAt = new Date().toISOString();
    const steps: ExecutionEvidence["steps"] = [];
    try {
      const before = await runner.run(runtime, args, { cwd: scratch, timeoutMs: request.timeoutMs ?? 180_000 });
      steps.push({ phase: "before", command: [runtime, ...args], ...step(before) });
      if (request.patch) {
        const patchFile = path.join(scratch, "candidate.patch");
        await fs.writeFile(patchFile, request.patch.endsWith("\n") ? request.patch : `${request.patch}\n`);
        const applied = await runner.run("git", ["apply", "--no-index", "--recount", patchFile], { cwd: checkout, timeoutMs: 30_000 });
        steps.push({ phase: "provider", command: ["git", "apply", "--no-index", "--recount", patchFile], ...step(applied) });
        if (applied.exitCode !== 0) return this.evidence(request, steps, "failed", startedAt, { image, network });
      }
      const after = await runner.run(runtime, args, { cwd: scratch, timeoutMs: request.timeoutMs ?? 180_000 });
      steps.push({ phase: "after", command: [runtime, ...args], ...step(after) });
      const verified = steps[0].exitCode !== 0 && after.exitCode === 0;
      return { ...this.evidence(request, steps, verified ? "verified" : after.exitCode === 0 ? "completed" : "failed", startedAt, { image, network }), cleanup: "confirmed" };
    } finally {
      await fs.rm(scratch, { recursive: true, force: true });
    }
  }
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
    new CircleCiAdapter(),
    new GitHubActionsAdapter(),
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
      versionArgs: ["--version"],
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
}

class ExpoAdapter extends CliProviderAdapter {
  constructor() {
    super({
      descriptor: { id: "expo", label: "Expo / EAS workflow", kind: "mobile-build", capabilities: ["mobile-build", "ci"], isolation: "managed-sandbox" },
      executable: "eas",
      versionArgs: ["--version"],
      buildArgs: (request) => {
        const args = ["workflow:run", requiredParam(request, "workflowFile"), "--non-interactive", "--wait", "--json"];
        const ref = stringParam(request, "ref"); if (ref) args.push("--ref", ref);
        for (const [key, value] of Object.entries(inputParams(request))) args.push("-F", `${key}=${value}`);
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
      versionArgs: ["version"],
      buildArgs: (request) => {
        const args = ["local", "execute", requiredParam(request, "job")];
        const config = stringParam(request, "config"); if (config) args.push("--config", config);
        for (const [key, value] of Object.entries(envParams(request))) args.push("-e", `${key}=${value}`);
        return args;
      }
    });
  }
}

function containerArgs(runtime: string, checkout: string, image: string, network: string, command: string): string[] {
  return [
    "run", "--rm", `--network=${network}`, "--cap-drop=ALL", "--security-opt=no-new-privileges",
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
function fields(request: ExecutionRequest): string[] { return Object.entries(inputParams(request)).flatMap(([key, value]) => ["--field", `${key}=${value}`]); }
