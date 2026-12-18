import { describe, expect, it } from "vitest";
import { parseSavedViews, removeSavedView, serializeSavedViews, upsertSavedView, viewSort } from "@/lib/inbox/saved-views";

const view = { id: "1", name: "P0 mobile", query: "crash", source: "crashlytics", assignee: "all", tag: "all", sort: "priority" as const, pageSize: 25, createdAt: "2026-01-01T00:00:00Z" };

describe("saved inbox views", () => {
  it("round-trips and replaces a view with the same name", () => {
    const first = upsertSavedView([], view);
    const replaced = upsertSavedView(first, { ...view, id: "2", pageSize: 50 });
    expect(replaced).toHaveLength(1);
    expect(replaced[0].id).toBe("2");
    expect(parseSavedViews(serializeSavedViews(replaced))[0].pageSize).toBe(50);
  });
  it("rejects malformed storage, removes by id and normalizes sort", () => {
    expect(parseSavedViews("not json")).toEqual([]);
    expect(parseSavedViews('{"bad":true}')).toEqual([]);
    expect(removeSavedView([view], "1")).toEqual([]);
    expect(viewSort("priority")).toBe("priority");
    expect(viewSort("unknown")).toBe("newest");
  });
});
