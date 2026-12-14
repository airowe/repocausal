import { describe, expect, it } from "vitest";
import { findEvent, saveEvent } from "../src/persistence/event-repository";
import { dateLabel } from "../src/presentation/date-label";

describe("calendar day normalization", () => {
  it("preserves a date-only value across persistence and presentation", () => {
    saveEvent("e-1", "2026-03-08", "Daylight saving transition");
    expect(findEvent("e-1")?.day).toBe("2026-03-08");
    expect(dateLabel("2026-03-08")).toContain("Mar 8, 2026");
  });
});
