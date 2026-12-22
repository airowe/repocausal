#!/usr/bin/env node
import { Command } from "commander";
import { promises as fs } from "node:fs";
import path from "node:path";
import { AnalysisModeSchema, IncidentAnalysisSchema, type AnalysisMode } from "../src/lib/contracts";
import { analyzeRepository } from "../src/lib/analysis/analysis-service";
import { scanRepository } from "../src/lib/ingestion/scan-repository";
import { packRepositoryContext } from "../src/lib/ingestion/pack-context";
import { verifyPatch } from "../src/lib/analysis/verify-patch";
import { buildAutonomousReview } from "../src/lib/analysis/autonomous-review";
import { collectOwnership } from "../src/lib/ownership/ownership";
import { publishRepair } from "../src/lib/codehost/publish-repair";
import { simulateRollback } from "../src/lib/rollback/simulate-rollback";
import { IncidentCommander } from "../src/lib/commander/incident-commander";
import { CausalMemory } from "../src/lib/memory/causal-memory";
import { createOfflineCommanderHandlers } from "../src/lib/commander/offline-handlers";
import { getJobQueue } from "../src/lib/jobs/queue-factory";
import { runWorkerLoop } from "../src/lib/jobs/worker-loop";
import { getQueueControl } from "../src/lib/jobs/control";
import { effectiveConcurrency } from "../src/lib/tenants/limits";
import { getTenantPolicy } from "../src/lib/tenants/policy";
import { GitHubCodeHost } from "../src/lib/codehost/github";
import { GitLabCodeHost } from "../src/lib/codehost/gitlab";
import { auditToMarkdown, collectAuditEntries } from "../src/lib/audit/export";
import { EvidenceLedger } from "../src/lib/audit/evidence-ledger";
import { TestEnvironmentManager } from "../src/lib/environments/test-environment";
import { serveMcp } from "../src/lib/mcp/server";
import { symbolicateAppleAddresses } from "../src/lib/mobile/apple-symbolication";
import { symbolicateFlutterStack } from "../src/lib/mobile/flutter-symbolication";
import { ArtifactQuarantine } from "../src/lib/mobile/artifact-quarantine";
import { createDefaultGateway } from "../src/lib/execution/adapters";
import type { ProviderCapability } from "../src/lib/execution/types";
import { backupPostgres, restorePostgres } from "../src/lib/db/postgres-backup";
import { PostgresCoordination } from "../src/lib/persistence/postgres-coordination";
import { pruneExpiredSecurityRecords } from "../src/lib/maintenance/security-retention";

const program = new Command()
  .name("huse")
  .description("Repository-scale causal debugging with SubQ Savant")
  .version("0.1.0");

program
  .command("scan")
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
  .command("verify")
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

const mcp = program.command("mcp").description("Model Context Protocol integration");

mcp
  .command("serve")
  .description("Serve Causehound MCP tools over stdio")
  .action(() => serveMcp());

const jobs = program.command("jobs").description("Durable Huse job administration");

jobs
  .command("prune")
  .option("--days <count>", "terminal-job retention in days", process.env.CAUSEHOUND_JOB_RETENTION_DAYS ?? "30")
  .action(async (options: { days: string }) => {
    const removed = await (await getJobQueue()).pruneCompleted(Number(options.days));
    console.log(`Removed ${removed} terminal job(s).`);
  });

const postgres = program.command("postgres").description("PostgreSQL backup and restore");

postgres
  .command("backup")
  .requiredOption("--out <file>", "archive output path")
  .option("--url-env <name>", "environment variable containing the connection URL", "CAUSEHOUND_POSTGRES_URL")
  .action(async (options: { out: string; urlEnv: string }) => {
    const connectionString = process.env[options.urlEnv];
    if (!connectionString) throw new Error(`${options.urlEnv} is required`);
    const result = await backupPostgres({ connectionString, outputPath: options.out });
    console.log(`Backup: ${result.path}`);
    console.log(`SHA-256: ${result.sha256}`);
    console.log(`Bytes: ${result.bytes}`);
  });

