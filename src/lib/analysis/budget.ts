import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { PostgresCoordination } from "@/lib/persistence/postgres-coordination";

// PostgreSQL uses a locked slot table when configured. The file fallback uses
// exclusive creation so a slot is reserved before network I/O, including timeouts.
export async function reserveRequest(root = process.cwd()) {
  const dir = path.join(root,".causehound","requests");
  const ceiling = Number(process.env.CAUSEHOUND_MAX_REQUESTS ?? 38);
  if (!Number.isInteger(ceiling) || ceiling < 1) throw Error("CAUSEHOUND_MAX_REQUESTS must be a positive integer");
  const ledger = await readFile(path.join(root,"data","api-call-ledger.jsonl"),"utf8").catch((error)=>{
    if (error.code === "ENOENT") return "";
    throw error;
  });
  const used = ledger.split("\n").filter(Boolean).length;
  if (root === process.cwd() && process.env.CAUSEHOUND_POSTGRES_URL) {
    const coordination = await PostgresCoordination.fromEnvironment();
    if (coordination) {
      await coordination.migrate(process.env.CAUSEHOUND_POSTGRES_URL);
      return coordination.reserveRequest(ceiling, used);
    }
  }
  await mkdir(dir,{recursive:true});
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
