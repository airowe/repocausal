import { promises as fs } from "node:fs";
import path from "node:path";
import {
  BenchmarkCaseManifestSchema,
  BenchmarkReportSchema,
  IncidentAnalysisSchema,
  PatchCritiqueSchema,
  type BenchmarkReport,
  type PatchCritique
} from "@/lib/contracts";
import { packRepositoryContext } from "@/lib/ingestion/pack-context";
import { scanRepository } from "@/lib/ingestion/scan-repository";
import { metricsSettings } from "@/lib/runtime/settings";
import type { DemoDataset, DemoInvestigation } from "./types";
import type { OwnershipReport } from "@/lib/ownership/ownership";

let cachedDataset: Promise<DemoDataset> | null = null;

export function loadDemoDataset(): Promise<DemoDataset> {
  if (metricsSettings().disableDataCache) return loadDemoDatasetUncached();
  cachedDataset ??= loadDemoDatasetUncached();
  return cachedDataset;
}

export async function loadBenchmarkReport(): Promise<BenchmarkReport | null> {
  try {
    return BenchmarkReportSchema.parse(
      JSON.parse(await fs.readFile(path.join(process.cwd(), "data", "benchmark-results", "latest.json"), "utf8"))
    );
  } catch {
    return null;
  }
}

async function loadDemoDatasetUncached(): Promise<DemoDataset> {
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
  const variantDir = path.join(root, "data", "variants");
  for (const name of await fs.readdir(variantDir).catch(() => [] as string[])) {
    if (!name.endsWith(".json")) continue;
    alternatives.push(IncidentAnalysisSchema.parse(JSON.parse(await fs.readFile(path.join(variantDir, name), "utf8"))));
  }
  const criticDir = path.join(root, "data", "critics");
  const critics: PatchCritique[] = [];
  for (const name of await fs.readdir(criticDir).catch(() => [] as string[])) {
    if (name.endsWith(".json")) critics.push(PatchCritiqueSchema.parse(JSON.parse(await fs.readFile(path.join(criticDir, name), "utf8"))));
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
    let ownership: OwnershipReport | null = null;
    if (caseDirectory) {
      const scan = await scanRepository(path.join(caseDirectory, "repo"));
      const byPath = new Map(scan.files.map(file=>[file.path,file]));
      for (const file of analysis.contextReceipt.filesIncluded) {
        const source = byPath.get(file.path);
        if (source?.sha256 !== file.sha256) throw Error("Replay source has changed: " + file.path);
        sources[file.path] = source.content;
      }
      retrievalPaths = packRepositoryContext(scan, {
        mode: "retrieval",
        retrievalFileLimit: 2,
        bugReport: analysis.bugReport
      }).receipt.filesIncluded.map((file) => file.path);
      try { ownership = JSON.parse(await fs.readFile(path.join(root, "data", "ownership", `${analysis.caseId}.json`), "utf8")) as OwnershipReport; } catch { ownership = null; }
    }
    investigations.push({ analysis, sources, manifest, retrievalPaths,
      alternatives: alternatives.filter(other => other.caseId === analysis.caseId && other.repositoryHash === analysis.repositoryHash),
      critic: critics.find((critic) => critic.caseId === analysis.caseId) ?? null,
      ownership });
  }

  investigations.sort((a,b) => Number(b.analysis.caseId === "RC-02") - Number(a.analysis.caseId === "RC-02"));
  const scaleFile = path.join(root, "data", "scale", "full-context.json");
  const data = await fs.readFile(scaleFile, "utf8").catch(() => null);
  if (data) {
    const snapshot = JSON.parse(data);
    const analysis = IncidentAnalysisSchema.parse(snapshot.analysis);
    const limited = await fs.readFile(path.join(root, "data", "scale", "retrieval.json"), "utf8").catch(() => null);
    const retrieval = limited ? JSON.parse(limited) : null;
    const other = retrieval ? IncidentAnalysisSchema.parse(retrieval.analysis) : null;
    if (other && other.repositoryHash !== analysis.repositoryHash) throw Error("Scale replay tree mismatch");
    investigations.unshift({ ...snapshot, analysis, sources: {...snapshot.sources,...retrieval?.sources}, alternatives: other ? [other] : [], critic: critics.find((critic) => critic.caseId === analysis.caseId) ?? null });
  }
  return { investigations, benchmarkReport: await loadBenchmarkReport() };
}

async function findCaseDirectory(root: string, caseId: string): Promise<string | null> {
  const entries = await fs.readdir(path.join(root, "benchmarks")).catch(() => [] as string[]);
  const match = entries.find((entry) => entry.startsWith(`${caseId}-`));
  return match ? path.join(root, "benchmarks", match) : null;
}
