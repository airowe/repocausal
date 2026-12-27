import { promises as fs } from "node:fs";
import path from "node:path";
import type { Command } from "commander";
import { IncidentAnalysisSchema } from "../../src/lib/contracts";
import { CausalMemory } from "../../src/lib/memory/causal-memory";
import { OperatorMemory } from "../../src/lib/memory/operator-memory";
import { extractCodebaseProfile, extractPracticeProfile } from "../../src/lib/memory/practice-extract";
import { scanRepository } from "../../src/lib/ingestion/scan-repository";
import { packRepositoryContext } from "../../src/lib/ingestion/pack-context";
import { getJobQueue } from "../../src/lib/jobs/queue-factory";
import { auditToMarkdown, collectAuditEntries } from "../../src/lib/audit/export";
import { EvidenceLedger } from "../../src/lib/audit/evidence-ledger";
import { EnvironmentSetupError, TestEnvironmentManager } from "../../src/lib/environments/test-environment";
import { serveMcp } from "../../src/lib/mcp/server";
import { symbolicateAppleAddresses } from "../../src/lib/mobile/apple-symbolication";
import { symbolicateFlutterStack } from "../../src/lib/mobile/flutter-symbolication";
import { ArtifactQuarantine } from "../../src/lib/mobile/artifact-quarantine";
import { createDefaultGateway } from "../../src/lib/execution/adapters";
import type { ProviderCapability } from "../../src/lib/execution/types";
import { backupPostgres, restorePostgres } from "../../src/lib/db/postgres-backup";
import { PostgresCoordination } from "../../src/lib/persistence/postgres-coordination";
import { pruneExpiredSecurityRecords } from "../../src/lib/maintenance/security-retention";
import { getTenantPolicy } from "../../src/lib/tenants/policy";
import { authSettings } from "../../src/lib/runtime/settings";
import { parseTimeout } from "./timeout";