postgres
  .command("restore")
  .argument("<backup>", "verified pg_dump custom archive")
  .requiredOption("--confirm-database <name>", "exact target database name")
  .option("--url-env <name>", "environment variable containing the connection URL", "CAUSEHOUND_POSTGRES_URL")
  .action(async (backup: string, options: { confirmDatabase: string; urlEnv: string }) => {
    const connectionString = process.env[options.urlEnv];
    if (!connectionString) throw new Error(`${options.urlEnv} is required`);
    const result = await restorePostgres({ backupPath: backup, connectionString, confirmDatabase: options.confirmDatabase });
    console.log(`Restored ${result.bytes} bytes from verified archive.`);
  });

postgres
  .command("prune")
  .description("remove expired revocations, rate windows, replay keys and SAML state from PostgreSQL")
  .action(async () => {
    const coordination = await PostgresCoordination.fromEnvironment();
    if (!coordination) throw new Error("CAUSEHOUND_POSTGRES_URL is required");
    await coordination.migrate(process.env.CAUSEHOUND_POSTGRES_URL);
    console.log(JSON.stringify(await coordination.pruneExpired(), null, 2));
  });

const security = program.command("security").description("Security record maintenance");

security
  .command("prune")
  .description("remove expired session revocations, rate-limit windows, webhook replay keys and SAML state")
  .option("--json", "print machine-readable output")
  .action(async (options: { json?: boolean }) => {
    const result = await pruneExpiredSecurityRecords();
    console.log(options.json ? JSON.stringify(result, null, 2) : `Pruned ${result.revokedSessions} revocation(s), ${result.rateLimits} rate-limit window(s), ${result.webhookReplays} replay key(s) and ${result.samlCache} SAML state record(s) from ${result.backend}.`);
  });

const memory = program.command("memory").description("Remember and search causal incidents");

memory
  .command("remember")
  .argument("<analysis>", "incident analysis JSON")
  .option("--tenant <tenant>", "tenant", "default")
  .option("--json", "print machine-readable output")
  .action(async (analysisPath: string, options: { tenant: string; json?: boolean }) => {
    const analysis = IncidentAnalysisSchema.parse(JSON.parse(await fs.readFile(path.resolve(analysisPath), "utf8")));
    const entry = await new CausalMemory().remember(analysis, options.tenant);
    console.log(options.json ? JSON.stringify(entry, null, 2) : `Remembered ${entry.caseId ?? entry.id} for tenant ${entry.tenant}`);
  });

memory
  .command("search")
  .argument("<query>", "natural-language symptom or file hint")
  .option("--tenant <tenant>", "tenant", "default")
  .option("--limit <count>", "maximum matches", "8")
  .option("--json", "print machine-readable output")
  .action(async (query: string, options: { tenant: string; limit: string; json?: boolean }) => {
    const matches = await new CausalMemory().search({ tenant: options.tenant, query, limit: Number(options.limit) });
    if (options.json) console.log(JSON.stringify(matches, null, 2));
    else for (const match of matches) console.log(`${(match.score * 100).toFixed(1)}%  ${match.caseId ?? match.id}  ${match.title}  ${match.rootCausePath}`);
  });

const mobile = program.command("mobile").description("Mobile crash analysis utilities");

mobile
  .command("apple-symbolicate")
  .argument("<binary>", "app binary or dSYM DWARF file")
  .argument("<addresses...>", "hexadecimal addresses")
  .requiredOption("--arch <architecture>", "arm64, arm64e or x86_64")
  .requiredOption("--load-address <address>", "Mach-O load address")
  .option("--json", "print machine-readable output")
  .action(async (binary: string, addresses: string[], options: { arch: string; loadAddress: string; json?: boolean }) => {
    const symbols = await symbolicateAppleAddresses({ binaryPath: binary, architecture: options.arch, loadAddress: options.loadAddress, addresses });
    if (options.json) console.log(JSON.stringify(symbols, null, 2));
    else for (const item of symbols) console.log(`${item.address}  ${item.symbol}${item.file ? `  ${item.file}:${item.line}` : ""}`);
  });

mobile
  .command("quarantine-prune")
  .option("--days <count>", "retention in days", process.env.CAUSEHOUND_QUARANTINE_RETENTION_DAYS ?? "30")
  .action(async (options: { days: string }) => {
    const removed = await new ArtifactQuarantine().prune(Number(options.days));
    console.log(`Removed ${removed} expired quarantined artifact(s).`);
  });

