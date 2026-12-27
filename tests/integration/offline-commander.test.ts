import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { FileJobQueue } from "@/lib/jobs/durable-queue";
import { IncidentCommander } from "@/lib/commander/incident-commander";
import { createOfflineCommanderHandlers } from "@/lib/commander/offline-handlers";

const tempDirs: string[] = [];
const originalRoot = process.env.CAUSEHOUND_ROOT;
beforeEach(() => { delete process.env.CAUSEHOUND_ROOT; });
afterEach(async () => {
  if (originalRoot === undefined) delete process.env.CAUSEHOUND_ROOT;
  else process.env.CAUSEHOUND_ROOT = originalRoot;
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe("offline incident commander", () => {
  it("runs real local stages and stops at human approval", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-commander-agent-"));
    tempDirs.push(root);
    const queue = new FileJobQueue(root);
    const commander = new IncidentCommander(queue, createOfflineCommanderHandlers({ analysisPath: "data/demo/RC-02.json" }));
    await commander.start({ tenant: "acme", incidentId: "incident-1" });
    let outcome = "";
    for (let step = 0; step < 8 && outcome !== "approval"; step += 1) outcome = (await commander.runOnce({ workerId: "agent" })).outcome;
    expect(outcome).toBe("approval");
    expect((await commander.runOnce({ workerId: "agent" })).outcome).toBe("waiting");
    const approved = await commander.approve("incident-1", "admin@example.com", "acme");
    expect(approved).toBeTruthy();
    expect(await commander.approve("incident-1", "admin@example.com", "acme")).toEqual(approved);
    expect((await commander.runOnce({ workerId: "agent" })).outcome).toBe("completed");
  }, 15_000);

  it("loads a job-supplied analysis path without a worker default file", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-commander-job-path-"));
    tempDirs.push(root);
    const queue = new FileJobQueue(root);
    const commander = new IncidentCommander(queue, createOfflineCommanderHandlers());
    const analysisPath = path.resolve("data/demo/RC-02.json");
    await commander.start({ tenant: "acme", incidentId: "incident-2", data: { analysisPath } });
    let outcome = "";
    for (let step = 0; step < 8 && outcome !== "approval"; step += 1) outcome = (await commander.runOnce({ workerId: "agent" })).outcome;
    expect(outcome).toBe("approval");
  }, 15_000);
});
