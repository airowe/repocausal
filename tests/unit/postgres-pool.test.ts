import { afterEach, describe, expect, it } from "vitest";
import { closeAllPostgresPools, getPostgresPool, getSqlClient } from "@/lib/db/postgres";

afterEach(async () => { await closeAllPostgresPools(); });

describe("PostgreSQL pool module", () => {
  it("shares one pool per URL and returns the same SQL facade target", async () => {
    const url = `postgres://user:pass@127.0.0.1:1/db?application_name=pool-test-${process.pid}`;
    const first = await getPostgresPool(url);
    const second = await getPostgresPool(url);
    expect(first).toBe(second);
    expect(await getSqlClient(url)).toBeTruthy();
    expect(await getPostgresPool(undefined)).toBeNull();
  });
});
