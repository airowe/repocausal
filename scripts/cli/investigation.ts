import { promises as fs } from "node:fs";
import path from "node:path";
import type { Command } from "commander";
import { AnalysisModeSchema, IncidentAnalysisSchema, type AnalysisMode } from "../../src/lib/contracts";
import { analyzeRepository } from "../../src/lib/analysis/analysis-service";
import { runInvestigation } from "../../src/lib/analysis/investigate";
import { analyzeDirectory } from "../../src/lib/analysis/directory-analysis";
import { renderDirectoryReportText } from "../../src/lib/export/directory-report-text";
import { scanRepository } from "../../src/lib/ingestion/scan-repository";
import { packRepositoryContext } from "../../src/lib/ingestion/pack-context";
import { verifyPatch } from "../../src/lib/analysis/verify-patch";
import { buildAutonomousReview } from "../../src/lib/analysis/autonomous-review";
import { collectOwnership } from "../../src/lib/ownership/ownership";
import { publishRepair } from "../../src/lib/codehost/publish-repair";
import { simulateRollback } from "../../src/lib/rollback/simulate-rollback";
import { rememberSafely } from "../../src/lib/memory/recall";
import { authSettings } from "../../src/lib/runtime/settings";
import { GitHubCodeHost } from "../../src/lib/codehost/github";
import { GitLabCodeHost } from "../../src/lib/codehost/gitlab";
import { parseTimeout } from "./timeout";

