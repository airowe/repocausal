import { describe, expect, it } from "vitest";
import { DRIVE_COST_PER_MILE, estimateTrip } from "../src/estimate";
import type { Resort } from "../src/types";

const item = (low: number, high: number) => ({ range: { low, high }, confidence: "verified" as const, sourceUrl: null, capturedAt: null });
const resort: Resort = { id: "r1", name: "Mountain", state: "NC", lat: 37, lon: -81, beginnerFriendly: true, liftTicket: item(60, 80), rental: item(40, 50), lesson: item(50, 70) };

describe("trip estimate", () => {
  it("charges the driving line item for the round trip", () => {
    const estimate = estimateTrip(resort, { origin: { lat: 36, lon: -81 }, partySize: 2, skill: "intermediate", ownsGear: true, wantsLesson: false });
    const driving = estimate.lineItems.find((line) => line.label === "Driving (round trip)")!;
    expect(estimate.roadMiles).toBeGreaterThan(0);
    expect(driving.range.low).toBeCloseTo(estimate.roadMiles * 2 * DRIVE_COST_PER_MILE);
    expect(driving.range.high).toBeCloseTo(driving.range.low);
  });
});
