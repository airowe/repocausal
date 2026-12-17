import { promises as fs } from "node:fs";
import path from "node:path";
import { BenchmarkCaseManifestSchema } from "../src/lib/contracts";
import { collectOwnership } from "../src/lib/ownership/ownership";
import { writeJsonFile } from "../src/lib/persistence/file-store";

for (const directory of (await fs.readdir("benchmarks")).filter((name) => name.startsWith("RC-")).sort()) {
  const base = path.join("benchmarks", directory);
  const manifest = BenchmarkCaseManifestSchema.parse(JSON.parse(await fs.readFile(path.join(base, "case.json"), "utf8")));
  const report = await collectOwnership({ repositoryPath: path.join(base, "repo"), filePath: manifest.expectedRootCause.filePath, startLine: manifest.expectedRootCause.startLine, endLine: manifest.expectedRootCause.endLine, incidentTitle: manifest.title });
  await writeJsonFile(path.join("data", "ownership", `${manifest.id}.json`), report);
  console.log(manifest.id, report.owners.length, report.rollback.length);
}