export function registerInvestigationCommands(program: Command): void {
program
  .command("scan")
  .description("Scan a repository and print its deterministic context receipt")
  .argument("<repository>", "repository path")
  .option("--json", "print machine-readable output")
  .action(async (repository: string, options: { json?: boolean }) => {
    const scan = await scanRepository(repository);
    const packed = packRepositoryContext(scan, { mode: "full-context" });
    if (options.json) {
      console.log(JSON.stringify(packed.receipt, null, 2));
      return;
    }
    console.log(`Repository: ${scan.name}`);
    console.log(`Files included: ${packed.receipt.filesIncluded.length}`);
    console.log(`Estimated context: ${packed.receipt.estimatedTokens.toLocaleString()} tokens (${(packed.receipt.utilization * 100).toFixed(3)}%)`);
    console.log(`Redactions: ${packed.receipt.redactions}`);
    console.log(`Repository hash: ${packed.receipt.repositoryHash}`);
    console.log(`Manifest hash: ${packed.receipt.manifestSha256}`);
  });

program
  .command("analyze")
  .description("Analyze a repository and write or print an incident analysis")
  .argument("<repository>", "repository path")
  .requiredOption("--bug <report>", "bug report, failing test, or incident description")
  .option("--mode <mode>", "full-context, retrieval, or counterfactual", "full-context")
  .option("--omit <file>", "repository-relative path to omit in counterfactual mode")
  .option("--offline", "replay from cache only")
  .option("--authorize", "authorize sending the packed repository to SubQ")
  .option("--test-command <command>", "test command; runs only for reviewed benchmark snapshots, other repositories get an applicability check")
  .option("--verify-patch", "check the patch in an isolated checkout")
  .option("--out <file>", "write the incident analysis JSON")
  .option("--json", "print the full incident JSON")
  .action(async (repository: string, options: {
    bug: string;
    mode: string;
    omit?: string;
    offline?: boolean;
    authorize?: boolean;
    testCommand?: string;
    verifyPatch?: boolean;
    out?: string;
    json?: boolean;
  }) => {
    const mode: AnalysisMode = AnalysisModeSchema.parse(options.mode);
    const result = await analyzeRepository({
      repositoryPath: repository,
      bugReport: options.bug,
      mode,
      omitPaths: options.omit ? [options.omit] : [],
      retrievalFileLimit: 2,
      offline: Boolean(options.offline),
      authorizeRemoteAnalysis: Boolean(options.authorize),
      testCommand: options.testCommand ?? null,
      verifyPatchResult: Boolean(options.verifyPatch)
    });
    if (options.out) {
      await fs.mkdir(path.dirname(path.resolve(options.out)), { recursive: true });
      await fs.writeFile(path.resolve(options.out), `${JSON.stringify(result.incident, null, 2)}\n`, "utf8");
    }
    if (options.json) {
      console.log(JSON.stringify(result.incident, null, 2));
      return;
    }
    console.log(`${result.incident.caseId ?? result.incident.id}: ${result.incident.title}`);
    console.log(`Root cause: ${result.incident.rootCause.filePath}:${result.incident.rootCause.startLine}-${result.incident.rootCause.endLine}`);
    console.log(`Confidence: ${(result.incident.rootCause.confidence * 100).toFixed(0)}%`);
    console.log(`Evidence verified: ${result.incident.evidence.length}`);
    console.log(`Cache hit: ${result.cacheHit}`);
    if (result.incident.verification) {
      console.log(`Patch verification: ${result.incident.verification.status}`);
    }
  });

program
  .command("analyze-dir")
  .description("Produce a thorough, evidence-grounded report on a directory or single file")
  .argument("<dir>", "directory or single file path")
  .option("--ask <question>", "natural-language question to answer; repeatable", (value: string, previous?: string[]) => [...(previous ?? []), value])
  .option("--json", "print the full report as JSON")
  .option("--brief", "print a shortened human-readable report")
  .option("--out <file>", "write the full directory report JSON")
  .option("--offline", "replay from cache only")
  .option("--authorize", "authorize sending the packed directory to SubQ")
  .action(async (directory: string, options: {
    ask?: string[];
    json?: boolean;
    brief?: boolean;
    out?: string;
    offline?: boolean;
    authorize?: boolean;
  }) => {
    const questions = options.ask ?? [];
    if (questions.some((question) => !question.trim())) throw new Error("--ask requires a non-empty question");
    const result = await analyzeDirectory({
      directoryPath: directory,
      questions,
      offline: Boolean(options.offline),
      authorizeRemoteAnalysis: Boolean(options.authorize)
    });
    if (options.out) {
      await fs.mkdir(path.dirname(path.resolve(options.out)), { recursive: true });
      await fs.writeFile(path.resolve(options.out), `${JSON.stringify(result.report, null, 2)}\n`, "utf8");
    }
    if (options.json) {
      console.log(JSON.stringify(result.report, null, 2));
      return;
    }
    console.log(renderDirectoryReportText(result.report, { brief: Boolean(options.brief) }));
  });

program
  .command("investigate")
  .description("Run scan, analysis, review, optional patch export and optional trusted red/green verification")
  .argument("<repository>", "repository path")
  .requiredOption("--bug <report>", "bug report, failing test, or incident description")
  .option("--mode <mode>", "full-context, retrieval, or counterfactual", "full-context")
  .option("--omit <file>", "repository-relative path to omit in counterfactual mode")
  .option("--offline", "replay from cache only")
  .option("--authorize", "authorize sending the packed repository to SubQ")
  .option("--out <file>", "write the incident analysis JSON")
  .option("--patch-out <file>", "write the proposed source unified diff")
  .option("--test-patch-out <file>", "write the proposed failing-test unified diff")
  .option("--run-tests", "apply proposed tests, require them to fail, apply the source fix, then require the trusted command to pass")
  .option("--test-command <command>", "trusted test command for --run-tests")
  .option("--full-test-command <command>", "trusted full-suite command to run after the focused tests pass")
  .option("--verify-timeout <ms>", "test command timeout in milliseconds", "120000")
  .option("--setup-command <command>", "trusted command to run once in the checkout first, such as a dependency install")
  .option("--setup-timeout <ms>", "setup command timeout in milliseconds", "600000")
  .option("--cleanup", "destroy the isolated test environment after verification")
  .option("--json", "print the complete result as JSON")
  .action(async (repository: string, options: {
    bug: string;
    mode: string;
    omit?: string;
    offline?: boolean;
    authorize?: boolean;
    out?: string;
    patchOut?: string;
    testPatchOut?: string;
    runTests?: boolean;
    testCommand?: string;
    fullTestCommand?: string;
    verifyTimeout: string;
    setupCommand?: string;
    setupTimeout: string;
    cleanup?: boolean;
    json?: boolean;
  }) => {
    const verifyTimeoutMs = parseTimeout("--verify-timeout", options.verifyTimeout);
    const setupTimeoutMs = parseTimeout("--setup-timeout", options.setupTimeout);
    const result = await runInvestigation({
      repositoryPath: repository,
      bugReport: options.bug,
      mode: AnalysisModeSchema.parse(options.mode),
      omitPaths: options.omit ? [options.omit] : [],
      offline: Boolean(options.offline),
      authorizeRemoteAnalysis: Boolean(options.authorize),
      runTests: Boolean(options.runTests),
      testCommand: options.testCommand,
      fullTestCommand: options.fullTestCommand,
      verifyTimeoutMs,
      setupCommand: options.setupCommand,
      setupTimeoutMs,
      cleanup: Boolean(options.cleanup)
    });
    if (options.patchOut) {
      if (!result.incident.patch.diff.trim()) throw Error("The analysis produced no patch to export");
      const target = path.resolve(options.patchOut);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, result.incident.patch.diff.endsWith("\n") ? result.incident.patch.diff : `${result.incident.patch.diff}\n`, { mode: 0o600 });
    }
    if (options.testPatchOut) {
      if (!result.incident.testPatch?.diff.trim()) throw Error("The analysis produced no test patch to export");
      const target = path.resolve(options.testPatchOut);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, result.incident.testPatch.diff.endsWith("\n") ? result.incident.testPatch.diff : `${result.incident.testPatch.diff}\n`, { mode: 0o600 });
    }
    if (options.out) {
      const target = path.resolve(options.out);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, `${JSON.stringify(result.incident, null, 2)}\n`, "utf8");
    }
    if (options.json) {
      console.log(JSON.stringify({ incident: result.incident, review: result.review, environment: result.environment, cacheHit: result.cacheHit, cacheKey: result.cacheKey }, null, 2));
    } else {
      console.log(`${result.incident.caseId ?? result.incident.id}: ${result.incident.title}`);
      console.log(`Root cause: ${result.incident.rootCause.filePath}:${result.incident.rootCause.startLine}-${result.incident.rootCause.endLine}`);
      console.log(`Evidence verified: ${result.incident.evidence.length}`);
      console.log(`Review: ${result.review.decision.toUpperCase()} · risk ${result.review.riskScore}/100 · confidence ${(result.review.confidence * 100).toFixed(0)}%`);
      if (options.patchOut) console.log(`Patch: ${options.patchOut}`);
      if (result.incident.verification) console.log(`Verification: ${result.incident.verification.status}`);
      if (result.incident.verification?.status === "not-run") console.error(result.incident.verification.stderr);
      if (result.environment) console.log(`Environment: ${result.environment.id} (${result.environment.status})${options.cleanup ? " · cleaned up" : ""}`);
      if (result.environment?.hint) console.error(result.environment.hint);
    }
    if (result.review.decision === "reject" || (result.incident.verification && result.incident.verification.status !== "passed")) process.exitCode = 1;
  });

