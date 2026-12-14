import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { FileAnalysisCache } from "@/lib/persistence/file-store";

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
