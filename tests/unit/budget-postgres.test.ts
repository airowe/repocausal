import { readFile } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ fromEnvironment: vi.fn() }));
vi.mock("@/lib/persistence/postgres-coordination", () => ({ PostgresCoordination: { fromEnvironment: mocks.fromEnvironment } }));

import { reserveRequest } from "@/lib/analysis/budget";

const previous = { url: process.env.CAUSEHOUND_POSTGRES_URL, max: process.env.CAUSEHOUND_MAX_REQUESTS };
beforeEach(() => {
  mocks.fromEnvironment.mockReset();
  process.env.CAUSEHOUND_POSTGRES_URL = "postgres://db/app";
  process.env.CAUSEHOUND_MAX_REQUESTS = "100";
});
afterEach(() => {
  if (previous.url === undefined) delete process.env.CAUSEHOUND_POSTGRES_URL; else process.env.CAUSEHOUND_POSTGRES_URL = previous.url;
  if (previous.max === undefined) delete process.env.CAUSEHOUND_MAX_REQUESTS; else process.env.CAUSEHOUND_MAX_REQUESTS = previous.max;
});

describe("shared request budget", () => {
  it("reserves a locked PostgreSQL slot using the ledger count as its seed", async () => {
    const migrate = vi.fn(async () => undefined);
    const reserve = vi.fn(async () => 40);
    mocks.fromEnvironment.mockResolvedValue({ migrate, reserveRequest: reserve });
    expect(await reserveRequest()).toBe(40);
    expect(migrate).toHaveBeenCalledWith("postgres://db/app");
    const ledger = await readFile("data/api-call-ledger.jsonl", "utf8").catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return "";
      throw error;
    });
    expect(reserve).toHaveBeenCalledWith(100, ledger.split("\n").filter(Boolean).length);
  });

  it("rejects invalid ceilings before touching a store", async () => {
    process.env.CAUSEHOUND_MAX_REQUESTS = "0";
    await expect(reserveRequest()).rejects.toThrow("positive integer");
    process.env.CAUSEHOUND_MAX_REQUESTS = "not-a-number";
    await expect(reserveRequest()).rejects.toThrow("positive integer");
    expect(mocks.fromEnvironment).not.toHaveBeenCalled();
  });
});