program
  .command("verify")
  .description("Apply a patch in a disposable checkout and verify reviewed benchmark snapshots")
  .argument("<repository>", "repository path")
  .requiredOption("--patch <file>", "unified diff file")
  .option("--test-command <command>", "test command; runs only for reviewed benchmark snapshots (use env redgreen for other trusted code)")
  .option("--json", "print machine-readable output")
  .action(async (repository: string, options: { patch: string; testCommand?: string; json?: boolean }) => {
    const diff = await fs.readFile(path.resolve(options.patch), "utf8");
    const result = await verifyPatch({
      repositoryPath: repository,
      diff,
      testCommand: options.testCommand ?? null
    });
    console.log(options.json ? JSON.stringify(result, null, 2) : `Verification: ${result.status}\n${result.stdout}\n${result.stderr}`.trim());
    if (result.status !== "passed" && result.status !== "not-run") process.exitCode = 1;
  });

const rollback = program.command("rollback").description("Simulate a commit rollback in isolation");

rollback
  .command("simulate")
  .description("Revert a commit in a disposable checkout and run a trusted test command")
  .argument("<repository>", "repository path")
  .requiredOption("--commit <sha>", "commit to revert")
  .requiredOption("--test-command <command>", "trusted regression command")
  .option("--json", "print machine-readable output")
  .action(async (repository: string, options: { commit: string; testCommand: string; json?: boolean }) => {
    const result = await simulateRollback({ repositoryPath: repository, commit: options.commit, testCommand: options.testCommand });
    if (options.json) console.log(JSON.stringify(result, null, 2));
    else {
      console.log(`Rollback ${result.commit.slice(0, 12)}: ${result.status} · risk ${result.risk}`);
      console.log(`${result.summary} · ${result.filesChanged} files`);
      console.log(`Before failed: ${result.verification.evidence[0]?.passed === false}; After passed: ${result.verification.evidence[1]?.passed === true}`);
      for (const reason of result.reasons) console.log(`- ${reason}`);
    }
    if (result.status !== "verified") process.exitCode = 1;
  });

