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
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-memory-"));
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
    await memory.remember(IncidentAnalysisSchema.parse(JSON.parse(await fs.readFile("data/demo/RC-05.json", "utf8"))), "acme");
    const paraphrase = await memory.search({ tenant: "acme", query: "after updating email the profile still shows the previous value until process restart", limit: 1 });
    expect(paraphrase[0]?.caseId).toBe("RC-02");
    expect((await memory.list("acme"))[0]?.bugReport.length).toBeGreaterThan(0);
    await memory.remember({ ...cache, title: "token ghp_abcdefghijklmnopqrstuvwxyz12", summary: "api_key = sk-abcdefghijklmnopqrstuvwxyz1234", bugReport: "leak ghp_abcdefghijklmnopqrstuvwxyz12" }, "acme");
    const stored = JSON.stringify(await memory.list("acme"));
    expect(stored).not.toContain("ghp_abcdefghijklmnopqrstuvwxyz12");
    expect(stored).not.toContain("sk-abcdefghijklmnopqrstuvwxyz1234");
    expect((await fs.stat(path.join(root, "memory.json"))).mode & 0o777).toBe(0o600);
  });

  it("loads older causal records that were stored without a bug report", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-memory-legacy-"));
    tempDirs.push(root);
    const file = path.join(root, "memory.json");
    await fs.writeFile(file, JSON.stringify({
      version: 1,
      entries: [{
        id: "legacy",
        tenant: "acme",
        rememberedAt: new Date().toISOString(),
        caseId: "RC-02",
        title: "updateUser bypasses cache invalidation",
        rootCausePath: "src/services/user-service.ts",
        summary: "cache invalidation missing",
        evidencePaths: [],
        vector: { cache: 1 }
      }]
    }), { mode: 0o600 });
    const memory = new CausalMemory(file);
    expect((await memory.list("acme"))[0]).toMatchObject({ id: "legacy", bugReport: "" });
  });

  it("serializes concurrent remembers so one writer cannot erase another", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-memory-"));
    tempDirs.push(root);
    const memory = new CausalMemory(path.join(root, "memory.json"));
    const base = IncidentAnalysisSchema.parse(JSON.parse(await fs.readFile("data/demo/RC-02.json", "utf8")));
    await Promise.all(Array.from({ length: 8 }, (_, index) => memory.remember({ ...base, caseId: `concurrent-${index}`, title: `${base.title} ${index}` }, "acme")));
    expect(await memory.list("acme")).toHaveLength(8);
  });
  it("caps each tenant separately in file mode so one tenant cannot evict another", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-memory-cap-"));
    tempDirs.push(root);
    const file = path.join(root, "memory.json");
    const analysis = IncidentAnalysisSchema.parse(JSON.parse(await fs.readFile("data/demo/RC-02.json", "utf8")));
    const entry = (id: string, tenant: string, offset: number) => ({
      id, tenant, rememberedAt: new Date(Date.UTC(2026, 0, 1, 0, 0, offset)).toISOString(),
      caseId: id, title: id, rootCausePath: "src/a.ts", summary: "summary", evidencePaths: [], vector: { test: 1 }
    });
    const entries = [
      ...Array.from({ length: 1_999 }, (_, index) => entry(`acme-${index}`, "acme", index)),
      entry("beta-oldest", "beta", 0)
    ];
    await fs.writeFile(file, JSON.stringify({ version: 1, entries }), { mode: 0o600 });
    const memory = new CausalMemory(file);
    await memory.remember(analysis, "acme");
    expect(await memory.list("beta")).toHaveLength(1);
    expect(await memory.list("acme")).toHaveLength(2_000);

    await fs.writeFile(file, JSON.stringify({
      version: 1,
      entries: [
        ...Array.from({ length: 2_000 }, (_, index) => entry(`beta-${index}`, "beta", index)),
        entry("acme-first", "acme", 0)
      ]
    }), { mode: 0o600 });
    await memory.remember(analysis, "beta");
    expect(await memory.list("acme")).toHaveLength(1);
    expect(await memory.list("beta")).toHaveLength(2_000);
  });

});
