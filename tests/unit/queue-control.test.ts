import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { getQueueControl, setQueueControl } from "@/lib/jobs/control";
import { runWorkerLoop } from "@/lib/jobs/worker-loop";

const tempDirs: string[] = [];
afterEach(async () => { await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))); });

describe("Huse pause control", () => {
  it("persists an operator pause privately", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "repocausal-control-"));
    tempDirs.push(root);
    const file = path.join(root, "control.json");
    expect((await getQueueControl("acme", file)).paused).toBe(false);
    await setQueueControl({ paused: true, reason: "maintenance" }, "admin@example.com", "acme", file);
    expect(await getQueueControl("acme", file)).toMatchObject({ paused: true, reason: "maintenance", actor: "admin@example.com" });
    expect((await getQueueControl("other", file)).paused).toBe(false);
    expect((await fs.stat(file)).mode & 0o777).toBe(0o600);
  });

  it("does not claim new work while paused", async () => {
    let paused = true;
    let sleeps = 0;
    let processed = 0;
    const result = await runWorkerLoop({
      runOnce: async () => ({ ok: true }),
      outcome: () => "processed",
      onResult: () => { processed += 1; },
      maxJobs: 1,
      concurrency: 1,
      pollMs: 1,
      isPaused: () => paused,
      isStopped: () => false,
      sleep: async () => { sleeps += 1; if (sleeps >= 2) paused = false; }
    });
    expect(result.processed).toBe(1);
    expect(processed).toBe(1);
  });

  it("serializes concurrent tenant control updates", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "repocausal-control-"));
    tempDirs.push(root);
    const file = path.join(root, "control.json");
    await Promise.all([
      setQueueControl({ paused: true, reason: "acme" }, "acme-admin", "acme", file),
      setQueueControl({ paused: true, reason: "beta" }, "beta-admin", "beta", file)
    ]);
    expect(await getQueueControl("acme", file)).toMatchObject({ paused: true, reason: "acme" });
    expect(await getQueueControl("beta", file)).toMatchObject({ paused: true, reason: "beta" });
  });
});