const codehost = program.command("codehost").description("Prepare or publish verified repairs to a code host");

codehost
  .command("comment")
  .description("Post a causehound inline comment to a pull or merge request")
  .requiredOption("--repository <name>", "GitHub owner/name or GitLab project ID")
  .requiredOption("--pull <number>", "pull or merge request number")
  .requiredOption("--commit <sha>", "head commit SHA")
  .requiredOption("--path <file>", "repository-relative file path")
  .requiredOption("--line <number>", "line number")
  .requiredOption("--body <text>", "comment body")
  .option("--provider <provider>", "github or gitlab", "github")
  .option("--base-sha <sha>", "GitLab base SHA")
  .option("--start-sha <sha>", "GitLab start SHA")
  .option("--head-sha <sha>", "GitLab head SHA")
  .option("--json", "print machine-readable output")
  .action(async (options: { repository: string; pull: string; commit: string; path: string; line: string; body: string; provider: string; baseSha?: string; startSha?: string; headSha?: string; json?: boolean }) => {
    const host = options.provider === "gitlab" ? new GitLabCodeHost({ projectId: options.repository }) : new GitHubCodeHost();
    const result = await host.publish({
      kind: "inline-comment",
      repository: options.repository,
      pullNumber: Number(options.pull),
      commitId: options.commit,
      path: options.path,
      line: Number(options.line),
      body: options.body,
      position: options.baseSha && options.startSha && options.headSha ? { baseSha: options.baseSha, startSha: options.startSha, headSha: options.headSha } : undefined
    });
    console.log(options.json ? JSON.stringify(result, null, 2) : `${result.ok ? "Posted" : "Failed"}: ${result.url ?? result.error}`);
    if (!result.ok) process.exitCode = 1;
  });

codehost
  .command("check")
  .description("Publish a causehound check run or commit status")
  .requiredOption("--repository <name>", "GitHub owner/name or GitLab project ID")
  .requiredOption("--head <sha>", "head commit SHA")
  .requiredOption("--name <name>", "check name")
  .requiredOption("--conclusion <value>", "success, failure or neutral")
  .requiredOption("--title <title>", "check title")
  .requiredOption("--summary <text>", "check summary")
  .option("--provider <provider>", "github or gitlab", "github")
  .option("--details-url <url>", "details URL")
  .option("--json", "print machine-readable output")
  .action(async (options: { repository: string; head: string; name: string; conclusion: string; title: string; summary: string; provider: string; detailsUrl?: string; json?: boolean }) => {
    if (!["success", "failure", "neutral"].includes(options.conclusion)) throw Error("Invalid check conclusion");
    const host = options.provider === "gitlab" ? new GitLabCodeHost({ projectId: options.repository }) : new GitHubCodeHost();
    const result = await host.publish({
      kind: "check-run",
      repository: options.repository,
      headSha: options.head,
      name: options.name,
      conclusion: options.conclusion as "success" | "failure" | "neutral",
      title: options.title,
      summary: options.summary,
      detailsUrl: options.detailsUrl
    });
    console.log(options.json ? JSON.stringify(result, null, 2) : `${result.ok ? "Published" : "Failed"}: ${result.url ?? result.error}`);
    if (!result.ok) process.exitCode = 1;
  });

