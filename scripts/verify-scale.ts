import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { cp, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { sha256 } from "../src/lib/hash";
import { IncidentAnalysisSchema } from "../src/lib/contracts";
import { writeJsonFile } from "../src/lib/persistence/file-store";
import { scanRepository } from "../src/lib/ingestion/scan-repository";
import { packRepositoryContext } from "../src/lib/ingestion/pack-context";

const run = promisify(execFile);
const started = Date.now();
const snapshot = "data/scale/full-context.json";
const data = JSON.parse(await readFile(snapshot,"utf8"));
const analysis = IncidentAnalysisSchema.parse(data.analysis);
const scratch = await mkdtemp(path.join(tmpdir(),"causehound-zod-"));
const repo = path.join(scratch,"zod-v4");
const env: NodeJS.ProcessEnv = {NODE_ENV:"test",HOME:scratch,PATH:"/usr/bin:/bin",GIT_CONFIG_NOSYSTEM:"1",GIT_CEILING_DIRECTORIES:scratch};
async function digest() {
  const pairs = [];
  for(const f of await readdir(repo,{recursive:true,withFileTypes:true})) {
    if (f.isDirectory()) continue;
    if (!f.isFile()) throw Error("Unexpected file");
    const name = path.join(f.parentPath,f.name);
    pairs.push([path.relative(repo,name),sha256(await readFile(name))]);
  }
  return sha256(JSON.stringify(pairs.sort()));
}
try {
  await cp("node_modules/zod/src/v4",repo,{recursive:true});
  await cp("node_modules/zod/LICENSE",path.join(repo,"LICENSE"));
  const original = await digest();
  if (original !== "b64b9b47861fabcacf69abbdb7e12362794966e091df60d129a44a3f5a099777") throw Error("Unreviewed upstream revision");
  const target = path.join(repo,"core/regexes.ts");
  const source = await readFile(target,"utf8");
  await writeFile(target,source.replace("{${length}}$","{${length + 1}}$"));
  const scan=await scanRepository(repo);
  if(packRepositoryContext(scan).repositoryHash!==analysis.repositoryHash) throw Error("Scale tree differs from receipt");
  await writeFile(path.join(scratch,"package.json"),'{"type":"module"}');
  const check = async () => {
    const {stdout}=await run(process.execPath,["--import",import.meta.resolve("tsx"),"--input-type=module","-e",`
      import { nanoid } from "./zod-v4/index.ts";
      console.log(JSON.stringify([nanoid({length:8}).safeParse("abcd1234").success,
        nanoid({length:8}).safeParse("abcd12345").success,
        nanoid().safeParse("a".repeat(21)).success]));
    `],{cwd:scratch,env,timeout:30000});
    return stdout.trim();
  };
  const before=await check();
  const patch = path.join(scratch,"candidate.patch");
  await writeFile(patch,analysis.patch.diff.trimEnd()+"\n");
  await run("git",["apply","--no-index","--recount",patch],{cwd:repo,env,timeout:10000});
  if(await digest()!==original) throw Error("Proposed tree differs from upstream. Refusing execution.");
  const after=await check();
  if(before!=="[false,true,true]"||after!=="[true,false,true]") throw Error("Unexpected behavior "+before+" "+after);
  analysis.verification={status:"passed",patchApplied:true,testsRun:true,command:"pnpm tsx scripts/verify-scale.ts",exitCode:0,
    failingBefore:true,passingAfter:true,stdout:"Accepted [8 characters, 9 characters, default 21]\nBefore "+before+"\nAfter  "+after+"\nRestored upstream tree SHA-256 "+original,
    stderr:"",durationMs:Date.now()-started,isolatedPath:path.basename(scratch),checkedAt:new Date().toISOString()};
  await writeJsonFile(snapshot,{...data,analysis});
  await writeJsonFile("public/zod-sources.json", Object.fromEntries(scan.files.map(file=>[file.path,file.content])));
  console.log(analysis.verification.stdout);
} finally { await rm(scratch,{recursive:true,force:true}); }