mobile
  .command("flutter-symbolicate")
  .argument("<stack>", "Flutter stack file")
  .requiredOption("--symbols <file>", "matching split-debug symbols file")
  .option("--json", "print machine-readable output")
  .action(async (stackPath: string, options: { symbols: string; json?: boolean }) => {
    const result = await symbolicateFlutterStack({ stack: await fs.readFile(stackPath, "utf8"), symbolsPath: options.symbols });
    if (options.json) console.log(JSON.stringify(result, null, 2));
    else process.stdout.write(result.output + "\n");
  });

function registerHuseCommands(target: Command): void {
  target
    .command("run")
    .argument("<incidentId>", "incident identifier")
    .requiredOption("--analysis <file>", "incident analysis JSON")
    .option("--tenant <tenant>", "tenant", "default")
    .option("--steps <count>", "maximum stages to run", "8")
    .option("--json", "print one JSON object per stage")
    .action(async (incidentId: string, options: { analysis: string; tenant: string; steps: string; json?: boolean }) => {
      const maxSteps = Number(options.steps);
      if (!Number.isInteger(maxSteps) || maxSteps < 1 || maxSteps > 32) throw Error("--steps must be 1-32");
      const queue = await getJobQueue();
      const agent = new IncidentCommander(queue, createOfflineCommanderHandlers({ analysisPath: options.analysis }));
      const start = await agent.start({ tenant: options.tenant, incidentId });
      if (!options.json) console.log(`started ${start.id}`);
      for (let index = 0; index < maxSteps; index += 1) {
        const result = await agent.runOnce({ workerId: `huse-${process.pid}` });
        if (options.json) console.log(JSON.stringify({ stage: result.stage, outcome: result.outcome, nextJobId: result.nextJobId, reason: result.reason }));
        else console.log(`${result.outcome.padEnd(10)} ${result.stage ?? "-"}${result.nextJobId ? ` -> ${result.nextJobId}` : ""}${result.reason ? ` (${result.reason})` : ""}`);
        if (["approval", "waiting", "completed", "failed", "empty"].includes(result.outcome)) break;
      }
    });

  target
    .command("worker")
    .requiredOption("--analysis <file>", "incident analysis JSON for offline handlers")
    .option("--tenant <tenant>", "tenant", "default")
    .option("--max-jobs <count>", "maximum jobs to process", "20")
    .option("--poll-ms <ms>", "idle poll interval", "1000")
    .option("--concurrency <count>", "parallel workers", "1")
    .option("--drain-timeout-ms <ms>", "maximum shutdown drain time", "30000")
    .action(async (options: { analysis: string; tenant: string; maxJobs: string; pollMs: string; concurrency: string; drainTimeoutMs: string }) => {
      const queue = await getJobQueue();
      const agent = new IncidentCommander(queue, createOfflineCommanderHandlers({ analysisPath: options.analysis }));
      const maxJobs = Number(options.maxJobs);
      const pollMs = Number(options.pollMs);
      const [control, tenantPolicy] = await Promise.all([getQueueControl(options.tenant), getTenantPolicy(options.tenant)]);
      const concurrency = effectiveConcurrency(Number(options.concurrency), tenantPolicy);
      if (concurrency !== Number(options.concurrency)) console.log(`Huse concurrency clamped to ${concurrency} by tenant policy.`);
      if (control.paused) console.log(`Huse queue is paused: ${control.reason ?? "no reason recorded"}`);
      let stopped = false;
      process.once("SIGINT", () => { stopped = true; });
      process.once("SIGTERM", () => { stopped = true; });
      const run = await runWorkerLoop({
        runOnce: () => agent.runOnce({ workerId: `huse-worker-${process.pid}`, tenant: options.tenant }),
        outcome: (result) => result.outcome === "empty" ? "empty" : "processed",
        onResult: (result) => console.log(`${result.outcome} ${result.stage ?? "-"}${result.nextJobId ? ` -> ${result.nextJobId}` : ""}`),
        maxJobs,
        concurrency,
        drainTimeoutMs: Number(options.drainTimeoutMs),
        pollMs,
        isStopped: () => stopped,
        isPaused: () => control.paused
      });
      console.log(`Huse worker processed ${run.processed} job(s).`);
    });

  target
    .command("approve")
    .argument("<incidentId>", "incident identifier")
    .option("--tenant <tenant>", "tenant", "default")
    .option("--actor <actor>", "approver identity", "operator")
    .option("--json", "print machine-readable output")
    .action(async (incidentId: string, options: { tenant: string; actor: string; json?: boolean }) => {
      const approved = await new IncidentCommander(await getJobQueue(), {}).approve(incidentId, options.actor, options.tenant);
      if (options.json) console.log(JSON.stringify(approved, null, 2));
      else console.log(approved ? `Approved ${incidentId}; publishing job ${approved.id}` : `No awaiting-approval job found for ${incidentId}`);
      if (!approved) process.exitCode = 1;
    });
}

