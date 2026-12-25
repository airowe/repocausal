import { readdir, readFile } from "node:fs/promises";
import { BenchmarkCaseManifestSchema, IncidentAnalysisSchema } from "../src/lib/contracts";
import { FileAnalysisCache, writeJsonFile } from "../src/lib/persistence/file-store";
import { analyzeRepository } from "../src/lib/analysis/analysis-service";
import { scoreIncident } from "../src/lib/benchmark/scoring";

const cache = new FileAnalysisCache();
const snapshots = new FileAnalysisCache("data/replays");
for (const dir of (await readdir("benchmarks")).filter(d=>d.startsWith("RC-")).sort()) {
  const manifest = BenchmarkCaseManifestSchema.parse(JSON.parse(await readFile("benchmarks/"+dir+"/case.json","utf8")));
  for (const mode of ["full-context","retrieval","counterfactual"] as const) {
    const args = {caseId:manifest.id,repositoryPath:"benchmarks/"+dir+"/repo",bugReport:manifest.bugReport,mode,offline:true,
      retrievalFileLimit:2,omitPaths:mode==="counterfactual"?[manifest.expectedRootCause.filePath]:[],
      verifyPatchResult:true,testCommand:manifest.testCommand,useMemory:false};
    const result = await analyzeRepository(args).catch(async error=>{
      if (!String(error).includes("No cached analysis")) throw error;
      return analyzeRepository({...args,cache:snapshots}).catch(()=>null);
    });
    if (!result) { console.log(manifest.id,mode,"unavailable"); continue; }
    const incident = IncidentAnalysisSchema.parse(result.incident);
    const record = await cache.get(result.cacheKey) ?? await snapshots.get(result.cacheKey);
    if (!record || record.responseHash!==incident.provenance.responseHash) throw Error("Replay provenance mismatch");
    const replay = {...record,incident};
    await snapshots.set(replay);
    await cache.set(replay);
    if (mode==="full-context") await writeJsonFile("data/demo/"+manifest.id+".json",incident);
    console.log(manifest.id,mode,scoreIncident(incident,manifest).rootCauseAccuracy,incident.verification?.status);
  }
}
