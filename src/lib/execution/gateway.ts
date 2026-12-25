import { randomUUID } from "node:crypto";
import type { ExecutionEvidence, ExecutionRequest, ProviderAdapter, ProviderCapability, ProviderDescriptor } from "./types";
import { redactSecrets } from "@/lib/ingestion/redact";
import { nodeCommandRunner } from "./runner";
import { airGappedProviderError } from "@/lib/runtime/policy";

const REDACTED = "[REDACTED]";
const SHORTEST_REDACTED_OUTPUT_VALUE = 6;

export class ExecutionGateway {
  constructor(
    private readonly adapters: ProviderAdapter[],
    private readonly runner = nodeCommandRunner
  ) {}

  async providers(): Promise<ProviderDescriptor[]> {
    return Promise.all(this.adapters.map((adapter) => this.describe(adapter)));
  }

  async execute(request: ExecutionRequest): Promise<ExecutionEvidence> {
    const adapter = await this.resolve(request);
    const descriptor = await this.describe(adapter);
    if (!descriptor.available) {
      return unavailableEvidence(descriptor, request);
    }
    assertPermitted(descriptor, request);
    return redactEvidence(await adapter.execute(request, this.runner), request);
  }

  private async describe(adapter: ProviderAdapter): Promise<ProviderDescriptor> {
    const blocked = airGappedProviderError({ ...adapter.descriptor, available: false, unavailableReason: null });
    if (blocked) return { ...adapter.descriptor, available: false, unavailableReason: blocked };
    const availability = await adapter.availability(this.runner).catch((error) => ({ available: false, reason: error instanceof Error ? error.message : "availability check failed" }));
    return { ...adapter.descriptor, available: availability.available, unavailableReason: availability.available ? null : availability.reason ?? "provider unavailable" };
  }

  private async resolve(request: ExecutionRequest): Promise<ProviderAdapter> {
    const allowed = request.allowedProviderIds ? new Set(request.allowedProviderIds) : null;
    if (request.providerId) {
      if (allowed && !allowed.has(request.providerId)) throw new Error(`Provider ${request.providerId} is not allowed for this tenant`);
      const adapter = this.adapters.find((candidate) => candidate.descriptor.id === request.providerId);
      if (!adapter) throw new Error(`Unknown provider: ${request.providerId}`);
      return adapter;
    }
    const required = request.requiredCapabilities ?? ["run-command"];
    const matches = this.adapters.filter((adapter) => (!allowed || allowed.has(adapter.descriptor.id)) && required.every((capability) => adapter.descriptor.capabilities.includes(capability)));
    for (const adapter of matches) {
      if ((await this.describe(adapter)).available) return adapter;
    }
    throw new Error(`No available provider supports: ${required.join(", ")}`);
  }

}

function assertPermitted(provider: ProviderDescriptor, request: ExecutionRequest): void {
  const airGapped = airGappedProviderError(provider);
  if (airGapped) throw new Error(airGapped);
  if (request.patch && !provider.capabilities.includes("apply-patch")) {
    throw new Error(`${provider.label} does not support applying a patch; push it to a ref the provider can run`);
  }
  if (request.testCommand && !provider.capabilities.includes("checkout")) {
    throw new Error(`${provider.label} does not support a test command; it runs a provider-defined job`);
  }
  if (provider.isolation === "managed-sandbox" && !request.allowExternal) {
    throw new Error(`${provider.label} runs outside this machine and may upload the repository; pass --allow-external to consent`);
  }
}

function redactEvidence(evidence: ExecutionEvidence, request: ExecutionRequest): ExecutionEvidence {
  const env = request.parameters?.env;
  const entries = env && typeof env === "object" && !Array.isArray(env) ? Object.entries(env) : [];
  const assignments = new Map(entries.map(([key, value]) => [`${key}=${value}`, `${key}=${REDACTED}`]));
  // Replacing a value such as "1" everywhere would corrupt unrelated output.
  const values = entries.map(([, value]) => value).filter((value) => value.length >= SHORTEST_REDACTED_OUTPUT_VALUE).sort((left, right) => right.length - left.length);
  const clean = (text: string) => redactSecrets(values.reduce((current, value) => current.replaceAll(value, REDACTED), text)).content;
  return {
    ...evidence,
    steps: evidence.steps.map((step) => ({
      ...step,
      command: step.command.map((argument) => assignments.get(argument) ?? clean(argument)),
      stdout: clean(step.stdout),
      stderr: clean(step.stderr)
    }))
  };
}

function unavailableEvidence(provider: ProviderDescriptor, request: ExecutionRequest): ExecutionEvidence {
  const now = new Date().toISOString();
  return {
    environmentId: `unavailable-${randomUUID().slice(0, 8)}`,
    provider: { id: provider.id, label: provider.label, kind: provider.kind, isolation: provider.isolation },
    status: "capability-unavailable",
    steps: [{ phase: "provider", command: [], exitCode: 1, durationMs: 0, stdout: "", stderr: provider.unavailableReason ?? "provider unavailable" }],
    artifacts: [],
    startedAt: now,
    completedAt: now,
    cleanup: "not-required",
    metadata: { repositoryPath: request.repositoryPath }
  };
}

export function supports(provider: ProviderDescriptor, capabilities: ProviderCapability[]): boolean {
  return capabilities.every((capability) => provider.capabilities.includes(capability));
}
