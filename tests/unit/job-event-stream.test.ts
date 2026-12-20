import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { FileJobQueue } from "@/lib/jobs/durable-queue";
import { formatSseEvent, jobEventStream, jobSnapshot, nextPollDelay } from "@/lib/jobs/event-stream";

const tempDirs: string[] = [];
afterEach(async () => { await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))); });

describe("job event stream", () => {
  it("formats SSE and filters snapshots by tenant", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "repocausal-sse-"));
    tempDirs.push(root);
    const queue = new FileJobQueue(root);
    await queue.enqueue({ type: "one", tenant: "acme", payload: {} });
    await queue.enqueue({ type: "two", tenant: "other", payload: {} });
    const snapshot = jobSnapshot(await queue.snapshot({ tenant: "acme" }));
    expect(snapshot.jobs).toHaveLength(1);
    expect(snapshot.counts.queued).toBe(1);
    const sse = formatSseEvent({ event: "jobs", id: "1", data: snapshot });
    expect(sse).toContain("event: jobs\n");
    expect(sse).toContain("id: 1\n");
    expect(sse.endsWith("\n\n")).toBe(true);
  });

  it("yields the first state snapshot and terminates at maxEvents", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "repocausal-sse-"));
    tempDirs.push(root);
    const queue = new FileJobQueue(root);
    await queue.enqueue({ type: "one", tenant: "acme", payload: {} });
    const events: string[] = [];
    for await (const event of jobEventStream({ queue, tenant: "acme", intervalMs: 1, maxEvents: 1 })) events.push(event);
    expect(events).toHaveLength(1);
    expect(events[0]).toContain('"queued":1');
  });

  it("uses the bounded queue snapshot instead of listing every job", async () => {
    let calls = 0;
    const queue = {
      snapshot: async () => {
        calls += 1;
        return { counts: { running: 2 }, jobs: [] };
      }
    };
    const events: string[] = [];
    for await (const event of jobEventStream({ queue, tenant: "acme", intervalMs: 1, maxEvents: 1 })) events.push(event);
    expect(calls).toBe(1);
    expect(events[0]).toContain('"running":2');
  });

  it("backs off while idle and resets after a change", async () => {
    expect(nextPollDelay(1_000, false, 1_000, 5_000)).toBe(2_000);
    expect(nextPollDelay(4_000, false, 1_000, 5_000)).toBe(5_000);
    expect(nextPollDelay(5_000, true, 1_000, 5_000)).toBe(1_000);
    let calls = 0;
    const sleeps: number[] = [];
    const queue = {
      snapshot: async () => {
        calls += 1;
        return { counts: { queued: calls < 3 ? 1 : 2 }, jobs: [] };
      }
    };
    const events: string[] = [];
    for await (const event of jobEventStream({ queue, intervalMs: 10, maxEvents: 2, sleep: async (ms) => { sleeps.push(ms); } })) events.push(event);
    expect(events).toHaveLength(2);
    expect(sleeps).toEqual([10, 20]);
  });
});
