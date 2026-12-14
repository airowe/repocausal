import { promises as fs } from "node:fs";
import path from "node:path";
import {
  BenchmarkCaseManifestSchema,
  BenchmarkReportSchema,
  IncidentAnalysisSchema
} from "@/lib/contracts";
import { packRepositoryContext } from "@/lib/ingestion/pack-context";
import { scanRepository } from "@/lib/ingestion/scan-repository";
import type { DemoDataset, DemoInvestigation } from "./types";

export async function loadDemoDataset(): Promise<DemoDataset> {
  const root = process.cwd();
  const demoDirectory = path.join(root, "data", "demo");
  const filenames = await fs.readdir(demoDirectory).catch(() => [] as string[]);
  const replayDir = path.join(root, "data", "replays");
  const alternatives: DemoInvestigation["analysis"][] = [];
  for (const name of await fs.readdir(replayDir).catch(() => [] as string[])) {
    if (!name.endsWith(".json")) continue;
    const incident = IncidentAnalysisSchema.parse(JSON.parse(await fs.readFile(path.join(replayDir, name), "utf8")).incident);
    if (incident.provenance.analysisMode !== "full-context") alternatives.push(incident);
  }
  const investigations: DemoInvestigation[] = [];

  for (const filename of filenames.filter((name) => name.endsWith(".json")).sort()) {
    const raw = JSON.parse(await fs.readFile(path.join(demoDirectory, filename), "utf8"));
    const analysis = IncidentAnalysisSchema.parse(raw);
    const caseDirectory = analysis.caseId
      ? await findCaseDirectory(root, analysis.caseId)
      : null;
    const manifest = caseDirectory
      ? BenchmarkCaseManifestSchema.parse(JSON.parse(await fs.readFile(path.join(caseDirectory, "case.json"), "utf8")))
      : null;
    const sources: Record<string, string> = {};
    let retrievalPaths: string[] = [];
    if (caseDirectory) {
      for (const file of analysis.contextReceipt.filesIncluded) {
        try {
          sources[file.path] = await fs.readFile(path.join(caseDirectory, "repo", file.path), "utf8");
        } catch {
          // A generated or no-longer-present file remains visible in the receipt
          // but is omitted from the source inspector.
        }
      }
      const scan = await scanRepository(path.join(caseDirectory, "repo"));
      retrievalPaths = packRepositoryContext(scan, {
        mode: "retrieval",
        retrievalFileLimit: 2,
        bugReport: analysis.bugReport
      }).receipt.filesIncluded.map((file) => file.path);
    }
    investigations.push({ analysis, sources, manifest, retrievalPaths,
      alternatives: alternatives.filter(other => other.caseId === analysis.caseId && other.repositoryHash === analysis.repositoryHash) });
  }

  investigations.sort((a,b) => Number(b.analysis.caseId === "RC-02") - Number(a.analysis.caseId === "RC-02"));
  for (const mode of ["full-context", "retrieval"]) {
    const data = await fs.readFile(path.join(root, "data", "scale", mode + ".json"), "utf8").catch(() => null);
    if (!data) continue;
    const snapshot = JSON.parse(data);
    const analysis = IncidentAnalysisSchema.parse(snapshot.analysis);
    analysis.caseId = mode === "retrieval" ? "ZOD-01-R" : "ZOD-01";
    investigations.push({ ...snapshot, analysis });
  }
  let benchmarkReport: DemoDataset["benchmarkReport"] = null;
  try {
    benchmarkReport = BenchmarkReportSchema.parse(
      JSON.parse(await fs.readFile(path.join(root, "data", "benchmark-results", "latest.json"), "utf8"))
    );
  } catch {
    benchmarkReport = null;
  }
  return { investigations, benchmarkReport };
}

async function findCaseDirectory(root: string, caseId: string): Promise<string | null> {
  const entries = await fs.readdir(path.join(root, "benchmarks"));
  const match = entries.find((entry) => entry.startsWith(`${caseId}-`));
  return match ? path.join(root, "benchmarks", match) : null;
}
