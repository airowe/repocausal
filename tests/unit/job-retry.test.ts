import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { FileJobQueue } from "@/lib/jobs/durable-queue";
import { retryJob } from "@/lib/jobs/retry";

const tempDirs: string[] = [];
afterEach(async () => { await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))); });

describe("Huse job retry", () => {
  it("creates a fresh queued job from a dead tenant job", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "repocausal-retry-"));
    tempDirs.push(root);
    const queue = new FileJobQueue(root);
    const original = await queue.enqueue({ type: "incident-commander", tenant: "acme", payload: { stage: "analyzing", incidentId: "i-1" }, maxAttempts: 1 });
    const claimed = await queue.claim({ workerId: "w" });
    await queue.fail(claimed!.id, "w", "boom");
    expect((await queue.get(original.id))?.status).toBe("dead");
    const retried = await retryJob(queue, original.id, "admin@example.com", "acme");
    expect(retried?.status).toBe("queued");
    expect(retried?.payload).toMatchObject({ stage: "analyzing", incidentId: "i-1", retriedFrom: original.id, retriedBy: "admin@example.com" });
    expect(await retryJob(queue, original.id, "admin", "other")).toBeNull();
  });
});

describe("Huse job cancellation", () => {
  it("cancels a queued job only for its tenant", async () => {
    const { cancelJob } = await import("@/lib/jobs/cancel");
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "repocausal-cancel-"));
    tempDirs.push(root);
    const queue = new FileJobQueue(root);
    const job = await queue.enqueue({ type: "incident-commander", tenant: "acme", payload: { stage: "received" } });
    expect(await cancelJob(queue, job.id, "admin", "other")).toBeNull();
    const cancelled = await cancelJob(queue, job.id, "admin@example.com", "acme");
    expect(cancelled?.status).toBe("dead");
    expect(cancelled?.lastError).toContain("admin@example.com");
    expect(await queue.cancel(job.id)).toBeNull();
  });
});
