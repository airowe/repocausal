import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { apiErrorResponse, publicError } from "@/lib/http/api-error";

describe("public API errors", () => {
  it("returns only explicitly public details", async () => {
    const response = apiErrorResponse(publicError(409, "CONFLICT", "The requested state changed."), { status: 500, code: "FALLBACK", message: "Internal fallback." });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "The requested state changed.", code: "CONFLICT" });
  });

  it("returns safe validation issues for Zod errors", async () => {
    const parsed = z.object({ name: z.string() }).safeParse({});
    const response = apiErrorResponse(parsed.error, { status: 500, code: "FALLBACK", message: "Internal fallback." });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: "Invalid request.", code: "INVALID_REQUEST" });
  });

  it("hides an internal message and logs only the error class", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const response = apiErrorResponse(new Error("secret /private/path"), { status: 503, code: "STORE_UNAVAILABLE", message: "The store is unavailable." });
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: "The store is unavailable.", code: "STORE_UNAVAILABLE" });
      expect(log).toHaveBeenCalledWith("[api] STORE_UNAVAILABLE: Error");
      expect(String(log.mock.calls[0])).not.toContain("secret");
    } finally {
      log.mockRestore();
    }
  });
});
