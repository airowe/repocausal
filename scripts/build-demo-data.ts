import { promises as fs } from "node:fs";
import path from "node:path";
import { BenchmarkCaseManifestSchema } from "../src/lib/contracts";
import { verifyPatch } from "../src/lib/analysis/verify-patch";
import { buildFixtureAnalysisFromManifest } from "../src/lib/demo/build-fixture-analysis";
import { writeJsonFile } from "../src/lib/persistence/file-store";

const root = process.cwd();
const benchmarkDirs = (await fs.readdir(path.join(root, "benchmarks")))
  .filter((name) => name.startsWith("RC-"))
  .sort();
const summaries: Array<{ id: string; verification: string; file: string }> = [];

for (const directory of benchmarkDirs) {
  const caseDirectory = path.join(root, "benchmarks", directory);
  const manifest = BenchmarkCaseManifestSchema.parse(
    JSON.parse(await fs.readFile(path.join(caseDirectory, "case.json"), "utf8"))
  );
  const analysis = await buildFixtureAnalysisFromManifest(manifest, caseDirectory);
  const verification = await verifyPatch({
    repositoryPath: path.join(caseDirectory, "repo"),
    diff: analysis.patch.diff,
    testCommand: manifest.testCommand
  });
  analysis.verification = verification;
  const target = path.join(root, "data", "demo", `${manifest.id}.json`);
  await writeJsonFile(target, analysis);
  summaries.push({ id: manifest.id, verification: verification.status, file: path.relative(root, target) });
}

console.table(summaries);
