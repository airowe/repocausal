import { describe, expect, it } from "vitest";
import { appendInboxPage, paginateInbox, sortIncidents } from "@/lib/inbox/pagination";
import type { StoredIncident } from "@/lib/intake/types";

const incident = (id: string, severity: StoredIncident["severity"], occurrences: number, lastSeenAt: string) => ({ id, severity, occurrences, lastSeenAt }) as StoredIncident;
const items = [incident("a", "low", 3, "2026-01-01T00:00:00Z"), incident("b", "critical", 1, "2026-01-02T00:00:00Z"), incident("c", "high", 8, "2026-01-03T00:00:00Z")];

describe("inbox pagination", () => {
  it("sorts by recency, severity and occurrence count", () => {
    expect(sortIncidents(items, "newest").map((item) => item.id)).toEqual(["c", "b", "a"]);
    expect(sortIncidents(items, "oldest").map((item) => item.id)).toEqual(["a", "b", "c"]);
    expect(sortIncidents(items, "severity").map((item) => item.id)).toEqual(["b", "c", "a"]);
    expect(sortIncidents(items, "occurrences").map((item) => item.id)).toEqual(["c", "a", "b"]);
  });

  it("clamps pages, reports ranges and handles an empty inbox", () => {
    expect(paginateInbox(items, 2, 2)).toMatchObject({ page: 2, pageCount: 2, start: 3, end: 3, total: 3 });
    expect(paginateInbox(items, 99, 2).page).toBe(2);
    expect(paginateInbox(items, 0, 2).page).toBe(1);
    expect(paginateInbox([], 5, 10)).toMatchObject({ page: 1, pageCount: 1, start: 0, end: 0, total: 0 });
  });
  it("appends a later page without duplicating loaded incidents", () => {
    expect(appendInboxPage(items, [items[1], incident("d", "high", 1, "2026-01-04T00:00:00Z")]).map((item) => item.id))
      .toEqual(["a", "b", "c", "d"]);
  });

});