codehost
  .command("publish")
  .description("Prepare or publish a verified repair as a branch and draft pull request")
  .argument("<analysis>", "incident analysis JSON")
  .requiredOption("--repository-path <path>", "local Git repository")
  .requiredOption("--repository <owner/name>", "target GitHub repository")
  .requiredOption("--branch <branch>", "repair branch")
  .option("--base <branch>", "base branch", "main")
  .option("--remote <name>", "push remote", "origin")
  .option("--commit-message <message>", "commit message")
  .option("--publish", "push the branch and create the draft PR; omitted means dry run")
  .option("--json", "print machine-readable output")
  .action(async (analysisPath: string, options: { repositoryPath: string; repository: string; branch: string; base: string; remote: string; commitMessage?: string; publish?: boolean; json?: boolean }) => {
    const analysis = IncidentAnalysisSchema.parse(JSON.parse(await fs.readFile(path.resolve(analysisPath), "utf8")));
    const result = await publishRepair({
      repositoryPath: options.repositoryPath,
      repository: options.repository,
      baseBranch: options.base,
      branchName: options.branch,
      remote: options.remote,
      analysis,
      codeHost: new GitHubCodeHost(),
      publish: Boolean(options.publish),
      commitMessage: options.commitMessage
    });
    if (options.json) console.log(JSON.stringify(result, null, 2));
    else {
      console.log(`${options.publish ? "Published" : "Dry run"}: ${result.branch}`);
      console.log(`Commit: ${result.commitSha ?? "not created"}`);
      console.log(`Pushed: ${result.pushed}`);
      if (result.pullRequest) console.log(`Pull request: ${result.pullRequest.url ?? result.pullRequest.error}`);
      if (result.check) console.log(`Check: ${result.check.ok ? "published" : result.check.error}`);
      for (const error of result.errors) console.error(`Error: ${error}`);
    }
    if (result.errors.length || !result.commitSha) process.exitCode = 1;
  });

program
  .command("ownership")
  .description("Resolve blame owners, CODEOWNERS matches and rollback candidates")
  .argument("<repository>", "repository path")
  .option("--analysis <file>", "use the root cause from an incident analysis JSON")
  .option("--file <path>", "repository-relative file path")
  .option("--lines <range>", "line range such as 12-18")
  .option("--title <title>", "incident title for the notification draft")
  .option("--json", "print machine-readable output")
  .action(async (repository: string, options: { analysis?: string; file?: string; lines?: string; title?: string; json?: boolean }) => {
    let file = options.file;
    let startLine = 0;
    let endLine = 0;
    let title = options.title;
    if (options.analysis) {
      const analysis = IncidentAnalysisSchema.parse(JSON.parse(await fs.readFile(path.resolve(options.analysis), "utf8")));
      file = analysis.rootCause.filePath;
      startLine = analysis.rootCause.startLine;
      endLine = analysis.rootCause.endLine;
      title ??= analysis.title;
    } else if (options.lines) {
      const match = /^(\d+)(?:-(\d+))?$/.exec(options.lines);
      if (!match) throw Error("Invalid --lines; use START-END");
      startLine = Number(match[1]);
      endLine = Number(match[2] ?? match[1]);
    }
    if (!file || !startLine || !endLine) throw Error("Provide --analysis or both --file and --lines");
    const report = await collectOwnership({ repositoryPath: repository, filePath: file, startLine, endLine, incidentTitle: title });
    if (options.json) {
      console.log(JSON.stringify(report, null, 2));
      return;
    }
    console.log(`${report.filePath}:${report.startLine}-${report.endLine}`);
    console.log(`Blame owners: ${report.owners.map((owner) => `${owner.name} <${owner.email}> ${owner.lines} lines`).join(", ") || "none"}`);
    console.log(`Code owners: ${report.codeOwners.join(", ") || "no CODEOWNERS match"}`);
    console.log("Commits:");
    for (const commit of report.commits) console.log(`- ${commit.sha.slice(0, 12)} ${commit.summary} (${commit.lines} blamed lines, ${commit.filesChanged} files)`);
    console.log("Rollback candidates:");
    for (const candidate of report.rollback) console.log(`- [${candidate.risk}] ${candidate.command} — ${candidate.reasons.join("; ")}`);
    console.log(`Notification draft: ${report.notification.subject}`);
    console.log(`To: ${report.notification.to.join(", ") || "no owner resolved"}`);
  });

