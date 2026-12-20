import { describe, expect, it } from "vitest";
import { isLoopbackOrigin, isSameOrigin } from "@/lib/http/same-origin";

describe("request origin boundaries", () => {
  it("accepts only matching loopback origins for local analysis", () => {
    const request = (origin?: string, host = "localhost:3000") => new Request("http://localhost:3000/api/analyze", { headers: { ...(origin ? { origin } : {}), host } });
    expect(isLoopbackOrigin(request("http://localhost:3000"))).toBe(true);
    expect(isLoopbackOrigin(request("http://127.0.0.1:3000", "127.0.0.1:3000"))).toBe(true);
    expect(isLoopbackOrigin(request("https://example.com"))).toBe(false);
    expect(isLoopbackOrigin(request("http://localhost:4000"))).toBe(false);
    expect(isLoopbackOrigin(request())).toBe(false);
  });

  it("rejects a cross-origin browser origin for authenticated mutations", () => {
    expect(isSameOrigin(new Request("https://app.example/api", { headers: { origin: "https://app.example" } }))).toBe(true);
    expect(isSameOrigin(new Request("https://app.example/api", { headers: { origin: "https://evil.example" } }))).toBe(false);
  });
});
