import { beforeEach, describe, expect, it, vi } from "vitest";
import { IncidentInbox } from "@/lib/intake/store";
import { PostgresIncidentStore, type SqlClient } from "@/lib/intake/postgres-store";

const mocks = vi.hoisted(() => ({
  getTenantPolicy: vi.fn(),
  regionSettings: vi.fn(),
  getSqlClient: vi.fn()
}));
vi.mock("@/lib/tenants/policy", () => ({ getTenantPolicy: mocks.getTenantPolicy }));
vi.mock("@/lib/runtime/regions", () => ({ regionSettings: mocks.regionSettings }));
vi.mock("@/lib/db/postgres", () => ({ getSqlClient: mocks.getSqlClient }));

import { getIncidentStore } from "@/lib/intake/store-factory";

class FakeSql implements SqlClient {
  calls: string[] = [];
  async query<T = Record<string, unknown>>(text: string) { this.calls.push(text); return { rows: [] as T[], rowCount: null }; }
}

beforeEach(() => {
  mocks.getTenantPolicy.mockReset().mockResolvedValue({ region: "eu" });
  mocks.regionSettings.mockReset();
  mocks.getSqlClient.mockReset();
});

describe("incident store factory", () => {
  it("uses the tenant region and filesystem fallback when PostgreSQL is absent", async () => {
    mocks.regionSettings.mockReturnValue({ region: "eu", label: "EU", postgresUrl: null, inboxDir: "/state/eu" });
    const store = await getIncidentStore("acme");
    expect(store).toBeInstanceOf(IncidentInbox);
    expect(mocks.getTenantPolicy).toHaveBeenCalledWith("acme");
    expect(mocks.regionSettings).toHaveBeenCalledWith("acme", "eu");
  });

  it("returns the PostgreSQL adapter and migrates once per connection URL", async () => {
    const sql = new FakeSql();
    const url = `postgres://db/app?test=store-factory-${process.pid}`;
    mocks.regionSettings.mockReturnValue({ region: "us", label: null, postgresUrl: url, inboxDir: null });
    mocks.getSqlClient.mockResolvedValue(sql);
    expect(await getIncidentStore("acme")).toBeInstanceOf(PostgresIncidentStore);
    expect(await getIncidentStore("acme")).toBeInstanceOf(PostgresIncidentStore);
    expect(sql.calls.filter((text) => text.includes("SELECT version FROM repocausal_schema_migrations"))).toHaveLength(1);
    expect(sql.calls.some((text) => text.includes("pg_advisory_xact_lock"))).toBe(true);
  });
});
