import type { ExecutionEvidence, ExecutionRequest, ProviderAdapter, ProviderDescriptor } from "./types";
import { ArtifactQuarantine } from "@/lib/mobile/artifact-quarantine";
import { providerSettings } from "@/lib/runtime/settings";

type Descriptor = Omit<ProviderDescriptor, "available" | "unavailableReason">;

export class BrowserStackMaestroAdapter implements ProviderAdapter {
  descriptor: Descriptor = {
    id: "browserstack-maestro",
    label: "BrowserStack Maestro",
    kind: "device-cloud",
    capabilities: ["physical-device", "mobile-build", "interactive-debug"],
    isolation: "managed-sandbox"
  };

  constructor(
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly baseUrl = "https://api-cloud.browserstack.com/app-automate/maestro/v2",
    private readonly credentials: { username?: string; accessKey?: string } = {},
    private readonly pollIntervalMs = 2_000,
    private readonly quarantine: ArtifactQuarantine = new ArtifactQuarantine()
  ) {}

  async availability() {
    const settings = providerSettings();
    const username = this.credentials.username ?? settings.browserstackUsername;
    const accessKey = this.credentials.accessKey ?? settings.browserstackAccessKey;
    return username && accessKey ? { available: true } : { available: false, reason: "BROWSERSTACK_USERNAME and BROWSERSTACK_ACCESS_KEY are required" };
  }

  async execute(request: ExecutionRequest): Promise<ExecutionEvidence> {
    const platform = stringParam(request, "platform") ?? "ios";
    if (!["ios", "android"].includes(platform)) throw new Error("BrowserStack platform must be ios or android");
    const app = requiredParam(request, "app");
    const testSuite = requiredParam(request, "testSuite");
    const devices = arrayParam(request, "devices");
    if (devices.length === 0) throw new Error("At least one BrowserStack device is required");
    const startedAt = new Date().toISOString();
    const steps: ExecutionEvidence["steps"] = [];
    const build = await this.call("POST", `/app-automate/maestro/v2/${platform}/build`, {
      app,
      testSuite,
      project: stringParam(request, "project") ?? "Causehound",
      devices,
      ...(objectParam(request, "env") ? { setEnvVariables: objectParam(request, "env") } : {})
    });
    steps.push({ phase: "trigger", command: ["POST", `${platform}/build`], exitCode: 0, durationMs: 0, stdout: JSON.stringify(build).slice(0, 24_000), stderr: "" });
    const buildId = String((build as Record<string, unknown>).build_id ?? (build as Record<string, unknown>).buildId ?? (build as Record<string, unknown>).id ?? "");
    if (!buildId) throw new Error("BrowserStack did not return a build ID");
    const timeoutMs = request.timeoutMs ?? 600_000;
    const deadline = Date.now() + timeoutMs;
    let status: Record<string, unknown> = {};
    while (Date.now() < deadline) {
      status = await this.call("GET", `/app-automate/maestro/v2/builds/${encodeURIComponent(buildId)}`) as Record<string, unknown>;
      const state = String(status.status ?? "").toLowerCase();
      if (!["queued", "running", "pending", ""].includes(state)) break;
      await new Promise((resolve) => setTimeout(resolve, Math.min(this.pollIntervalMs, Math.max(0, deadline - Date.now()))));
    }
    const finalStatus = String(status.status ?? "unknown").toLowerCase();
    steps.push({ phase: "wait", command: ["GET", `builds/${buildId}`], exitCode: finalStatus === "passed" ? 0 : 1, durationMs: 0, stdout: JSON.stringify(status).slice(0, 24_000), stderr: "" });
    const artifacts: ExecutionEvidence["artifacts"] = [];
    const remoteArtifacts: Array<{ name: string; url: string }> = [];
    const sessions = extractSessions(status).slice(0, 10);
    for (const sessionId of sessions) {
      const detail = await this.call("GET", `/app-automate/maestro/v2/builds/${encodeURIComponent(buildId)}/sessions/${encodeURIComponent(sessionId)}`);
      steps.push({ phase: "artifact", command: ["GET", `builds/${buildId}/sessions/${sessionId}`], exitCode: 0, durationMs: 0, stdout: JSON.stringify(detail).slice(0, 24_000), stderr: "" });
      const testcases = (detail as { testcases?: { data?: Array<{ testcases?: Array<{ video?: string; device_log?: string }> }> } }).testcases?.data ?? [];
      for (const group of testcases) for (const testcase of group.testcases ?? []) {
        if (testcase.video) remoteArtifacts.push({ name: "video", url: testcase.video });
        if (testcase.device_log) remoteArtifacts.push({ name: "device-log", url: testcase.device_log });
      }
    }
    for (const remote of remoteArtifacts.slice(0, 10)) {
      if (request.parameters?.collectArtifacts !== true) {
        artifacts.push({ name: remote.name, path: null, url: remote.url, digest: null });
        continue;
      }
      try {
        if (!artifactUrlAllowed(remote.url, this.baseUrl)) throw new Error("Artifact URL host is not allowed");
        const downloaded = await this.fetchImpl(remote.url, { headers: { Authorization: this.authorization() }, signal: AbortSignal.timeout(30_000) });
        if (!downloaded.ok) throw new Error(`HTTP ${downloaded.status}`);
        const content = Buffer.from(await downloaded.arrayBuffer());
        const extension = remote.name === "video" ? ".mp4" : ".log";
        const artifact = await this.quarantine.ingest({ content, filename: `browserstack-${buildId}-${remote.name}${extension}`, source: "browserstack", labels: { platform, buildId, kind: remote.name } });
        artifacts.push({ name: remote.name, path: artifact.id, url: remote.url, digest: artifact.digest });
      } catch {
        artifacts.push({ name: remote.name, path: null, url: remote.url, digest: null });
      }
    }
    return {
      environmentId: `browserstack-${buildId}`,
      provider: { id: this.descriptor.id, label: this.descriptor.label, kind: this.descriptor.kind, isolation: this.descriptor.isolation },
      status: finalStatus === "passed" ? "completed" : "failed",
      steps,
      artifacts: artifacts.slice(0, 20),
      startedAt,
      completedAt: new Date().toISOString(),
      cleanup: "not-required",
      metadata: { buildId, platform, status: finalStatus, sessionCount: String(sessions.length) }
    };
  }