export function registerOperationsCommands(program: Command): void {
const mcp = program.command("mcp").description("Model Context Protocol integration");

mcp
  .command("serve")
  .description("Serve Causehound MCP tools over stdio")
  .action(() => serveMcp());

const jobs = program.command("jobs").description("Durable Huse job administration");

jobs
  .command("prune")
  .description("Remove old succeeded or dead Huse jobs")
  .option("--days <count>", "terminal-job retention in days", process.env.CAUSEHOUND_JOB_RETENTION_DAYS ?? "30")
  .action(async (options: { days: string }) => {
    const removed = await (await getJobQueue()).pruneCompleted(Number(options.days));
    console.log(`Removed ${removed} terminal job(s).`);
  });

const postgres = program.command("postgres").description("PostgreSQL backup and restore");

postgres
  .command("backup")
  .description("Create a checksummed PostgreSQL custom-format backup")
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
  .description("Verify and restore a PostgreSQL backup into an exact target database")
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

const memory = program.command("memory").description("Remember incidents and inspect coding-practice and codebase memory");

memory
  .command("remember")
  .description("Remember an incident analysis in causal memory")
  .argument("<analysis>", "incident analysis JSON")
  .option("--tenant <tenant>", "tenant", authSettings().tenant)
  .option("--json", "print machine-readable output")
  .action(async (analysisPath: string, options: { tenant: string; json?: boolean }) => {
    const analysis = IncidentAnalysisSchema.parse(JSON.parse(await fs.readFile(path.resolve(analysisPath), "utf8")));
    const entry = await new CausalMemory().remember(analysis, options.tenant);
    console.log(options.json ? JSON.stringify(entry, null, 2) : `Remembered ${entry.caseId ?? entry.id} for tenant ${entry.tenant}`);
  });

memory
  .command("search")
  .description("Search tenant-scoped causal memory for similar incidents")
  .argument("<query>", "natural-language symptom or file hint")
  .option("--tenant <tenant>", "tenant", authSettings().tenant)
  .option("--limit <count>", "maximum matches", "8")
  .option("--json", "print machine-readable output")
  .action(async (query: string, options: { tenant: string; limit: string; json?: boolean }) => {
    const matches = await new CausalMemory().search({ tenant: options.tenant, query, limit: Number(options.limit) });
    if (options.json) console.log(JSON.stringify(matches, null, 2));
    else for (const match of matches) console.log(`${(match.score * 100).toFixed(1)}%  ${match.caseId ?? match.id}  ${match.title}  ${match.rootCausePath}`);
  });

memory
  .command("refresh")
  .description("Scan a repository and store lint rules, coding practices and codebase memory")
  .argument("<repository>", "repository directory")
  .option("--tenant <tenant>", "tenant", authSettings().tenant)
  .option("--json", "print machine-readable output")
  .action(async (repository: string, options: { tenant: string; json?: boolean }) => {
    const scan = await scanRepository(path.resolve(repository));
    const packed = packRepositoryContext(scan, { mode: "full-context" });
    const operator = new OperatorMemory();
    const practice = await operator.rememberPractice(await extractPracticeProfile(scan, packed.repositoryHash), options.tenant);
    const codebase = await operator.rememberCodebase(extractCodebaseProfile(scan, packed.repositoryHash), options.tenant);
    const payload = { practice, codebase };
    console.log(options.json ? JSON.stringify(payload, null, 2) : `Remembered ${practice.conventions.length} practice(s) and ${codebase.languages.length} language(s) for ${scan.name}`);
  });

memory
  .command("show")
  .description("Show tenant-scoped practice, codebase and outcome memory")
  .option("--tenant <tenant>", "tenant", authSettings().tenant)
  .option("--json", "print machine-readable output")
  .action(async (options: { tenant: string; json?: boolean }) => {
    const payload = await new OperatorMemory().list(options.tenant);
    if (options.json) console.log(JSON.stringify(payload, null, 2));
    else {
      console.log(`Practices: ${payload.practices.length}`);
      for (const item of payload.practices) console.log(`- ${item.repositoryName}  ${item.conventions.slice(0, 4).join("; ") || "no conventions"}`);
      console.log(`Codebases: ${payload.codebases.length}`);
      console.log(`Outcomes: ${payload.outcomes.length}`);
      for (const item of payload.outcomes.slice(0, 8)) console.log(`- ${item.title}  ${item.lesson}`);
    }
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

const audit = program.command("audit").description("Export incident and retention audit records");

audit
  .command("verify")
  .description("Verify the evidence ledger hash chain and checkpoint")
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
  .description("Sign an attestation of the verified evidence ledger head")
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
  .description("Export incident status, deletion and evidence-ledger audit records")
  .option("--out <file>", "write the export")
  .option("--json", "emit JSON instead of Markdown")
  .option("--tenant <tenant>", "limit export to one tenant")
  .action(async (options: { out?: string; json?: boolean; tenant?: string }) => {
    const entries = await collectAuditEntries(options.tenant ? { tenant: options.tenant } : undefined);
    const content = options.json ? JSON.stringify(entries, null, 2) + "\n" : auditToMarkdown(entries);
    if (options.out) {
      await fs.mkdir(path.dirname(path.resolve(options.out)), { recursive: true });
      await fs.writeFile(path.resolve(options.out), content, "utf8");
      console.log(`Wrote ${entries.length} audit entries to ${options.out}`);
    } else {
      process.stdout.write(content);
    }
  });

audit
  .command("prune")
  .description("remove the oldest contiguous evidence ledger prefix older than a retention window")
  .requiredOption("--days <count>", "retention window in days")
  .option("--json", "print machine-readable output")
  .action(async (options: { days: string; json?: boolean }) => {
    const result = await new EvidenceLedger().prune(Number(options.days));
    if (options.json) console.log(JSON.stringify(result, null, 2));
    else console.log(`Pruned ${result.pruned} evidence ledger entry(ies), retained ${result.retained}. Checkpoint sequence: ${result.prunedThroughSequence}.`);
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
  .option("--setup-command <command>", "trusted command to run once in the checkout first, such as a dependency install")
  .option("--setup-timeout <ms>", "setup command timeout in milliseconds", "600000")
  .option("--cleanup", "destroy the environment after recording evidence")
  .option("--json", "print machine-readable output")
  .action(async (repository: string, options: { patch: string; testCommand: string; timeout: string; setupCommand?: string; setupTimeout: string; cleanup?: boolean; json?: boolean }) => {
    const timeoutMs = parseTimeout("--timeout", options.timeout);
    const setupTimeoutMs = parseTimeout("--setup-timeout", options.setupTimeout);
    const manager = new TestEnvironmentManager();
    const record = await manager.redGreen({
      repositoryPath: repository,
      patch: await fs.readFile(options.patch, "utf8"),
      testCommand: options.testCommand,
      timeoutMs,
      setupCommand: options.setupCommand,
      setupTimeoutMs
    }).catch(async (error: unknown) => {
      if (options.cleanup && error instanceof EnvironmentSetupError) await manager.destroy(error.environmentId);
      throw error;
    });
    if (options.json) {
      console.log(JSON.stringify(record, null, 2));
    } else {
      console.log(`Environment ${record.id}: ${record.status}`);
      console.log(`Checkout: ${record.checkoutPath}`);
      console.log(`Repository hash: ${record.repositoryHash}`);
      for (const evidence of record.evidence) console.log(`- ${evidence.phase}: ${evidence.passed ? "pass" : "fail"} (exit ${evidence.exitCode}, ${evidence.durationMs}ms)`);
      if (record.hint) console.error(record.hint);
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
  .action(async (repository: string, options: { provider?: string; capabilities?: string; tenant?: string; params: string; patch?: string; testCommand?: string; allowExternal?: boolean; json?: boolean }) => {
    const parameters = JSON.parse(options.params) as Record<string, string | boolean | string[] | Record<string, string>>;
    const tenant = options.tenant?.trim() || authSettings().tenant;
    const policy = await getTenantPolicy(tenant);
    const evidence = await createDefaultGateway().execute({
      providerId: options.provider,
      requiredCapabilities: options.capabilities ? options.capabilities.split(",").map((item) => item.trim()) as ProviderCapability[] : undefined,
      allowedProviderIds: policy.allowedProviders,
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
}
