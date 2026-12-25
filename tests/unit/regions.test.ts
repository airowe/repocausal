import { afterEach, describe, expect, it } from "vitest";
import { regionSettings, resolveTenantRegion } from "@/lib/runtime/regions";

const previous = { regions: process.env.CAUSEHOUND_REGIONS, tenants: process.env.CAUSEHOUND_TENANT_REGIONS, pgEu: process.env.PG_EU };
afterEach(() => {
  for (const [key, value] of Object.entries({ CAUSEHOUND_REGIONS: previous.regions, CAUSEHOUND_TENANT_REGIONS: previous.tenants, PG_EU: previous.pgEu })) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
});

describe("tenant region policy", () => {
  it("routes tenants to configured regions and resolves regional connection settings", () => {
    process.env.CAUSEHOUND_REGIONS = JSON.stringify({ defaultRegion: "us", regions: { us: { inboxDir: "/us-inbox" }, eu: { inboxDir: "/eu-inbox", postgresUrlEnv: "PG_EU", label: "EU" } } });
    process.env.CAUSEHOUND_TENANT_REGIONS = JSON.stringify({ acme: "eu" });
    process.env.PG_EU = "postgres://eu";
    expect(resolveTenantRegion("acme")).toBe("eu");
    expect(resolveTenantRegion("other")).toBe("us");
    expect(regionSettings("acme")).toMatchObject({ region: "eu", label: "EU", inboxDir: "/eu-inbox", postgresUrl: "postgres://eu" });
    expect(regionSettings("other")).toMatchObject({ region: "us", inboxDir: "/us-inbox" });
  });

  it("fails closed when a mapped regional PostgreSQL URL is missing", () => {
    process.env.CAUSEHOUND_REGIONS = JSON.stringify({ defaultRegion: "eu", regions: { eu: { postgresUrlEnv: "PG_EU" } } });
    delete process.env.PG_EU;
    expect(() => regionSettings(undefined)).toThrow("PG_EU");
  });
});
