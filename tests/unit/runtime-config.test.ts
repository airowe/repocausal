import { describe, expect, it } from "vitest";
import { regionSettings } from "@/lib/runtime/regions";
import { runtimeConfig } from "@/lib/runtime/config";

describe("runtime configuration", () => {
  it("provides stable defaults for an empty environment", () => {
    expect(runtimeConfig({})).toMatchObject({
      regions: { defaultRegion: "default", regions: {} },
      tenantRegions: {},
      postgresUrl: null,
      inboxDir: null,
      analysisCacheDir: null,
      airGapped: false,
      hostname: "local",
      postgres: { poolSize: 10, connectTimeoutMs: 5_000, queryTimeoutMs: 10_000 }
    });
  });

  it("parses overrides once and falls back from invalid numeric settings", () => {
    const env = {
      REPOCAUSAL_REGIONS: JSON.stringify({ defaultRegion: "eu", regions: { eu: { label: "EU", inboxDir: "/eu" } } }),
      REPOCAUSAL_TENANT_REGIONS: JSON.stringify({ acme: "eu" }),
      REPOCAUSAL_POSTGRES_URL: " postgres://db/app ",
      REPOCAUSAL_ANALYSIS_CACHE_DIR: " /cache ",
      REPOCAUSAL_AIR_GAPPED: "1",
      HOSTNAME: "pod-a",
      REPOCAUSAL_POSTGRES_POOL_SIZE: "4",
      REPOCAUSAL_POSTGRES_CONNECT_TIMEOUT_MS: "250",
      REPOCAUSAL_POSTGRES_QUERY_TIMEOUT_MS: "invalid"
    };
    expect(runtimeConfig(env)).toMatchObject({
      tenantRegions: { acme: "eu" },
      postgresUrl: "postgres://db/app",
      analysisCacheDir: "/cache",
      airGapped: true,
      hostname: "pod-a",
      postgres: { poolSize: 4, connectTimeoutMs: 250, queryTimeoutMs: 10_000 }
    });
    expect(regionSettings("acme", undefined, env)).toMatchObject({ region: "eu", label: "EU", inboxDir: "/eu", postgresUrl: "postgres://db/app" });
  });

  it("rejects malformed region policy instead of silently routing elsewhere", () => {
    expect(() => runtimeConfig({ REPOCAUSAL_REGIONS: "{" })).toThrow();
    expect(() => runtimeConfig({ REPOCAUSAL_TENANT_REGIONS: JSON.stringify({ acme: 42 }) })).toThrow();
  });
});
