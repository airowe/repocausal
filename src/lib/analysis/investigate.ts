import type { IncidentAnalysis, VerificationResult } from "@/lib/contracts";
import { analyzeRepository, type AnalyzeRepositoryOptions } from "./analysis-service";
import { buildAutonomousReview, type AutonomousReview } from "./autonomous-review";
import { TestEnvironmentManager, type TestEnvironmentRecord } from "@/lib/environments/test-environment";
import { rememberSafely } from "@/lib/memory/recall";
import { authSettings } from "@/lib/runtime/settings";

export interface RunInvestigationOptions extends AnalyzeRepositoryOptions {
  runTests?: boolean;
  testCommand?: string;
  verifyTimeoutMs?: number;
  cleanup?: boolean;
  environmentRoot?: string;
}

export interface InvestigationResult {
  incident: IncidentAnalysis;
  sources: Record<string, string>;
  review: AutonomousReview;
  environment: TestEnvironmentRecord | null;
  cacheHit: boolean;
  cacheKey: string;
}

export function verificationFromEnvironment(record: TestEnvironmentRecord, testCommand: string): VerificationResult {
  const before = record.evidence.find((item) => item.phase === "before");
  const after = record.evidence.find((item) => item.phase === "after");
  const didNotRun = new Set([124, 126, 127]);
  return {
    status: record.status === "verified" ? "passed" : "failed",
    patchApplied: true,
    testsRun: true,
    command: testCommand,
    exitCode: after?.exitCode ?? null,
    failingBefore: before ? !before.passed && !didNotRun.has(before.exitCode) : null,
    passingAfter: after?.passed ?? false,
    stdout: [`[before]\n${before?.stdout ?? ""}`, `[after]\n${after?.stdout ?? ""}`].join("\n").slice(0, 24_000),
    stderr: [`[before]\n${before?.stderr ?? ""}`, `[after]\n${after?.stderr ?? ""}`].join("\n").slice(0, 24_000),
    durationMs: (before?.durationMs ?? 0) + (after?.durationMs ?? 0),
    isolatedPath: record.id,
    checkedAt: new Date().toISOString()
  };
}

export async function runInvestigation(options: RunInvestigationOptions): Promise<InvestigationResult> {
  const runTests = Boolean(options.runTests);
  const testCommand = options.testCommand?.trim();
  if (runTests && !testCommand) throw new Error("--run-tests requires --test-command");
  if (!runTests && testCommand) throw new Error("--test-command requires --run-tests");

  const analyzed = await analyzeRepository(options);
  let incident = analyzed.incident;
  let environment: TestEnvironmentRecord | null = null;
  if (runTests) {
    if (!incident.patch.diff.trim()) throw new Error("The analysis produced no patch to verify.");
    const manager = new TestEnvironmentManager(options.environmentRoot);
    try {
      environment = await manager.redGreen({
        repositoryPath: options.repositoryPath,
        patch: incident.patch.diff,
        testCommand: testCommand!,
        timeoutMs: options.verifyTimeoutMs ?? 120_000
      });
      incident = { ...incident, verification: verificationFromEnvironment(environment, testCommand!) };
      if (options.cleanup) await manager.destroy(environment.id);
    } catch (error) {
      if (!String(error).includes("Patch does not apply")) throw error;
      incident = {
        ...incident,
        verification: {
          status: "patch-invalid",
          patchApplied: false,
          testsRun: false,
          command: testCommand!,
          exitCode: null,
          failingBefore: null,
          passingAfter: false,
          stdout: "",
          stderr: error instanceof Error ? error.message : "Patch does not apply",
          durationMs: 0,
          isolatedPath: environment?.id ?? "unapplied",
          checkedAt: new Date().toISOString()
        }
      };
    }
  }
  const review = buildAutonomousReview(incident);
  if (options.useMemory !== false) {
    await rememberSafely({
      tenant: options.tenant?.trim() || authSettings().tenant,
      incident,
      reviewDecision: review.decision,
      causalMemory: options.causalMemory,
      operatorMemory: options.operatorMemory
    });
  }
  return {
    incident,
    sources: analyzed.sources,
    review,
    environment,
    cacheHit: analyzed.cacheHit,
    cacheKey: analyzed.cacheKey
  };
}
