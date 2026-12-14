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

const program = new Command()
  .name("repocausal")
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
  .option("--test-command <command>", "trusted test command for isolated patch verification")
  .option("--verify-patch", "apply the patch and run tests in an isolated checkout")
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
  .option("--test-command <command>", "trusted test command")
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

await program.parseAsync(process.argv);