  private authorization(): string {
    const settings = providerSettings();
    const username = this.credentials.username ?? settings.browserstackUsername ?? "";
    const accessKey = this.credentials.accessKey ?? settings.browserstackAccessKey ?? "";
    return `Basic ${Buffer.from(`${username}:${accessKey}`).toString("base64")}`;
  }

  private async call(method: string, pathname: string, body?: unknown): Promise<unknown> {
    const response = await this.fetchImpl(`${this.baseUrl}${pathname}`, {
      method,
      headers: { Authorization: this.authorization(), ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(30_000)
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`BrowserStack returned ${response.status}: ${text.slice(0, 300)}`);
    return text ? JSON.parse(text) : {};
  }
}

function extractSessions(build: Record<string, unknown>): string[] {
  const devices = Array.isArray(build.devices) ? build.devices : [];
  return devices.flatMap((device) => {
    const value = device && typeof device === "object" ? device as Record<string, unknown> : {};
    return Array.isArray(value.sessions) ? value.sessions.flatMap((session) => session && typeof session === "object" && typeof (session as Record<string, unknown>).id === "string" ? [(session as Record<string, unknown>).id as string] : []) : [];
  });
}

function artifactUrlAllowed(value: string, baseUrl: string): boolean {
  try {
    const target = new URL(value);
    const base = new URL(baseUrl);
    if (target.protocol !== "https:") return false;
    const host = target.hostname.toLowerCase();
    return host === base.hostname.toLowerCase()
      || host === "browserstack.com"
      || host.endsWith(".browserstack.com")
      || host.endsWith(".browserstackusercontent.com");
  } catch {
    return false;
  }
}

function requiredParam(request: ExecutionRequest, key: string): string { const value = stringParam(request, key); if (!value) throw new Error(`Missing provider parameter: ${key}`); return value; }
function stringParam(request: ExecutionRequest, key: string): string | null { const value = request.parameters?.[key]; return typeof value === "string" ? value : Array.isArray(value) ? value[0] ?? null : null; }
function arrayParam(request: ExecutionRequest, key: string): string[] { const value = request.parameters?.[key]; return Array.isArray(value) ? value : typeof value === "string" ? [value] : []; }
function objectParam(request: ExecutionRequest, key: string): Record<string, string> | null { const value = request.parameters?.[key]; return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, string> : null; }
