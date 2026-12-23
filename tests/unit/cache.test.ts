import { afterEach, describe, expect, it, vi } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { FileAnalysisCache, analysisBelongsToTenant, getAnalysisCache, PostgresAnalysisCache, readJsonFile, writeJsonFile, type CachedAnalysisRecord } from "@/lib/persistence/file-store";
import { PostgresCoordination } from "@/lib/persistence/postgres-coordination";

const tempDirs: string[] = [];
afterEach(async () => { await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))); });

describe("file analysis cache", () => {
  it("round-trips a record and rejects path-like keys", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-cache-"));
    tempDirs.push(root);
    const cache = new FileAnalysisCache(root);
    const key = "a".repeat(64);
    await cache.set({
      cacheKey: key,
      createdAt: new Date().toISOString(),
      model: "subq-savant-1.4",
      promptVersion: "p1",
      schemaVersion: "s1",
      responseHash: "response",
      latencyMs: 10,
      usage: { inputTokens: 1, outputTokens: 2, reasoningTokens: 1, cachedTokens: 0 },
      modelAnalysis: null as never,
      incident: null
    });
    expect((await cache.get(key))?.responseHash).toBe("response");
    expect(await cache.list()).toHaveLength(1);
    await expect(cache.get("../escape")).rejects.toThrow("Invalid analysis cache key");
  });
  it("binds cached analyses to a tenant and treats legacy tenantless records as default-only", () => {
    const base = record("a".repeat(64), "2026-12-23T00:00:00Z");
    expect(analysisBelongsToTenant({ ...base, tenant: "acme" }, "acme")).toBe(true);
    expect(analysisBelongsToTenant({ ...base, tenant: "acme" }, "beta")).toBe(false);
    expect(analysisBelongsToTenant(base, "default")).toBe(true);
    expect(analysisBelongsToTenant(base, "acme")).toBe(false);
  });

});

describe("PostgreSQL analysis cache", () => {
  it("validates keys, delegates writes and returns newest records first", async () => {
    const key = "b".repeat(64);
    const older = record(key, "2026-12-20T10:00:00Z");
    const newer = record("c".repeat(64), "2026-12-20T11:00:00Z");
    const coordination = {
      getAnalysisCache: vi.fn(async (candidate: string) => candidate === key ? { ...older, cacheKey: "d".repeat(64) } : null),
      putAnalysisCache: vi.fn(async () => undefined),
      listAnalysisCache: vi.fn(async () => [older, newer])
    };
    const cache = new PostgresAnalysisCache(coordination as unknown as PostgresCoordination);
    expect(await cache.get(key)).toBeNull();
    coordination.getAnalysisCache.mockResolvedValueOnce({ ...older, cacheKey: key });
    expect(await cache.get(key)).toMatchObject({ cacheKey: key, responseHash: "response" });
    await cache.set(older);
    expect(coordination.putAnalysisCache).toHaveBeenCalledWith(key, older.createdAt, older);
    expect((await cache.list()).map((item) => item.cacheKey)).toEqual([newer.cacheKey, older.cacheKey]);
    await expect(cache.get("../escape")).rejects.toThrow("Invalid analysis cache key");
  });
});

describe("analysis cache factory and JSON helpers", () => {
  it("round-trips JSON files through the shared helper", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-json-"));
    tempDirs.push(root);
    const target = path.join(root, "nested", "state.json");
    await writeJsonFile(target, { version: 1, ok: true });
    expect(await readJsonFile<{ version: number; ok: boolean }>(target)).toEqual({ version: 1, ok: true });
  });

  it("selects file storage locally or by override, and PostgreSQL with migration when configured", async () => {
    const previous = { url: process.env.CAUSEHOUND_POSTGRES_URL, dir: process.env.CAUSEHOUND_ANALYSIS_CACHE_DIR };
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-cache-factory-"));
    tempDirs.push(root);
    const migrate = vi.fn(async () => undefined);
    const spy = vi.spyOn(PostgresCoordination, "fromEnvironment").mockResolvedValue({ migrate } as unknown as PostgresCoordination);
    try {
      delete process.env.CAUSEHOUND_POSTGRES_URL;
      delete process.env.CAUSEHOUND_ANALYSIS_CACHE_DIR;
      expect(await getAnalysisCache()).toBeInstanceOf(FileAnalysisCache);
      process.env.CAUSEHOUND_POSTGRES_URL = "postgres://db/app";
      process.env.CAUSEHOUND_ANALYSIS_CACHE_DIR = root;
      expect(await getAnalysisCache()).toBeInstanceOf(FileAnalysisCache);
      delete process.env.CAUSEHOUND_ANALYSIS_CACHE_DIR;
      expect(await getAnalysisCache()).toBeInstanceOf(PostgresAnalysisCache);
      expect(migrate).toHaveBeenCalledWith("postgres://db/app");
    } finally {
      spy.mockRestore();
      if (previous.url === undefined) delete process.env.CAUSEHOUND_POSTGRES_URL; else process.env.CAUSEHOUND_POSTGRES_URL = previous.url;
      if (previous.dir === undefined) delete process.env.CAUSEHOUND_ANALYSIS_CACHE_DIR; else process.env.CAUSEHOUND_ANALYSIS_CACHE_DIR = previous.dir;
    }
  });
});

function record(cacheKey: string, createdAt: string): CachedAnalysisRecord {
  return {
    cacheKey,
    createdAt,
    model: "subq-savant-1.4",
    promptVersion: "p1",
    schemaVersion: "s1",
    responseHash: "response",
    latencyMs: 10,
    usage: { inputTokens: 1, outputTokens: 2, reasoningTokens: 0, cachedTokens: 0 },
    modelAnalysis: null as never,
    incident: null
  };
}
