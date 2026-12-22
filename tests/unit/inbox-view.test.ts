import { describe, expect, it } from "vitest";
import { incidentTimeline, priorityClass, severityVariant } from "@/lib/inbox/inbox-view";
import { StoredIncidentSchema } from "@/lib/intake/types";
import { normalizeIncident } from "@/lib/intake/normalize";
import { buildTriage } from "@/lib/intake/store";

const signal = normalizeIncident("generic", { id: "inbox-view-1", title: "Inbox view incident" });
const incident = StoredIncidentSchema.parse({
  ...signal,
  id: "0123456789abcdef",
  tenant: "acme",
  dedupeKey: "a".repeat(64),
  rawPayloadHash: "b".repeat(64),
  receivedAt: "2026-12-20T10:00:00.000Z",
  firstSeenAt: "2026-12-20T10:00:00.000Z",
  lastSeenAt: "2026-12-20T12:00:00.000Z",
  occurrences: 2,
  events: [{ id: "event-1", at: "2026-12-20T10:05:00.000Z", rawPayloadHash: "b".repeat(64), externalId: "ext-1" }],
  status: "investigating",
  mergedInto: "fedcba9876543210",
  notes: [{ id: "note-1", at: "2026-12-20T11:00:00.000Z", by: "alice", body: "Checked cache path" }],
  statusHistory: [
    { status: "new", at: "2026-12-20T10:00:00.000Z", by: "webhook" },
    { status: "investigating", at: "2026-12-20T10:30:00.000Z", by: "alice" }
  ],
  triage: buildTriage(signal)
});

describe("inbox view helpers", () => {
  it("sorts timeline entries newest first across status, notes, signals and merges", () => {
    const timeline = incidentTimeline(incident);
    expect(timeline.map((item) => item.kind)).toEqual(["merge", "note", "status", "signal", "status"]);
    expect(timeline[0]).toEqual({ id: "merged-fedcba9876543210", at: "2026-12-20T12:00:00.000Z", kind: "merge", actor: "inbox", text: "merged into fedcba9876543210" });
    expect(timeline[1]).toMatchObject({ kind: "note", actor: "alice", text: "Checked cache path" });
    expect(timeline[3]).toMatchObject({ kind: "signal", actor: "webhook", text: "received ext-1" });
    expect(new Set(timeline.map((item) => item.id)).size).toBe(timeline.length);
  });

  it("maps priority bands and severity levels to stable classes and badge variants", () => {
    expect(priorityClass("P0")).toBe("text-red");
    expect(priorityClass("P1")).toBe("text-amber");
    expect(priorityClass("P2")).toBe("text-cyan");
    expect(priorityClass("P3")).toBe("text-faint");
    expect(severityVariant("critical")).toBe("red");
    expect(severityVariant("high")).toBe("red");
    expect(severityVariant("medium")).toBe("amber");
    expect(severityVariant("low")).toBe("cyan");
    expect(severityVariant("info")).toBe("outline");
  });
});
