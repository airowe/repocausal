import type { IncidentAnalysis, VerificationResult } from "@/lib/contracts";
import { analyzeRepository, type AnalyzeRepositoryOptions } from "./analysis-service";
import { buildAutonomousReview, type AutonomousReview } from "./autonomous-review";
import { EnvironmentSetupError, isTestFailure, TestEnvironmentManager, type TestEnvironmentRecord } from "@/lib/environments/test-environment";
import { rememberSafely } from "@/lib/memory/recall";
import { authSettings } from "@/lib/runtime/settings";

export interface RunInvestigationOptions extends AnalyzeRepositoryOptions {
  runTests?: boolean;
  testCommand?: string;
  verifyTimeoutMs?: number;
  setupCommand?: string;
  setupTimeoutMs?: number;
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
  return {
    status: record.status === "verified" ? "passed" : "failed",
    patchApplied: true,
    testsRun: true,
    command: testCommand,
    exitCode: after?.exitCode ?? null,
    failingBefore: before ? isTestFailure(before) : null,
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
  const setupCommand = options.setupCommand?.trim();
  if (runTests && !testCommand) throw new Error("--run-tests requires --test-command");
  if (!runTests && testCommand) throw new Error("--test-command requires --run-tests");
  if (!runTests && setupCommand) throw new Error("--setup-command requires --run-tests");

  const analyzed = await analyzeRepository(options);
  let incident = analyzed.incident;
  let environment: TestEnvironmentRecord | null = null;
  let setupFailed = false;
  if (runTests) {
    if (!incident.patch.diff.trim()) throw new Error("The analysis produced no patch to verify.");
    const manager = new TestEnvironmentManager(options.environmentRoot);
    try {
      environment = await manager.redGreen({
        repositoryPath: options.repositoryPath,
        patch: incident.patch.diff,
        testCommand: testCommand!,
        timeoutMs: options.verifyTimeoutMs ?? 120_000,
        setupCommand,
        setupTimeoutMs: options.setupTimeoutMs
      });
      incident = { ...incident, verification: verificationFromEnvironment(environment, testCommand!) };
      if (options.cleanup) await manager.destroy(environment.id);
    } catch (error) {
      setupFailed = error instanceof EnvironmentSetupError;
      if (!setupFailed && !String(error).includes("Patch does not apply")) throw error;
      incident = {
        ...incident,
        verification: {
          status: setupFailed ? "not-run" : "patch-invalid",
          patchApplied: false,
          testsRun: false,
          command: testCommand!,
          exitCode: null,
          failingBefore: null,
          passingAfter: setupFailed ? null : false,
          stdout: "",
          stderr: error instanceof Error ? error.message : "Patch does not apply",
          durationMs: 0,
          isolatedPath: error instanceof EnvironmentSetupError ? error.environmentId : environment?.id ?? "unapplied",
          checkedAt: new Date().toISOString()
        }
      };
      if (error instanceof EnvironmentSetupError && options.cleanup) await manager.destroy(error.environmentId);
    }
  }
  const review = buildAutonomousReview(incident);
  if (options.useMemory !== false) {
    await rememberSafely({
      tenant: options.tenant?.trim() || authSettings().tenant,
      // A failed setup says nothing about the repair, so it must not replace an earlier lesson.
      incident: setupFailed ? analyzed.incident : incident,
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
