import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

// Exclusive creation reserves a slot before network I/O, including timed-out
// attempts. The local slots persist across concurrent CLI and server processes.
export async function reserveRequest(root = process.cwd()) {
  const dir = path.join(root,".repocausal","requests");
  const ceiling = Number(process.env.REPOCAUSAL_MAX_REQUESTS ?? 38);
  if (!Number.isInteger(ceiling) || ceiling < 1) throw Error("REPOCAUSAL_MAX_REQUESTS must be a positive integer");
  await mkdir(dir,{recursive:true});
  const ledger = await readFile(path.join(root,"data","api-call-ledger.jsonl"),"utf8").catch((error)=>{
    if (error.code === "ENOENT") return "";
    throw error;
  });
  const used = ledger.split("\n").filter(Boolean).length;
  for (let n=used+1;n<=ceiling;n++) {
    try {
      await writeFile(path.join(dir,String(n)), new Date().toISOString(), {flag:"wx",mode:0o600});
      return n;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
  throw Error(`Configured limit of ${ceiling} Savant attempts reached`);
}
