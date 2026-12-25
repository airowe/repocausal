import { Command } from "commander";
import { promises as fs } from "node:fs";
import path from "node:path";
import {
  AnalysisModeSchema,
  BenchmarkCaseManifestSchema,
  BenchmarkReportSchema,
  type AnalysisMode,
  type BenchmarkReport,
  type BenchmarkRunMetrics
} from "../src/lib/contracts";
import { analyzeWithSavant } from "../src/lib/analysis/savant-client";
import { analyzeRepository } from "../src/lib/analysis/analysis-service";
import { scoreIncident } from "../src/lib/benchmark/scoring";
import { FileAnalysisCache, writeJsonFile } from "../src/lib/persistence/file-store";

interface Options {
  offline?: boolean;
  published?: boolean;
  live?: boolean;
  cases?: string;
  modes?: string;
  maxCalls: string;
  verifyPatches?: boolean;
}

const program = new Command()
  .option("--published", "score only the portable benchmark snapshots")
  .option("--offline", "use cached analyses only")
  .option("--live", "make authorized Savant API requests")
  .option("--cases <ids>", "comma-separated case IDs")
  .option("--modes <modes>", "comma-separated full-context,retrieval,counterfactual")
  .option("--max-calls <count>", "hard API request budget", "15")
  .option("--verify-patches", "apply patches and run tests in isolated checkouts")
  .parse();
const options = program.opts<Options>();
const live = Boolean(options.live) && !options.offline && !options.published;
const maxCalls = Math.max(0, Number(options.maxCalls));
if (!Number.isInteger(maxCalls) || maxCalls > 38) throw Error("Invalid request budget");
let calls = 0;

const root = process.cwd();
const allCaseDirs = (await fs.readdir(path.join(root, "benchmarks")))
  .filter((name) => name.startsWith("RC-"))
  .sort();
const requestedCases = options.cases ? new Set(options.cases.split(",").map((value) => value.trim().toUpperCase())) : null;
const requestedModes = options.modes
  ? new Set(options.modes.split(",").map((value) => AnalysisModeSchema.parse(value.trim())))
  : new Set<AnalysisMode>(["full-context", "retrieval", "counterfactual"]);

const runId = `bench-${new Date().toISOString().replace(/[:.]/g, "-")}`;
const runDirectory = path.join(root, "data", "benchmark-results", runId);
await fs.mkdir(path.join(runDirectory, "raw"), { recursive: true });
const runs: BenchmarkRunMetrics[] = [];
const notes: string[] = [
  "Fixtures are small, deterministic repositories. Ground truth lives outside each repository and is never packed into model context.",
  "The retrieval baseline uses the same model, prompt, and structured-output contract but limits context to the top two lexically ranked files.",
  "The counterfactual mode removes the file containing the verified root cause from an otherwise full-context package.",
  "Test score counts confirmed red-to-green repairs across all runs. Unexecuted patches earn no credit. Location overlap measures localization, not explanation quality."
];