registerHuseCommands(program);

const huse = program.command("huse").alias("commander").description("Run Huse, the Causehound investigation agent");
registerHuseCommands(huse);

const rollback = program.command("rollback").description("Simulate a commit rollback in isolation");

rollback
  .command("simulate")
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

const audit = program.command("audit").description("Export incident and retention audit records");

audit
  .command("verify")
  .option("--json", "print machine-readable output")
  .action(async (options: { json?: boolean }) => {
    const result = await new EvidenceLedger().verify();
    if (options.json) console.log(JSON.stringify(result, null, 2));
    else if (result.valid) console.log(`Evidence ledger valid: ${result.entries} entries`);
    else console.log(`Evidence ledger invalid:\n${result.errors.join("\n")}`);
    if (!result.valid) process.exitCode = 1;
  });

audit
  .command("attest")
  .option("--signer <name>", "signer label", "operator")
  .option("--out <file>", "write the signed attestation")
  .action(async (options: { signer: string; out?: string }) => {
    const privateKey = process.env.CAUSEHOUND_LEDGER_SIGNING_KEY;
    if (!privateKey) throw Error("CAUSEHOUND_LEDGER_SIGNING_KEY is required");
    const attestation = await new EvidenceLedger().exportAttestation({ privateKey, signer: options.signer });
    const content = JSON.stringify(attestation, null, 2) + "\n";
    if (options.out) {
      await fs.mkdir(path.dirname(path.resolve(options.out)), { recursive: true });
      await fs.writeFile(path.resolve(options.out), content, "utf8");
      console.log(`Wrote signed attestation to ${options.out}`);
    } else process.stdout.write(content);
  });

audit
  .command("export")
  .option("--out <file>", "write the export")
  .option("--json", "emit JSON instead of Markdown")
  .action(async (options: { out?: string; json?: boolean }) => {
    const entries = await collectAuditEntries();
    const content = options.json ? JSON.stringify(entries, null, 2) + "\n" : auditToMarkdown(entries);
    if (options.out) {
      await fs.mkdir(path.dirname(path.resolve(options.out)), { recursive: true });
      await fs.writeFile(path.resolve(options.out), content, "utf8");
      console.log(`Wrote ${entries.length} audit entries to ${options.out}`);
    } else {
      process.stdout.write(content);
    }
  });

program
  .command("ownership")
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

const environment = program
  .command("env")
  .description("Create and inspect isolated red/green test environments");

environment
  .command("redgreen")
  .argument("<repository>", "repository path")
  .requiredOption("--patch <file>", "unified diff to test")
  .requiredOption("--test-command <command>", "trusted test command")
  .option("--timeout <ms>", "test timeout in milliseconds", "120000")
  .option("--cleanup", "destroy the environment after recording evidence")
  .option("--json", "print machine-readable output")
  .action(async (repository: string, options: { patch: string; testCommand: string; timeout: string; cleanup?: boolean; json?: boolean }) => {
    const manager = new TestEnvironmentManager();
    const record = await manager.redGreen({
      repositoryPath: repository,
      patch: await fs.readFile(options.patch, "utf8"),
      testCommand: options.testCommand,
      timeoutMs: Number(options.timeout)
    });
    if (options.json) {
      console.log(JSON.stringify(record, null, 2));
    } else {
      console.log(`Environment ${record.id}: ${record.status}`);
      console.log(`Checkout: ${record.checkoutPath}`);
      console.log(`Repository hash: ${record.repositoryHash}`);
      for (const evidence of record.evidence) console.log(`- ${evidence.phase}: ${evidence.passed ? "pass" : "fail"} (exit ${evidence.exitCode}, ${evidence.durationMs}ms)`);
    }
    if (options.cleanup) await manager.destroy(record.id);
    if (record.status !== "verified") process.exitCode = 1;
  });

