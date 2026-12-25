import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { FileJobQueue } from "@/lib/jobs/durable-queue";

const tempDirs: string[] = [];
afterEach(async () => { await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))); });

describe("durable investigation queue", () => {
  it("leases a job, records success, retries failures and dead-letters", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-jobs-"));
    tempDirs.push(root);
    let now = Date.parse("2026-12-16T12:00:00Z");
    const queue = new FileJobQueue(root, () => now);
    const job = await queue.enqueue({ type: "investigate", tenant: "acme", payload: { incident: "a" }, maxAttempts: 2 });
    const claimed = await queue.claim({ workerId: "worker-a", leaseMs: 1_000 });
    expect(claimed?.id).toBe(job.id);
    expect(claimed?.attempts).toBe(1);
    expect(await queue.claim({ workerId: "worker-b" })).toBeNull();
    now += 2_000;
    const reclaimed = await queue.claim({ workerId: "worker-b", leaseMs: 1_000 });
    expect(reclaimed?.attempts).toBe(2);
    expect((await queue.fail(job.id, "worker-b", "boom"))?.status).toBe("dead");
    expect((await queue.get(job.id))?.lastError).toBe("boom");
  });

  it("runs a handler once and persists the result", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-jobs-"));
    tempDirs.push(root);
    const queue = new FileJobQueue(root);
    const job = await queue.enqueue({ type: "review", tenant: "acme", payload: { value: 2 } });
    const run = await queue.runOnce(async (claimed) => (claimed.payload as { value: number }).value * 3, { workerId: "w" });
    expect(run.outcome).toBe("succeeded");
    expect(run.result).toBe(6);
    expect((await queue.get(job.id))?.status).toBe("succeeded");
    expect((await queue.get(job.id))?.result).toBe(6);
  });

  it("renews a running lease so a long handler is not claimed twice", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-jobs-"));
    tempDirs.push(root);
    const queue = new FileJobQueue(root);
    await queue.enqueue({ type: "slow", tenant: "acme", payload: {} });
    const run = queue.runOnce(async () => {
      await new Promise((resolve) => setTimeout(resolve, 500));
      return "complete";
    }, { workerId: "worker-a", leaseMs: 300 });
    await new Promise((resolve) => setTimeout(resolve, 350));
    expect(await queue.claim({ workerId: "worker-b", leaseMs: 300 })).toBeNull();
    expect(await run).toMatchObject({ outcome: "succeeded", result: "complete" });
  });

  it("keeps a persistent index current across writes", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-jobs-"));
    tempDirs.push(root);
    const now = Date.parse("2026-12-20T12:00:00Z");
    const queue = new FileJobQueue(root, () => now);
    await queue.enqueue({ type: "one", tenant: "acme", payload: {} });
    expect((await queue.snapshot({ tenant: "acme" })).jobs).toHaveLength(1);
    await queue.enqueue({ type: "two", tenant: "acme", payload: {} });
    expect((await queue.snapshot({ tenant: "acme" })).jobs).toHaveLength(2);
    const index = JSON.parse(await fs.readFile(path.join(root, "jobs.index.json"), "utf8"));
    expect(index.version).toBe(2);
    expect(Object.keys(index.jobs)).toHaveLength(2);
  });


  it("summarizes queue state by tenant and lists approvals from the index", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-jobs-summary-"));
    tempDirs.push(root);
    const now = Date.parse("2026-12-23T12:00:00Z");
    const queue = new FileJobQueue(root, () => now);
    await queue.enqueue({ type: "inspect", tenant: "acme", payload: { stage: "awaiting-approval", incidentId: "incident-1" } });
    await queue.enqueue({ type: "inspect", tenant: "acme", payload: { stage: "received" } });
    await queue.enqueue({ type: "inspect", tenant: "beta", payload: { stage: "received" } });

    const summary = await queue.summary();
    expect(summary.countsByTenant).toMatchObject({ acme: { queued: 2 }, beta: { queued: 1 } });
    expect(summary.oldestActiveByTenant.acme).toBe(new Date(now).toISOString());
    expect(summary.approvalsByTenant.acme).toMatchObject({ count: 1, oldestAt: new Date(now).toISOString() });
    expect(await queue.listApprovals({ tenant: "acme" })).toMatchObject([{ tenant: "acme", incidentId: "incident-1" }]);
    expect(await queue.listApprovals({ tenant: "beta" })).toEqual([]);
    expect(await queue.listByIncident({ tenant: "acme", incidentId: "incident-1" })).toHaveLength(1);
    expect(await queue.listByIncident({ tenant: "beta", incidentId: "incident-1" })).toEqual([]);
  });

  it("rebuilds a missing or corrupt index from job files", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-jobs-"));
    tempDirs.push(root);
    const job = await new FileJobQueue(root).enqueue({ type: "recover", tenant: "acme", payload: {} });
    await fs.writeFile(path.join(root, "jobs.index.json"), "corrupt", { mode: 0o600 });
    expect((await new FileJobQueue(root).list()).map((item) => item.id)).toEqual([job.id]);
    await fs.rm(path.join(root, "jobs.index.json"));
    expect((await new FileJobQueue(root).list()).map((item) => item.id)).toEqual([job.id]);
    await fs.writeFile(path.join(root, "jobs.index.json"), JSON.stringify({ version: 1, jobs: { broken: {} } }), { mode: 0o600 });
    expect((await new FileJobQueue(root).list()).map((item) => item.id)).toEqual([job.id]);
  });

  it("keeps a durable job when an index write fails and rebuilds later", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-jobs-"));
    tempDirs.push(root);
    const queue = new FileJobQueue(root);
    await queue.enqueue({ type: "first", tenant: "acme", payload: {} });
    const indexPath = path.join(root, "jobs.index.json");
    await fs.rm(indexPath);
    await fs.mkdir(indexPath);
    const second = await queue.enqueue({ type: "second", tenant: "acme", payload: {} });
    expect(await queue.get(second.id)).toMatchObject({ id: second.id, type: "second" });
    await fs.rm(indexPath, { recursive: true, force: true });
    expect((await new FileJobQueue(root).list()).map((job) => job.id)).toContain(second.id);
  });

  it("claims the highest-priority eligible job first", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-jobs-"));
    tempDirs.push(root);
    const queue = new FileJobQueue(root);
    const low = await queue.enqueue({ type: "low", tenant: "acme", payload: {}, priority: 10 });
    const high = await queue.enqueue({ type: "high", tenant: "acme", payload: {}, priority: 90 });
    expect((await queue.claim({ workerId: "w" }))?.id).toBe(high.id);
    expect((await queue.claim({ workerId: "w" }))?.id).toBe(low.id);
  });
});

