import { it, expect } from "vitest";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { reserveRequest } from "@/lib/analysis/budget";

it("reserves the final two attempts atomically across simultaneous callers", async ()=>{
  const root=await mkdtemp(join(tmpdir(),"rc-budget-"));
  try {
    await mkdir(join(root,"data"));
    await writeFile(join(root,"data/api-call-ledger.jsonl"),"{}\n".repeat(36));
    const outcomes = await Promise.allSettled(Array.from({length:5},()=>reserveRequest(root)));
    expect(outcomes.filter(r=>r.status==="fulfilled")).toHaveLength(2);
    await expect(reserveRequest(root)).rejects.toThrow("38");
  } finally { await rm(root,{recursive:true,force:true}); }
});
