import { afterEach, describe, expect, it } from "vitest";
import { regionSettings, resolveTenantRegion } from "@/lib/runtime/regions";

const previous = { regions: process.env.REPOCAUSAL_REGIONS, tenants: process.env.REPOCAUSAL_TENANT_REGIONS, pgEu: process.env.PG_EU };
afterEach(() => {
  for (const [key, value] of Object.entries({ REPOCAUSAL_REGIONS: previous.regions, REPOCAUSAL_TENANT_REGIONS: previous.tenants, PG_EU: previous.pgEu })) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
});

describe("tenant region policy", () => {
  it("routes tenants to configured regions and resolves regional connection settings", () => {
    process.env.REPOCAUSAL_REGIONS = JSON.stringify({ defaultRegion: "us", regions: { us: { inboxDir: "/us-inbox" }, eu: { inboxDir: "/eu-inbox", postgresUrlEnv: "PG_EU", label: "EU" } } });
    process.env.REPOCAUSAL_TENANT_REGIONS = JSON.stringify({ acme: "eu" });
    process.env.PG_EU = "postgres://eu";
    expect(resolveTenantRegion("acme")).toBe("eu");
    expect(resolveTenantRegion("other")).toBe("us");
    expect(regionSettings("acme")).toMatchObject({ region: "eu", label: "EU", inboxDir: "/eu-inbox", postgresUrl: "postgres://eu" });
    expect(regionSettings("other")).toMatchObject({ region: "us", inboxDir: "/us-inbox" });
  });
});
