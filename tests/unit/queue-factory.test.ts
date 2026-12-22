import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FileJobQueue } from "@/lib/jobs/durable-queue";
import { PostgresJobQueue } from "@/lib/jobs/postgres-queue";
import type { SqlClient } from "@/lib/db/postgres";

const mocks = vi.hoisted(() => ({ getSqlClient: vi.fn() }));
vi.mock("@/lib/db/postgres", () => ({ getSqlClient: mocks.getSqlClient }));

import { getJobQueue } from "@/lib/jobs/queue-factory";

class FakeSql implements SqlClient {
  calls: string[] = [];
  async query<T = Record<string, unknown>>(text: string) { this.calls.push(text); return { rows: [] as T[], rowCount: null }; }
}

const previous = process.env.CAUSEHOUND_POSTGRES_URL;
beforeEach(() => { delete process.env.CAUSEHOUND_POSTGRES_URL; mocks.getSqlClient.mockReset(); });
afterEach(() => { if (previous === undefined) delete process.env.CAUSEHOUND_POSTGRES_URL; else process.env.CAUSEHOUND_POSTGRES_URL = previous; });

describe("job queue factory", () => {
  it("falls back to the file queue without a PostgreSQL URL", async () => {
    expect(await getJobQueue()).toBeInstanceOf(FileJobQueue);
    expect(mocks.getSqlClient).not.toHaveBeenCalled();
  });

  it("selects PostgreSQL and migrates once per URL", async () => {
    const sql = new FakeSql();
    process.env.CAUSEHOUND_POSTGRES_URL = `postgres://db/app?test=queue-factory-${process.pid}`;
    mocks.getSqlClient.mockResolvedValue(sql);
    expect(await getJobQueue()).toBeInstanceOf(PostgresJobQueue);
    expect(await getJobQueue()).toBeInstanceOf(PostgresJobQueue);
    expect(sql.calls.filter((text) => text.includes("SELECT version FROM causehound_schema_migrations"))).toHaveLength(1);
    expect(sql.calls.some((text) => text.includes("pg_advisory_xact_lock"))).toBe(true);
  });
});
