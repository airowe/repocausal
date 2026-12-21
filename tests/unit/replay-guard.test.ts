import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { FileReplayGuard } from "@/lib/intake/replay-guard";

const tempDirs: string[] = [];
afterEach(async () => { await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))); });

describe("webhook replay guard", () => {
  it("atomically rejects a repeated delivery and expires it", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "repocausal-replay-"));
    tempDirs.push(root);
    let now = Date.parse("2026-12-17T12:00:00Z");
    const guard = new FileReplayGuard(root, 1_000, () => now);
    expect((await guard.checkAndRemember("delivery-1")).duplicate).toBe(false);
    expect((await guard.checkAndRemember("delivery-1")).duplicate).toBe(true);
    expect((await guard.checkAndRemember("delivery-2")).duplicate).toBe(false);
    now += 2_000;
    expect((await guard.checkAndRemember("delivery-1")).duplicate).toBe(false);
    expect((await fs.readdir(root)).every((name) => name.endsWith(".json"))).toBe(true);
  });

  it("rejects an empty replay key", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "repocausal-replay-"));
    tempDirs.push(root);
    await expect(new FileReplayGuard(root).checkAndRemember("  ")).rejects.toThrow("Replay key is required");
  });
});
