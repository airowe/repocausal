import { describe, expect, it } from "vitest";
import { resolveRegionRedirect } from "@/lib/runtime/region-router";

const env = { REPOCAUSAL_REGION_ROUTING: "redirect", REPOCAUSAL_REGION_HOSTS: JSON.stringify({ us: "us.example.com", eu: "eu.example.com" }), REPOCAUSAL_HOST_ALIASES: "", REPOCAUSAL_HOST_REGION_ALIASES: JSON.stringify({ "app.example.com": "eu", "eu.example.com": "eu" }) };

describe("region request routing", () => {
  it("redirects an aliased host to its canonical regional host", () => {
    expect(resolveRegionRedirect({ url: new URL("https://app.example.com/inbox?x=1"), method: "GET", env })).toEqual({ region: "eu", url: "https://eu.example.com/inbox?x=1" });
  });
  it("does not redirect unsafe methods, health checks, canonical hosts or unconfigured aliases", () => {
    expect(resolveRegionRedirect({ url: new URL("https://app.example.com/inbox"), method: "POST", env })).toBeNull();
    expect(resolveRegionRedirect({ url: new URL("https://app.example.com/api/health"), method: "GET", env })).toBeNull();
    expect(resolveRegionRedirect({ url: new URL("https://eu.example.com/inbox"), method: "GET", env })).toBeNull();
    expect(resolveRegionRedirect({ url: new URL("https://other.example.com/inbox"), method: "GET", env })).toBeNull();
  });
  it("stays disabled unless redirect routing is enabled", () => {
    expect(resolveRegionRedirect({ url: new URL("https://app.example.com/inbox"), method: "GET", env: { ...env, REPOCAUSAL_REGION_ROUTING: "off" } })).toBeNull();
  });
});
