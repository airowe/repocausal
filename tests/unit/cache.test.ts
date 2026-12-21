import { afterEach, describe, expect, it, vi } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { FileAnalysisCache, PostgresAnalysisCache, type CachedAnalysisRecord } from "@/lib/persistence/file-store";
import type { PostgresCoordination } from "@/lib/persistence/postgres-coordination";

const tempDirs: string[] = [];
afterEach(async () => { await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))); });

describe("file analysis cache", () => {
  it("round-trips a record and rejects path-like keys", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "repocausal-cache-"));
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
