import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { IncidentInbox } from "@/lib/intake/store";
import { normalizeIncident } from "@/lib/intake/normalize";

const tempDirs: string[] = [];
afterEach(async () => { await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))); });

describe("incident on-call lifecycle", () => {
  it("tracks acknowledgement, escalation, resolution and reopen with tenant isolation", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "repocausal-lifecycle-"));
    tempDirs.push(root);
    const inbox = new IncidentInbox(root);
    const signal = normalizeIncident("generic", { id: "lifecycle-1", title: "Checkout failures", description: "Database pool is saturated" });
    const created = await inbox.ingest(signal, {}, "acme");
    expect(created).toMatchObject({ acknowledgedAt: null, acknowledgedBy: null, escalations: [], resolvedAt: null, resolvedBy: null });

    const acknowledged = await inbox.acknowledge!(created.id, "alice", "acme", "alice@example.com");
    expect(acknowledged).toMatchObject({ status: "investigating", acknowledgedBy: "alice", assignee: "alice@example.com" });
    expect(acknowledged?.acknowledgedAt).toBeTruthy();
    expect(acknowledged?.statusHistory.at(-1)?.by).toContain("acknowledged; assigned alice@example.com");
    const originalAckAt = acknowledged!.acknowledgedAt;

    const secondAck = await inbox.acknowledge!(created.id, "bob", "acme");
    expect(secondAck).toMatchObject({ acknowledgedBy: "alice", acknowledgedAt: originalAckAt, assignee: "alice@example.com" });
    expect(secondAck?.statusHistory.at(-1)?.by).toBe("bob acknowledged");
    expect(await inbox.acknowledge!(created.id, "mallory", "other", "mallory@example.com")).toBeNull();

    const escalated = await inbox.escalate!(created.id, "database-oncall@example.com", "Connection pool exhaustion", "bob", "acme");
    expect(escalated).toMatchObject({ status: "investigating", assignee: "database-oncall@example.com" });
    expect(escalated?.escalations).toHaveLength(1);
    expect(escalated?.escalations[0]).toMatchObject({ by: "bob", target: "database-oncall@example.com", reason: "Connection pool exhaustion" });
    expect(escalated?.statusHistory.at(-1)?.by).toContain("escalated to database-oncall@example.com");
    expect(await inbox.escalate!(created.id, "other-oncall", null, "mallory", "other")).toBeNull();

    const resolved = await inbox.updateStatus(created.id, "resolved", "carol", "acme");
    expect(resolved).toMatchObject({ status: "resolved", resolvedBy: "carol" });
    expect(resolved?.resolvedAt).toBeTruthy();

    const repeated = await inbox.ingest(signal, { replayMarker: true }, "acme");
    expect(repeated).toMatchObject({ status: "resolved", acknowledgedBy: "alice", resolvedBy: "carol" });
    expect(repeated.escalations).toHaveLength(1);

    const reopened = await inbox.updateStatus(created.id, "triaged", "carol", "acme");
    expect(reopened).toMatchObject({ status: "triaged", resolvedAt: null, resolvedBy: null });
  });

  it("rejects invalid assignment and escalation inputs", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "repocausal-lifecycle-"));
    tempDirs.push(root);
    const inbox = new IncidentInbox(root);
    const incident = await inbox.ingest(normalizeIncident("generic", { id: "invalid-1", title: "Invalid lifecycle" }), {}, "acme");
    await expect(inbox.acknowledge!(incident.id, "alice", "acme", "bad\nname")).rejects.toThrow("Invalid assignee");
    await expect(inbox.escalate!(incident.id, "   ", null, "alice", "acme")).rejects.toThrow("Invalid escalation target");
  });
});