for (const directory of allCaseDirs) {
  const caseDirectory = path.join(root, "benchmarks", directory);
  const manifest = BenchmarkCaseManifestSchema.parse(JSON.parse(await fs.readFile(path.join(caseDirectory, "case.json"), "utf8")));
  if (requestedCases && !requestedCases.has(manifest.id)) continue;
  for (const mode of requestedModes) {
    if (live && calls >= maxCalls) {
      notes.push(`API call budget of ${maxCalls} reached before ${manifest.id}/${mode}.`);
      break;
    }
    let attempted = false;
    const start = Date.now();
    try {
      const result = await analyzeRepository({
        repositoryPath: path.join(caseDirectory, "repo"),
        bugReport: manifest.bugReport,
        mode,
        offline: !live,
        cache: options.published ? new FileAnalysisCache(path.join(root, "data", "replays")) : undefined,
        authorizeRemoteAnalysis: live,
        savant: async request => {
          const count = (await fs.readFile("data/api-call-ledger.jsonl", "utf8")).trim().split("\n").length;
          if (count >= 38 || calls >= maxCalls) throw Error("Request limit reached");
          attempted = true;
          calls++;
          return analyzeWithSavant({...request, maxRetries: 0, timeoutMs: 540_000});
        },
        retrievalFileLimit: 2,
        omitPaths: mode === "counterfactual" ? [manifest.expectedRootCause.filePath] : [],
        testCommand: options.verifyPatches ? manifest.testCommand : null,
        verifyPatchResult: Boolean(options.verifyPatches),
        caseId: manifest.id,
        useMemory: false
      });

      const score = scoreIncident(result.incident, manifest);
      const metrics: BenchmarkRunMetrics = {
        caseId: manifest.id,
        mode,
        runId: `${runId}-${manifest.id}-${mode}`,
        model: result.incident.provenance.model,
        promptVersion: result.incident.provenance.promptVersion,
        schemaVersion: result.incident.provenance.schemaVersion,
        repositoryHash: result.incident.repositoryHash,
        inputTokens: result.incident.provenance.usage.inputTokens,
        outputTokens: result.incident.provenance.usage.outputTokens,
        latencyMs: result.incident.provenance.latencyMs,
        validationOutcome: result.incident.evidence.every((item) => item.verified) ? "valid" : "invalid",
        rootCauseAccuracy: score.rootCauseAccuracy,
        evidencePrecision: score.evidencePrecision,
        evidenceRecall: score.evidenceRecall,
        causalChainCoverage: score.causalChainCoverage,
        patchApplicable: score.patchApplicable,
        regressionTestPassRate: score.regressionTestPassRate,
        structuredOutputReliability: 1,
        responseHash: result.incident.provenance.responseHash,
        notes: `overall=${score.overall.toFixed(3)} cacheHit=${result.cacheHit}`
      };
      runs.push(metrics);
      await writeJsonFile(path.join(runDirectory, "raw", `${manifest.id}-${mode}.json`), {
        metrics,
        incident: result.incident
      });
      if (live && !result.cacheHit) {
        await fs.appendFile(path.join(root, "data", "api-call-ledger.jsonl"), `${JSON.stringify({
          runId: metrics.runId,
          caseId: metrics.caseId,
          mode: metrics.mode,
          model: metrics.model,
          promptVersion: metrics.promptVersion,
          schemaVersion: metrics.schemaVersion,
          repositoryHash: metrics.repositoryHash,
          inputTokens: metrics.inputTokens,
          outputTokens: metrics.outputTokens,
          latencyMs: metrics.latencyMs,
          validationOutcome: metrics.validationOutcome,
          patchApplicable: metrics.patchApplicable,
          regressionTestPassRate: metrics.regressionTestPassRate,
          responseHash: metrics.responseHash
        })}\n`);
      }
      console.log(`${manifest.id} ${mode}: overall=${score.overall.toFixed(3)} cache=${result.cacheHit}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (attempted) {
        await fs.appendFile("data/api-call-ledger.jsonl", JSON.stringify({
          runId: runId + "-" + manifest.id + "-" + mode, caseId: manifest.id, mode,
          validationOutcome: "error", latencyMs: Date.now()-start, responseHash:null,
          inputTokens:null,outputTokens:null,patchApplicable:null,regressionTestPassRate:null
        })+"\n");
      }
      notes.push(`${manifest.id}/${mode} skipped: ${message}`);
      console.warn(`${manifest.id} ${mode}: skipped (${message})`);
    }
  }
}

const report: BenchmarkReport = BenchmarkReportSchema.parse({
  generatedAt: new Date().toISOString(),
  cases: [...new Set(runs.map((run) => run.caseId))],
  modes: [...new Set(runs.map((run) => run.mode))],
  runs,
  aggregates: [...new Set(runs.map((run) => run.mode))].map((mode) => {
    const matching = runs.filter((run) => run.mode === mode);
    return {
      mode,
      runs: matching.length,
      rootCauseAccuracy: mean(matching.map((run) => run.rootCauseAccuracy)),
      evidencePrecision: mean(matching.map((run) => run.evidencePrecision)),
      evidenceRecall: mean(matching.map((run) => run.evidenceRecall)),
      causalChainCoverage: mean(matching.map((run) => run.causalChainCoverage)),
      patchApplicability: mean(matching.map((run) => run.patchApplicable ? 1 : 0)),
      regressionPassRate: mean(matching.map((run) => run.regressionTestPassRate)),
      structuredOutputReliability: mean(matching.map((run) => run.structuredOutputReliability)),
      averageInputTokens: nullableMean(matching.map((run) => run.inputTokens)),
      averageLatencyMs: nullableMean(matching.map((run) => run.latencyMs))
    };
  }),
  notes
});
await writeJsonFile(path.join(runDirectory, "report.json"), report);
await fs.writeFile(path.join(runDirectory, "report.md"), renderMarkdown(report), "utf8");
console.log(`\nWrote ${runs.length} runs to ${path.relative(root, runDirectory)}`);
if (options.published && !live && !requestedCases && !options.modes) {
  if (runs.length !== 15) {
    console.error(`Published offline replay expected 15 cached RC-01 through RC-05 runs, scored ${runs.length}.`);
    process.exit(1);
  }
  const caseIds = new Set(runs.map((run) => run.caseId));
  if (caseIds.size !== 5) {
    console.error(`Published offline replay expected five distinct RC-01 through RC-05 cases, scored ${caseIds.size}.`);
    process.exit(1);
  }
  const fullContext = report.aggregates.find((aggregate) => aggregate.mode === "full-context");
  if (!fullContext || fullContext.runs !== 5 || fullContext.rootCauseAccuracy < 1 || fullContext.patchApplicability < 1) {
    console.error("Published offline replay requires five full-context runs with 100% root-cause accuracy and patch applicability.");
    process.exit(1);
  }
}
if (!requestedCases && !options.modes) {
  await writeJsonFile(path.join(root, "data", "benchmark-results", "latest.json"), report);
}

function mean(values: number[]): number {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

function nullableMean(values: Array<number | null>): number | null {
  const present = values.filter((value): value is number => value !== null);
  return present.length ? mean(present) : null;
}

function renderMarkdown(report: BenchmarkReport): string {
  const lines = [
    "# Causehound Benchmark Report",
    "",
    `Generated: ${report.generatedAt}`,
    "",
    "| Mode | Runs | Root cause | Evidence precision | Evidence recall | Causal coverage | Patch applicable | Tests |",
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |"
  ];
  for (const aggregate of report.aggregates) {
    lines.push(`| ${aggregate.mode} | ${aggregate.runs} | ${pct(aggregate.rootCauseAccuracy)} | ${pct(aggregate.evidencePrecision)} | ${pct(aggregate.evidenceRecall)} | ${pct(aggregate.causalChainCoverage)} | ${pct(aggregate.patchApplicability)} | ${pct(aggregate.regressionPassRate)} |`);
  }
  lines.push("", "## Notes", "", ...report.notes.map((note) => `- ${note}`), "");
  return lines.join("\n");
}

function pct(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}
