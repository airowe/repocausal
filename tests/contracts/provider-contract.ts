import { expect } from "vitest";
import type { ExecutionEvidence, ProviderDescriptor } from "@/lib/execution/types";

export function expectProviderDescriptor(provider: ProviderDescriptor): void {
  expect(provider.id).toMatch(/^[a-z0-9-]+$/);
  expect(provider.label.length).toBeGreaterThan(2);
  expect(provider.capabilities.length).toBeGreaterThan(0);
  expect(["process", "container", "vm", "managed-sandbox"]).toContain(provider.isolation);
  if (provider.available) expect(provider.unavailableReason).toBeNull();
  else expect(provider.unavailableReason?.length).toBeGreaterThan(5);
}

export function expectExecutionEvidence(evidence: ExecutionEvidence, providerId?: string): void {
  expect(evidence.environmentId.length).toBeGreaterThan(3);
  if (providerId) expect(evidence.provider.id).toBe(providerId);
  expect(["verified", "completed", "failed", "capability-unavailable", "infrastructure-error"]).toContain(evidence.status);
  expect(["confirmed", "not-required", "failed"]).toContain(evidence.cleanup);
  expect(Number.isFinite(Date.parse(evidence.startedAt))).toBe(true);
  expect(Number.isFinite(Date.parse(evidence.completedAt))).toBe(true);
  expect(evidence.steps.length).toBeGreaterThan(0);
  for (const step of evidence.steps) {
    expect(Number.isInteger(step.exitCode)).toBe(true);
    expect(step.durationMs).toBeGreaterThanOrEqual(0);
  }
  if (evidence.status === "verified") {
    const before = evidence.steps.find((step) => step.phase === "before");
    const after = evidence.steps.find((step) => step.phase === "after");
    expect(before?.exitCode).not.toBe(0);
    expect(after?.exitCode).toBe(0);
  }
}
