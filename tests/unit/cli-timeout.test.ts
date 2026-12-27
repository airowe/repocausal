import { describe, expect, it } from "vitest";
import { parseTimeout } from "../../scripts/cli/timeout";

describe("CLI timeouts", () => {
  it("accepts whole milliseconds up to the longest Node timer", () => {
    expect(parseTimeout("--timeout", "1")).toBe(1);
    expect(parseTimeout("--timeout", "2147483647")).toBe(2_147_483_647);
  });

  it.each(["0", "-1", "1.5", "2147483648", "soon", ""])("rejects %j", (value) => {
    expect(() => parseTimeout("--timeout", value)).toThrow("--timeout must be a whole number of milliseconds");
  });
});
