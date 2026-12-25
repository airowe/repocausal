import { describe, expect, it } from "vitest";
import { safeInternalPath } from "@/lib/auth/safe-next";

describe("safe internal redirects", () => {
  it("keeps relative app paths and rejects open redirects", () => {
    expect(safeInternalPath("/inbox?incident=abc")).toBe("/inbox?incident=abc");
    expect(safeInternalPath("//evil.example")).toBe("/inbox");
    expect(safeInternalPath("/\\evil.example")).toBe("/inbox");
    expect(safeInternalPath("https://evil.example")).toBe("/inbox");
    expect(safeInternalPath(undefined)).toBe("/inbox");
  });
});
