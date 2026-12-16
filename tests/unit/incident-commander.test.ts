import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { FileJobQueue } from "@/lib/jobs/durable-queue";
import { IncidentCommander } from "@/lib/commander/incident-commander";

const tempDirs: string[] = [];
afterEach(async () => { await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))); });

describe("incident commander", () => {
  it("persists stage transitions through the durable queue", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "repocausal-commander-"));
    tempDirs.push(root);
    const queue = new FileJobQueue(root);
    const commander = new IncidentCommander(queue, {
      received: async () => ({ action: "advance", nextStage: "grouped" }),
      grouped: async () => ({ action: "advance", nextStage: "analyzing", data: { grouped: true } }),
      analyzing: async (context) => ({ action: "complete", data: { grouped: context.data.grouped } })
    });
    const start = await commander.start({ tenant: "acme", incidentId: "inc-1" });
    const first = await commander.runOnce({ workerId: "w1" });
    expect(first.outcome).toBe("advanced");
    expect(first.nextJobId).toBeTruthy();
    const second = await commander.runOnce({ workerId: "w1" });
    expect(second.outcome).toBe("advanced");
    const third = await commander.runOnce({ workerId: "w1" });
    expect(third.outcome).toBe("completed");
    expect((await queue.get(start.id))?.status).toBe("succeeded");
    expect(await queue.list()).toHaveLength(3);
  });

  it("routes approval outcomes and rejects invalid jumps", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "repocausal-commander-"));
    tempDirs.push(root);
    const queue = new FileJobQueue(root);
    const approval = new IncidentCommander(queue, { received: async () => ({ action: "approval", reason: "publish" }) });
    await approval.start({ tenant: "acme", incidentId: "inc-2" });
    expect((await approval.runOnce()).outcome).toBe("approval");
    const invalidRoot = await fs.mkdtemp(path.join(os.tmpdir(), "repocausal-commander-invalid-"));
    tempDirs.push(invalidRoot);
    const invalid = new IncidentCommander(new FileJobQueue(invalidRoot), { received: async () => ({ action: "advance", nextStage: "resolved" }) });
    await invalid.start({ tenant: "acme", incidentId: "inc-3" });
    const failed = await invalid.runOnce();
    expect(failed.outcome).toBe("failed");
    expect(failed.reason).toContain("Invalid commander transition");
  });
});
