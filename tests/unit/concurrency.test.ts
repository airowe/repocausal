import { describe, expect, it } from "vitest";
import { mapLimit } from "@/lib/concurrency";

describe("bounded map", () => {
  it("preserves input order while capping concurrent work", async () => {
    const items = [5, 1, 4, 2, 3, 6, 7, 8];
    let active = 0;
    let peak = 0;
    const result = await mapLimit(items, 3, async (value) => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, value));
      active -= 1;
      return value * 2;
    });
    expect(result).toEqual([10, 2, 8, 4, 6, 12, 14, 16]);
    expect(peak).toBeLessThanOrEqual(3);
    expect(peak).toBeGreaterThan(1);
  });

  it("handles empty input and propagates mapper errors", async () => {
    expect(await mapLimit([], 4, async (value) => value)).toEqual([]);
    await expect(mapLimit([1, 2, 3], 2, async (value) => {
      if (value === 2) throw new Error("boom");
      return value;
    })).rejects.toThrow("boom");
  });
});
