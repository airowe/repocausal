import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { TestEnvironmentManager, type TestEnvironmentRecord } from "@/lib/environments/test-environment";
import { nodeCommandRunner } from "@/lib/execution/runner";
import type { CommandRunner } from "@/lib/execution/types";

export interface RollbackSimulation {
  commit: string;
  summary: string;
  filesChanged: number;
  revertPatch: string;
  verification: TestEnvironmentRecord;
  status: "verified" | "failed" | "conflicted";
  risk: "low" | "medium" | "high";
  reasons: string[];
}

export async function simulateRollback(input: {
  repositoryPath: string;
  commit: string;
  testCommand: string;
  environmentRoot?: string;
  timeoutMs?: number;
  runner?: CommandRunner;
}): Promise<RollbackSimulation> {
  if (!/^[a-f0-9]{7,64}$/i.test(input.commit)) throw new Error("Invalid commit SHA");
  if (!input.testCommand.trim()) throw new Error("A trusted test command is required");
  const runner = input.runner ?? nodeCommandRunner;
  const scratch = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-rollback-"));
  const checkout = path.join(scratch, "repo");
  try {
    await must(runner, "git", ["clone", "--no-hardlinks", path.resolve(input.repositoryPath), checkout], scratch);
    const resolved = (await must(runner, "git", ["rev-parse", input.commit], checkout)).stdout.trim();
    const summary = (await must(runner, "git", ["show", "-s", "--format=%s", resolved], checkout)).stdout.trim();
    const parents = (await must(runner, "git", ["show", "-s", "--format=%P", resolved], checkout)).stdout.trim().split(/\s+/).filter(Boolean);
    const files = (await must(runner, "git", ["show", "--name-only", "--format=", resolved], checkout)).stdout.split("\n").filter(Boolean);
    const revert = await runner.run("git", ["revert", "--no-commit", resolved], { cwd: checkout, timeoutMs: 60_000 });
    if (revert.exitCode !== 0) {
      await runner.run("git", ["revert", "--abort"], { cwd: checkout, timeoutMs: 30_000 });
      const reasons = ["revert did not apply cleanly", ...(parents.length > 1 ? ["merge commit"] : [])];
      return {
        commit: resolved,
        summary,
        filesChanged: files.length,
        revertPatch: "",
        verification: conflictedEnvironment(input.testCommand),
        status: "conflicted",
        risk: "high",
        reasons
      };
    }
    const diff = await must(runner, "git", ["diff", "--binary", "--no-color", "HEAD"], checkout);
    if (!diff.stdout.trim()) throw new Error("Revert produced an empty patch");
    const verification = await new TestEnvironmentManager(input.environmentRoot).redGreen({
      repositoryPath: input.repositoryPath,
      patch: diff.stdout,
      testCommand: input.testCommand,
      timeoutMs: input.timeoutMs
    });
    const reasons: string[] = [];
    if (files.length > 10) reasons.push(`${files.length} files changed`);
    if (parents.length > 1) reasons.push("merge commit");
    if (verification.status !== "verified") reasons.push("red/green verification did not pass");
    const risk = reasons.length >= 2 ? "high" : reasons.length === 1 ? "medium" : "low";
    return { commit: resolved, summary, filesChanged: files.length, revertPatch: diff.stdout, verification, status: verification.status === "verified" ? "verified" : "failed", risk, reasons: reasons.length ? reasons : ["single non-merge revert verified red to green"] };
  } finally {
    await fs.rm(scratch, { recursive: true, force: true });
  }
}

async function must(runner: CommandRunner, executable: string, args: string[], cwd: string): Promise<{ stdout: string; stderr: string }> {
  const result = await runner.run(executable, args, { cwd, timeoutMs: 120_000 });
  if (result.exitCode !== 0) throw new Error(`${executable} ${args[0] ?? ""} failed: ${result.stderr.slice(0, 500)}`);
  return result;
}

function conflictedEnvironment(command: string): TestEnvironmentRecord {
  const now = new Date().toISOString();
  return {
    id: `rollback-conflict-${Date.now()}`,
    createdAt: now,
    sourceRepository: "",
    checkoutPath: "",
    repositoryHash: "",
    patchHash: null,
    testCommand: command,
    status: "failed",
    evidence: []
  };
}