describe("durable job retention", () => {
  it("removes only old terminal jobs", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-jobs-"));
    tempDirs.push(root);
    let now = Date.parse("2026-01-01T00:00:00Z");
    const queue = new FileJobQueue(root, () => now);
    const done = await queue.enqueue({ type: "done", tenant: "acme", payload: {} });
    const claimed = await queue.claim({ workerId: "w" });
    expect(claimed?.id).toBe(done.id);
    await queue.succeed(claimed!.id, "w", {});
    const active = await queue.enqueue({ type: "active", tenant: "acme", payload: {} });
    now += 10 * 86_400_000;
    expect(await queue.pruneCompleted(5)).toBe(1);
    expect(await queue.get(done.id)).toBeNull();
    expect(await queue.get(active.id)).not.toBeNull();
  });

  it("keeps a succeeded approval job until the operator resolves it", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-jobs-approval-"));
    tempDirs.push(root);
    let now = Date.parse("2026-01-01T00:00:00Z");
    const queue = new FileJobQueue(root, () => now);
    const approval = await queue.enqueue({ type: "inspect", tenant: "acme", payload: { stage: "awaiting-approval", incidentId: "incident-1" } });
    const claimed = await queue.claim({ workerId: "w" });
    await queue.succeed(claimed!.id, "w", {});
    now += 10 * 86_400_000;
    expect(await queue.pruneCompleted(5)).toBe(0);
    expect(await queue.get(approval.id)).toMatchObject({ status: "succeeded" });
  });

  it("dead-letters a job that already exhausted its attempts", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-jobs-exhausted-"));
    tempDirs.push(root);
    const queue = new FileJobQueue(root);
    const job = await queue.enqueue({ type: "inspect", tenant: "acme", payload: {}, maxAttempts: 1 });
    const claimed = await queue.claim({ workerId: "w", leaseMs: 1 });
    expect(claimed?.attempts).toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(await queue.claim({ workerId: "w2" })).toBeNull();
    expect(await queue.get(job.id)).toMatchObject({ status: "dead" });
  });

  it("rechecks authoritative job state before retention deletion", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-jobs-"));
    tempDirs.push(root);
    const now = Date.parse("2026-01-11T00:00:00Z");
    const queue = new FileJobQueue(root, () => now);
    const job = await queue.enqueue({ type: "retained", tenant: "acme", payload: {} });
    const claimed = await queue.claim({ workerId: "w" });
    await queue.succeed(claimed!.id, "w", {});

    const jobFile = path.join(root, `${job.id}.json`);
    const current = JSON.parse(await fs.readFile(jobFile, "utf8"));
    current.status = "queued";
    current.updatedAt = new Date(now).toISOString();
    await fs.writeFile(jobFile, JSON.stringify(current));

    const indexPath = path.join(root, "jobs.index.json");
    const index = JSON.parse(await fs.readFile(indexPath, "utf8"));
    index.jobs[job.id] = { ...index.jobs[job.id], status: "succeeded", updatedAt: new Date(now - 10 * 86_400_000).toISOString() };
    await fs.writeFile(indexPath, JSON.stringify(index));

    expect(await queue.pruneCompleted(5)).toBe(0);
    expect(await queue.get(job.id)).toMatchObject({ status: "queued" });
  });
});

describe("tenant-scoped worker claims", () => {
  it("does not claim another tenant's job", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-jobs-"));
    tempDirs.push(root);
    const queue = new FileJobQueue(root);
    const other = await queue.enqueue({ type: "other", tenant: "other", payload: {} });
    expect(await queue.claim({ workerId: "w", tenant: "acme" })).toBeNull();
    expect((await queue.claim({ workerId: "w", tenant: "other" }))?.id).toBe(other.id);
  });
});

describe("priority aging", () => {
  it("lets sufficiently old low-priority work beat a newer high-priority job", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-jobs-"));
    tempDirs.push(root);
    let now = Date.parse("2026-01-01T00:00:00Z");
    const queue = new FileJobQueue(root, () => now);
    const low = await queue.enqueue({ type: "low", tenant: "acme", payload: {}, priority: 0 });
    now += 30 * 3_600_000;
    await queue.enqueue({ type: "high", tenant: "acme", payload: {}, priority: 15 });
    expect((await queue.claim({ workerId: "w" }))?.id).toBe(low.id);
  });
});
