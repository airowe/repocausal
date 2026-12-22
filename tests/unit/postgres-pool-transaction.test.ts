import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const pg = vi.hoisted(() => {
  const connection = {
    query: vi.fn(async () => ({ rows: [], rowCount: 0 })),
    release: vi.fn()
  };
  const pool = {
    query: vi.fn(async () => ({ rows: [], rowCount: 0 })),
    connect: vi.fn(async () => connection),
    end: vi.fn(async () => undefined),
    on: vi.fn()
  };
  return { connection, pool, Pool: vi.fn(function () { return pool; }) };
});
vi.mock("pg", () => ({ Pool: pg.Pool }));

import { closeAllPostgresPools, closePostgresPool, getPostgresPool, getSqlClient } from "@/lib/db/postgres";

beforeEach(() => {
  pg.Pool.mockClear();
  pg.pool.query.mockClear();
  pg.pool.connect.mockClear();
  pg.pool.end.mockClear();
  pg.connection.query.mockReset().mockResolvedValue({ rows: [], rowCount: 0 });
  pg.connection.release.mockClear();
});
afterEach(async () => { await closeAllPostgresPools(); });

describe("PostgreSQL pool facade", () => {
  it("commits a transaction on one connection and releases it", async () => {
    const client = (await getSqlClient("postgres://db/app"))!;
    await client.query("SELECT 1");
    expect(pg.pool.query).toHaveBeenCalledWith("SELECT 1", undefined);
    await expect(client.transaction!(async (transaction) => {
      await transaction.query("SELECT in_tx");
      return "result";
    })).resolves.toBe("result");
    const committed = pg.connection.query.mock.calls as unknown as Array<[string]>;
    expect(committed.map(([sql]) => sql)).toEqual(["BEGIN", "SELECT in_tx", "COMMIT"]);
    expect(pg.connection.release).toHaveBeenCalledTimes(1);
  });

  it("rolls back and releases when a transaction throws", async () => {
    const client = (await getSqlClient("postgres://db/app"))!;
    await expect(client.transaction!(async () => { throw new Error("boom"); })).rejects.toThrow("boom");
    const rolledBack = pg.connection.query.mock.calls as unknown as Array<[string]>;
    expect(rolledBack.map(([sql]) => sql)).toEqual(["BEGIN", "ROLLBACK"]);
    expect(pg.connection.release).toHaveBeenCalledTimes(1);
  });

  it("caches pools by URL and closes them explicitly", async () => {
    const first = await getPostgresPool("postgres://db/a");
    expect(await getPostgresPool("postgres://db/a")).toBe(first);
    await closePostgresPool("postgres://db/a");
    expect(pg.pool.end).toHaveBeenCalledTimes(1);
    await getPostgresPool("postgres://db/a");
    expect(pg.Pool).toHaveBeenCalledTimes(2);
  });
});