environment
  .command("providers")
  .option("--json", "print machine-readable output")
  .action(async (options: { json?: boolean }) => {
    const providers = await createDefaultGateway().providers();
    if (options.json) console.log(JSON.stringify(providers, null, 2));
    else for (const provider of providers) console.log(`${provider.available ? "ready" : "off  "}  ${provider.id.padEnd(18)} ${provider.isolation.padEnd(16)} ${provider.capabilities.join(",")}${provider.unavailableReason ? `  (${provider.unavailableReason})` : ""}`);
  });

environment
  .command("run")
  .argument("<repository>", "repository path")
  .option("--provider <id>", "provider ID")
  .option("--capabilities <list>", "comma-separated required capabilities")
  .option("--tenant <tenant>", "apply the tenant provider policy")
  .option("--params <json>", "provider parameters as a JSON object", "{}")
  .option("--patch <file>", "unified diff for local or OCI red/green execution")
  .option("--test-command <command>", "trusted test command")
  .option("--allow-external", "consent to run outside this machine; the provider may receive the repository")
  .option("--json", "print machine-readable output")
  .action(async (repository: string, options: { provider?: string; capabilities?: string; params: string; patch?: string; testCommand?: string; allowExternal?: boolean; json?: boolean }) => {
    const parameters = JSON.parse(options.params) as Record<string, string | boolean | string[] | Record<string, string>>;
    const evidence = await createDefaultGateway().execute({
      providerId: options.provider,
      requiredCapabilities: options.capabilities ? options.capabilities.split(",").map((item) => item.trim()) as ProviderCapability[] : undefined,
      repositoryPath: repository,
      patch: options.patch ? await fs.readFile(options.patch, "utf8") : undefined,
      testCommand: options.testCommand,
      allowExternal: options.allowExternal,
      parameters
    });
    if (options.json) {
      console.log(JSON.stringify(evidence, null, 2));
    } else {
      console.log(`${evidence.provider.label}: ${evidence.status}`);
      console.log(`Environment: ${evidence.environmentId} · cleanup ${evidence.cleanup}`);
      for (const step of evidence.steps) console.log(`- ${step.phase}: exit ${step.exitCode}, ${step.durationMs}ms ${step.command.join(" ")}`);
    }
    if (!["verified", "completed"].includes(evidence.status)) process.exitCode = 1;
  });

environment
  .command("list")
  .option("--json", "print machine-readable output")
  .action(async (options: { json?: boolean }) => {
    const records = await new TestEnvironmentManager().list();
    if (options.json) console.log(JSON.stringify(records, null, 2));
    else for (const record of records) console.log(`${record.id}  ${record.status.padEnd(8)}  ${record.evidence.length} evidence  ${record.checkoutPath}`);
  });

environment
  .command("show")
  .argument("<id>", "environment ID")
  .action(async (id: string) => {
    const record = await new TestEnvironmentManager().get(id);
    if (!record) throw Error("Environment not found");
    console.log(JSON.stringify(record, null, 2));
  });

environment
  .command("destroy")
  .argument("<id>", "environment ID")
  .action(async (id: string) => {
    const removed = await new TestEnvironmentManager().destroy(id);
    console.log(removed ? `Destroyed ${id}` : `Environment not found: ${id}`);
    if (!removed) process.exitCode = 1;
  });

program
  .command("review")
  .argument("<analysis>", "incident analysis JSON")
  .option("--json", "print machine-readable output")
  .action(async (analysisPath: string, options: { json?: boolean }) => {
    const analysis = IncidentAnalysisSchema.parse(JSON.parse(await fs.readFile(path.resolve(analysisPath), "utf8")));
    const review = buildAutonomousReview(analysis);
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
  .argument("<analysis>", "incident analysis JSON")
  .action(async (analysisPath: string) => {
    const analysis = IncidentAnalysisSchema.parse(JSON.parse(await fs.readFile(path.resolve(analysisPath), "utf8")));
    console.log(`${analysis.title}\n${analysis.summary}\n\nRoot cause: ${analysis.rootCause.filePath}:${analysis.rootCause.startLine}\nEvidence: ${analysis.evidence.length} verified references\nMode: ${analysis.provenance.mode} (${analysis.provenance.label})`);
  });

await program.parseAsync(process.argv).catch((error: unknown) => {
  console.error(`error: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
