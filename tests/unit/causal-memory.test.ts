import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { IncidentAnalysisSchema } from "@/lib/contracts";
import { CausalMemory } from "@/lib/memory/causal-memory";

const tempDirs: string[] = [];
afterEach(async () => { await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))); });

describe("causal memory", () => {
  it("ranks similar incidents, isolates tenants, and deduplicates by response", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "repocausal-memory-"));
    tempDirs.push(root);
    const memory = new CausalMemory(path.join(root, "memory.json"));
    const cache = IncidentAnalysisSchema.parse(JSON.parse(await fs.readFile("data/demo/RC-02.json", "utf8")));
    const config = IncidentAnalysisSchema.parse(JSON.parse(await fs.readFile("data/demo/RC-01.json", "utf8")));
    await memory.remember(cache, "acme");
    await memory.remember(cache, "acme");
    await memory.remember(config, "acme");
    await memory.remember(config, "other");
    expect(await memory.list("acme")).toHaveLength(2);
    const results = await memory.search({ tenant: "acme", query: "stale cache after user update", limit: 1 });
    expect(results[0]?.title).toContain("cache");
    expect(results[0]?.tenant).toBe("acme");
    expect(results[0]?.score).toBeGreaterThan(0);
    expect((await fs.stat(path.join(root, "memory.json"))).mode & 0o777).toBe(0o600);
  });

  it("serializes concurrent remembers so one writer cannot erase another", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "repocausal-memory-"));
    tempDirs.push(root);
    const memory = new CausalMemory(path.join(root, "memory.json"));
    const base = IncidentAnalysisSchema.parse(JSON.parse(await fs.readFile("data/demo/RC-02.json", "utf8")));
    await Promise.all(Array.from({ length: 8 }, (_, index) => memory.remember({ ...base, caseId: `concurrent-${index}`, title: `${base.title} ${index}` }, "acme")));
    expect(await memory.list("acme")).toHaveLength(8);
  });
});
