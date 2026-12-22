import { afterEach, describe, expect, it, vi } from "vitest";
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

  it("handles idle client errors without an uncaught exception or credential leak", async () => {
    const url = `postgres://user:super-secret@127.0.0.1:1/db?application_name=pool-error-${process.pid}`;
    const pool = await getPostgresPool(url);
    expect(pool).not.toBeNull();
    const logged: string[] = [];
    const spy = vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => { logged.push(args.map(String).join(" ")); });
    try {
      expect(() => pool!.emit("error", new Error("Connection terminated unexpectedly"))).not.toThrow();
      expect(logged).toContain("[postgres] idle client error: Connection terminated unexpectedly");
      expect(logged.join("\n")).not.toContain("super-secret");
    } finally {
      spy.mockRestore();
    }
  });
});
