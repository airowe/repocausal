import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { acquireFileLock } from "@/lib/persistence/file-lock";

const tempDirs: string[] = [];
afterEach(async () => { await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))); });

describe("file locks", () => {
  it("reclaims an expired owner and rejects an overlapping owner", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "repocausal-lock-"));
    tempDirs.push(root);
    const target = path.join(root, "state.lock");
    await fs.writeFile(target, JSON.stringify({ token: "dead", expiresAt: new Date(0).toISOString() }));
    const release = await acquireFileLock(target, { staleMs: 1_000, timeoutMs: 500 });
    await expect(acquireFileLock(target, { timeoutMs: 40, pollMs: 5 })).rejects.toThrow("Timed out");
    await release();
    const next = await acquireFileLock(target, { timeoutMs: 100 });
    await next();
  });

  it("does not remove a lock that was replaced by another owner", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "repocausal-lock-"));
    tempDirs.push(root);
    const target = path.join(root, "state.lock");
    const release = await acquireFileLock(target);
    await fs.writeFile(target, JSON.stringify({ token: "replacement", expiresAt: new Date(Date.now() + 60_000).toISOString() }));
    await release();
    expect(JSON.parse(await fs.readFile(target, "utf8")).token).toBe("replacement");
  });

  it("reclaims a lock whose recorded expiry is malformed once its file is stale", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "repocausal-lock-"));
    tempDirs.push(root);
    const target = path.join(root, "state.lock");
    await fs.writeFile(target, JSON.stringify({ token: "corrupt", expiresAt: "not-a-date" }));
    await fs.utimes(target, new Date(0), new Date(0));
    const release = await acquireFileLock(target, { staleMs: 1_000, timeoutMs: 200 });
    expect(JSON.parse(await fs.readFile(target, "utf8")).expiresAt).not.toBe("not-a-date");
    await release();
  });
});
