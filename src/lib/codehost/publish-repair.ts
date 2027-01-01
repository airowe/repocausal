import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { IncidentAnalysis } from "@/lib/contracts";
import { nodeCommandRunner } from "@/lib/execution/runner";
import type { CommandRunner } from "@/lib/execution/types";
import type { CodeHost, PublicationResult } from "./types";
import { isAirGapped } from "@/lib/runtime/policy";
import { isSafeRelativePath, isTestPatchPath, parseDiffPaths } from "@/lib/analysis/verify-analysis";
import { publicationBody, verificationSummary } from "./publication-preview";

export interface PublishRepairInput {
  repositoryPath: string;
  baseBranch: string;
  branchName: string;
  analysis: IncidentAnalysis;
  codeHost: CodeHost;
  repository: string;
  remote?: string;
  publish?: boolean;
  commitMessage?: string;
  runner?: CommandRunner;
}

export interface PublishRepairResult {
  branch: string;
  commitSha: string | null;
  pushed: boolean;
  pullRequest: PublicationResult | null;
  comments: PublicationResult[];
  check: PublicationResult | null;
  errors: string[];
}

export async function publishRepair(input: PublishRepairInput): Promise<PublishRepairResult> {
  assertRef(input.baseBranch);
  assertRef(input.branchName);
  if (input.branchName === input.baseBranch) throw new Error("Repair branch must differ from the base branch");
  if (!input.analysis.patch.diff.trim()) throw new Error("The incident has no proposed patch");
  assertPublishablePatch(input.analysis.patch.diff, "Patch");
  if (input.analysis.testPatch?.diff.trim()) assertPublishablePatch(input.analysis.testPatch.diff, "Test patch");
  if (input.publish && isAirGapped()) throw new Error("External repair publication is disabled in air-gapped mode");
  const runner = input.runner ?? nodeCommandRunner;
  const scratch = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-publish-"));
  const checkout = path.join(scratch, "repo");
  const patchFile = path.join(scratch, "repair.patch");
  const result: PublishRepairResult = { branch: input.branchName, commitSha: null, pushed: false, pullRequest: null, comments: [], check: null, errors: [] };
  try {
    await must(runner, "git", ["clone", "--no-hardlinks", path.resolve(input.repositoryPath), checkout], scratch);
    const baseRef = await resolveBaseRef(runner, checkout, input.baseBranch);
    await must(runner, "git", ["checkout", "-B", input.branchName, baseRef], checkout);
    const patches = [input.analysis.testPatch?.diff, input.analysis.patch.diff].map((diff) => diff?.trim() ?? "").filter(Boolean);
    for (const [index, diff] of patches.entries()) {
      const currentPatch = index === 0 ? patchFile : path.join(scratch, `repair-${index}.patch`);
      await fs.writeFile(currentPatch, diff.endsWith("\n") ? diff : `${diff}\n`, { mode: 0o600 });
      await must(runner, "git", ["apply", "--recount", currentPatch], checkout);
    }
    await must(runner, "git", ["add", "-A"], checkout);
    await must(runner, "git", ["commit", "-m", input.commitMessage ?? `causehound: ${input.analysis.title}`], checkout);
    const sha = await must(runner, "git", ["rev-parse", "HEAD"], checkout);
    result.commitSha = sha.stdout.trim();
    if (!input.publish) return result;

    await must(runner, "git", ["push", input.remote ?? "origin", `HEAD:refs/heads/${input.branchName}`], checkout);
    result.pushed = true;
    result.pullRequest = await input.codeHost.publish({
      kind: "pull-request",
      repository: input.repository,
      base: input.baseBranch,
      head: input.branchName,
      title: `Causehound repair: ${input.analysis.title}`,
      body: publicationBody(input.analysis),
      draft: true,
      labels: ["causehound"]
    });
    if (!result.pullRequest.ok) result.errors.push(result.pullRequest.error ?? "Pull request failed");
    const pullNumber = pullNumberFrom(result.pullRequest.url);
    if (pullNumber) {
      for (const evidence of input.analysis.evidence.slice(0, 3)) {
        const comment = await input.codeHost.publish({
          kind: "inline-comment",
          repository: input.repository,
          pullNumber,
          commitId: result.commitSha,
          path: evidence.filePath,
          line: evidence.startLine,
          body: `**Causehound evidence · ${evidence.kind}**\n\n${evidence.claim}\n\n\`\`\`\n${evidence.excerpt.split("\n").slice(0, 20).join("\n")}\n\`\`\``
        });
        result.comments.push(comment);
        if (!comment.ok) result.errors.push(comment.error ?? "Inline comment failed");
      }
    }
    result.check = await input.codeHost.publish({
      kind: "check-run",
      repository: input.repository,
      headSha: result.commitSha,
      name: "causehound/verified-repair",
      conclusion: input.analysis.verification?.passingAfter ? "success" : input.analysis.verification?.patchApplied ? "neutral" : "failure",
      title: input.analysis.verification?.passingAfter ? "Repair verified red to green" : "Repair requires review",
      summary: verificationSummary(input.analysis).slice(0, 1_000)
    });
    if (!result.check.ok) result.errors.push(result.check.error ?? "Check run failed");
    return result;
  } finally {
    await fs.rm(scratch, { recursive: true, force: true });
  }
}

function assertRef(value: string): void {
  if (!/^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/.test(value) || value.includes("..") || value.includes("//") || value.endsWith("/") || value.endsWith(".lock")) throw new Error(`Invalid git ref: ${value}`);
}

async function resolveBaseRef(runner: CommandRunner, checkout: string, baseBranch: string): Promise<string> {
  if (await refExists(runner, checkout, `refs/heads/${baseBranch}`)) return baseBranch;
  if (await refExists(runner, checkout, `refs/remotes/origin/${baseBranch}`)) return `origin/${baseBranch}`;
  throw new Error(`Base branch ${baseBranch} was not found in the clone`);
}

async function refExists(runner: CommandRunner, checkout: string, ref: string): Promise<boolean> {
  const result = await runner.run("git", ["rev-parse", "--verify", "--quiet", ref], { cwd: checkout, timeoutMs: 120_000 });
  return result.exitCode === 0;
}

async function must(runner: CommandRunner, executable: string, args: string[], cwd: string): Promise<{ stdout: string; stderr: string }> {
  const result = await runner.run(executable, args, { cwd, timeoutMs: 120_000 });
  if (result.exitCode !== 0) throw new Error(`${executable} ${args[0] ?? ""} failed: ${result.stderr.slice(0, 500)}`);
  return result;
}

function assertPublishablePatch(diff: string, label: string): void {
  const paths = parseDiffPaths(diff);
  if (!paths.length || paths.some((item) => !isSafeRelativePath(item))) throw new Error(`${label} has missing or unsafe paths`);
  if (label === "Test patch" && paths.some((item) => !isTestPatchPath(item))) throw new Error("Test patch may touch only test files");
}

function pullNumberFrom(url: string | null): number | null {
  const match = url ? /\/pull\/(\d+)/.exec(url) : null;
  return match ? Number(match[1]) : null;
}