program
  .command("review")
  .description("Run the deterministic local review on an incident analysis")
  .argument("<analysis>", "incident analysis JSON")
  .option("--json", "print machine-readable output")
  .action(async (analysisPath: string, options: { json?: boolean }) => {
    const analysis = IncidentAnalysisSchema.parse(JSON.parse(await fs.readFile(path.resolve(analysisPath), "utf8")));
    const review = buildAutonomousReview(analysis);
    await rememberSafely({ tenant: authSettings().tenant, incident: analysis, reviewDecision: review.decision });
    if (options.json) {
      console.log(JSON.stringify(review, null, 2));
      return;
    }
    const passes = review.checks.filter((check) => check.status === "pass").length;
    const warnings = review.checks.filter((check) => check.status === "warn").length;
    const failures = review.checks.filter((check) => check.status === "fail").length;
    console.log(`${analysis.caseId ?? analysis.id}: ${review.decision.toUpperCase()} · risk ${review.riskScore}/100 · confidence ${(review.confidence * 100).toFixed(0)}%`);
    console.log(review.summary);
    console.log(`Checks: ${passes} pass, ${warnings} warn, ${failures} fail`);
    console.log(`Test impact: ${review.testImpact.coverageStatus} · blast radius ${review.testImpact.blastRadius} · ${review.testImpact.impactedAreas.join(", ")}`);
    if (review.testImpact.recommendedCommand) console.log(`Recommended command: ${review.testImpact.recommendedCommand}`);
    for (const finding of review.findings) console.log(`[${finding.severity}] ${finding.title} — ${finding.recommendation}`);
    if (review.decision === "reject") process.exitCode = 1;
  });

program
  .command("inspect")
  .description("Print a concise summary of an incident analysis")
  .argument("<analysis>", "incident analysis JSON")
  .action(async (analysisPath: string) => {
    const analysis = IncidentAnalysisSchema.parse(JSON.parse(await fs.readFile(path.resolve(analysisPath), "utf8")));
    console.log(`${analysis.title}\n${analysis.summary}\n\nRoot cause: ${analysis.rootCause.filePath}:${analysis.rootCause.startLine}\nEvidence: ${analysis.evidence.length} verified references\nMode: ${analysis.provenance.mode} (${analysis.provenance.label})`);
  });
const patch = program.command("patch").description("Extract and inspect proposed repair diffs");

patch
  .command("export")
  .description("Write the proposed unified diff from an incident analysis JSON")
  .argument("<analysis>", "incident analysis JSON")
  .requiredOption("--out <file>", "output unified diff path")
  .action(async (analysisPath: string, options: { out: string }) => {
    const analysis = IncidentAnalysisSchema.parse(JSON.parse(await fs.readFile(path.resolve(analysisPath), "utf8")));
    if (!analysis.patch.diff.trim()) throw Error("The analysis has no proposed patch to export");
    const target = path.resolve(options.out);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, analysis.patch.diff.endsWith("\n") ? analysis.patch.diff : `${analysis.patch.diff}\n`, { mode: 0o600 });
    console.log(`Wrote patch for ${analysis.patch.touchedFiles.length} file(s) to ${options.out}`);
  });

}
