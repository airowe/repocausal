import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { sha256 } from "@/lib/hash";

const mocks = vi.hoisted(() => ({ fromEnvironment: vi.fn() }));
vi.mock("@/lib/persistence/postgres-coordination", () => ({ PostgresCoordination: { fromEnvironment: mocks.fromEnvironment } }));

import { isSessionRevoked, pruneRevokedSessions, revokeSession } from "@/lib/auth/revocation";

const previous = { url: process.env.CAUSEHOUND_POSTGRES_URL, file: process.env.CAUSEHOUND_SESSION_REVOCATION_FILE };
let root = "";
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-revoke-pg-"));
  mocks.fromEnvironment.mockReset();
  process.env.CAUSEHOUND_POSTGRES_URL = "postgres://db/app";
  delete process.env.CAUSEHOUND_SESSION_REVOCATION_FILE;
});
afterEach(async () => {
  if (previous.url === undefined) delete process.env.CAUSEHOUND_POSTGRES_URL; else process.env.CAUSEHOUND_POSTGRES_URL = previous.url;
  if (previous.file === undefined) delete process.env.CAUSEHOUND_SESSION_REVOCATION_FILE; else process.env.CAUSEHOUND_SESSION_REVOCATION_FILE = previous.file;
  await fs.rm(root, { recursive: true, force: true });
});

describe("PostgreSQL session revocation", () => {
  it("delegates hashed tokens, tenant, expiry and pruning to shared coordination", async () => {
    const migrate = vi.fn(async () => undefined);
    const pgRevoke = vi.fn(async () => undefined);
    const pgCheck = vi.fn(async () => true);
    const pgPrune = vi.fn(async () => 2);
    mocks.fromEnvironment.mockResolvedValue({ migrate, revokeSession: pgRevoke, isSessionRevoked: pgCheck, pruneRevokedSessions: pgPrune });
    await revokeSession("secret-token", 1234, "acme");
    expect(migrate).toHaveBeenCalledWith("postgres://db/app");
    expect(pgRevoke).toHaveBeenCalledWith(sha256("secret-token"), "acme", 1234);
    expect(await isSessionRevoked("secret-token")).toBe(true);
    expect(pgCheck).toHaveBeenCalledWith(sha256("secret-token"));
    expect(await pruneRevokedSessions()).toBe(2);
  });

  it("keeps an explicit file override in local file mode", async () => {
    const file = path.join(root, "revoked.json");
    process.env.CAUSEHOUND_SESSION_REVOCATION_FILE = file;
    mocks.fromEnvironment.mockResolvedValue({ migrate: vi.fn() });
    await revokeSession("file-token", Math.floor(Date.now() / 1000) + 60, "acme");
    expect(await isSessionRevoked("file-token")).toBe(true);
    expect(mocks.fromEnvironment).not.toHaveBeenCalled();
    expect((await fs.stat(file)).mode & 0o777).toBe(0o600);
  });
});
