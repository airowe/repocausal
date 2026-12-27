import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { IncidentAnalysis } from "@/lib/contracts";
import { nodeCommandRunner } from "@/lib/execution/runner";
import type { CommandRunner } from "@/lib/execution/types";
import type { CodeHost, PublicationResult } from "./types";
import { isAirGapped } from "@/lib/runtime/policy";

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
    await fs.writeFile(patchFile, input.analysis.patch.diff.endsWith("\n") ? input.analysis.patch.diff : `${input.analysis.patch.diff}\n`, { mode: 0o600 });
    await must(runner, "git", ["apply", "--recount", patchFile], checkout);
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
      body: pullRequestBody(input.analysis),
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
      summary: verificationSummary(input.analysis)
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

function pullNumberFrom(url: string | null): number | null {
  const match = url ? /\/pull\/(\d+)/.exec(url) : null;
  return match ? Number(match[1]) : null;
}

function pullRequestBody(analysis: IncidentAnalysis): string {
  return [
    `## Root cause`,
    ``,
    `**${analysis.rootCause.title}**`,
    ``,
    analysis.rootCause.explanation,
    ``,
    `Location: \`${analysis.rootCause.filePath}:${analysis.rootCause.startLine}-${analysis.rootCause.endLine}\``,
    ``,
    `## Evidence`,
    ``,
    ...analysis.evidence.slice(0, 8).map((item) => `- \`${item.filePath}:${item.startLine}-${item.endLine}\` ${item.claim}`),
    ``,
    `## Repair`,
    ``,
    analysis.patch.summary,
    ``,
    analysis.patch.rationale,
    ``,
    `## Verification`,
    ``,
    verificationSummary(analysis),
    ``,
    `## Context receipt`,
    ``,
    `- Repository: \`${analysis.contextReceipt.repositoryHash}\``,
    `- Manifest: \`${analysis.contextReceipt.manifestSha256}\``,
    `- Files: ${analysis.contextReceipt.filesIncluded.length}`,
    `- Estimated tokens: ${analysis.contextReceipt.estimatedTokens.toLocaleString()}`,
    ``,
    `_Draft generated by Causehound. Review before merge._`
  ].join("\n");
}

function verificationSummary(analysis: IncidentAnalysis): string {
  const verification = analysis.verification;
  if (!verification) return "No isolated patch verification was recorded.";
  return `Status: **${verification.status}**. Failing before: ${verification.failingBefore}. Passing after: ${verification.passingAfter}. Command: \`${verification.command ?? "not supplied"}\`.`;
}
