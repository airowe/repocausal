import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { analyzeWithSavant } from "../src/lib/analysis/savant-client";
import { analyzeRepository } from "../src/lib/analysis/analysis-service";
import { scanRepository } from "../src/lib/ingestion/scan-repository";
import { packRepositoryContext } from "../src/lib/ingestion/pack-context";
import { writeJsonFile } from "../src/lib/persistence/file-store";

const dir = `.causehound/scale/${process.pid}/zod-v4`;
await mkdir(dir, { recursive: true });
await cp("node_modules/zod/src/v4", dir, { recursive: true });
await cp("node_modules/zod/LICENSE", dir + "/LICENSE");
const file = dir + "/core/regexes.ts";
const source = await readFile(file, "utf8");
const mutated = source.replace("{${length}}$", "{${length + 1}}$");
if (source === mutated) throw Error("Unexpected Zod revision");
await writeFile(file, mutated);
const bugReport = "Our validation service rejects an eight-character ID when using z.nanoid({ length: 8 }), yet accepts nine characters. The default validator works. Locate the cause across the public API, initializer and pattern factory. Keep the answer concise. Give each recommended test a concrete proposed file path. If no path is defensible, return an empty regressionTests array.";
const scan = await scanRepository(dir);
const retrieval = packRepositoryContext(scan, {mode:"retrieval", bugReport, retrievalFileLimit: 2});
console.log(scan.files.length, packRepositoryContext(scan).receipt.estimatedTokens, retrieval.includedFiles.map(f=>f.path));
if (process.argv.includes("--scan")) process.exit(0);
for (const mode of ["retrieval", "full-context"] as const) {
  if (process.argv.includes("--full-only") && mode !== "full-context") continue;
  if (process.argv.includes("--retrieval-only") && mode !== "retrieval") continue;
  const live = process.argv.includes("--live");
  const started = Date.now();
  const packed = packRepositoryContext(scan, {mode, bugReport, retrievalFileLimit: 2});
  try {
    const {incident, cacheHit} = await analyzeRepository({repositoryPath:dir, bugReport, savant:request=>analyzeWithSavant({...request,timeoutMs:600_000,maxRetries:0,reasoningEffort:"low"}), caseId:"ZOD-01", mode, retrievalFileLimit:2, offline:!live, authorizeRemoteAnalysis:live, useMemory:false});
    incident.provenance.mode = "cached";
    incident.provenance.promptVersion += ".scale-low-v2";
    incident.provenance.label = "Cached Savant · seeded Zod regression";
    const sources = Object.fromEntries(packed.includedFiles.filter(f=>incident.evidence.some(e=>e.filePath===f.path)||incident.causalChain.nodes.some(n=>n.filePath===f.path)||incident.rootCause.filePath===f.path).map(f=>[f.path,f.content]));
    await writeJsonFile("data/scale/"+mode+".json",{analysis:incident,sources,manifest:null,retrievalPaths:retrieval.includedFiles.map(f=>f.path)});
    console.log(mode, incident.rootCause.filePath, incident.rootCause.startLine, incident.provenance.usage);
    if (!cacheHit) await log("valid",incident.provenance);
  } catch (error) {
    if (live) await log("error", {});
    console.error(mode, error instanceof Error ? error.message : "failed");
    process.exitCode=1;
  }
  async function log(validationOutcome:string, provenance:object) {
    const {appendFile}=await import("node:fs/promises");
    await appendFile("data/api-call-ledger.jsonl",JSON.stringify({runId:"scale-"+started,caseId:"ZOD-01",repositoryHash:packed.repositoryHash,latencyMs:Date.now()-started,validationOutcome,patchApplicable:null,regressionTestPassRate:null, ...provenance, mode})+"\n");
  }
}
