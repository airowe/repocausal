import { afterEach, describe, expect, it, vi } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pruneExpiredSecurityRecords } from "@/lib/maintenance/security-retention";
import { PostgresCoordination } from "@/lib/persistence/postgres-coordination";

const tempDirs: string[] = [];
const managed = ["CAUSEHOUND_POSTGRES_URL", "CAUSEHOUND_SESSION_REVOCATION_FILE", "CAUSEHOUND_RATE_LIMIT_DIR", "CAUSEHOUND_WEBHOOK_REPLAY_DIR", "CAUSEHOUND_SAML_CACHE_DIR"] as const;
let previous: Record<string, string | undefined> = {};

afterEach(async () => {
  vi.restoreAllMocks();
  for (const name of managed) {
    if (previous[name] === undefined) delete process.env[name];
    else process.env[name] = previous[name];
  }
  previous = {};
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

function snapshotEnv(): void {
  previous = Object.fromEntries(managed.map((name) => [name, process.env[name]]));
}

describe("security retention sweep", () => {
  it("prunes expired file-backed security records and reports per-store counts", async () => {
    snapshotEnv();
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-retention-"));
    tempDirs.push(root);
    delete process.env.CAUSEHOUND_POSTGRES_URL;
    const revocation = path.join(root, "revoked.json");
    process.env.CAUSEHOUND_SESSION_REVOCATION_FILE = revocation;
    process.env.CAUSEHOUND_RATE_LIMIT_DIR = path.join(root, "rate-limits");
    process.env.CAUSEHOUND_WEBHOOK_REPLAY_DIR = path.join(root, "webhook-replays");
    process.env.CAUSEHOUND_SAML_CACHE_DIR = path.join(root, "saml-cache");
    await fs.writeFile(revocation, JSON.stringify({ version: 1, entries: { expired: 1, live: 4_102_444_800 } }));
    await fs.mkdir(process.env.CAUSEHOUND_RATE_LIMIT_DIR!, { recursive: true });
    await fs.writeFile(path.join(process.env.CAUSEHOUND_RATE_LIMIT_DIR!, "expired.json"), JSON.stringify({ count: 1, resetAt: 1 }));
    await fs.writeFile(path.join(process.env.CAUSEHOUND_RATE_LIMIT_DIR!, "live.json"), JSON.stringify({ count: 1, resetAt: 4_102_444_800_000 }));
    await fs.mkdir(process.env.CAUSEHOUND_WEBHOOK_REPLAY_DIR!, { recursive: true });
    await fs.writeFile(path.join(process.env.CAUSEHOUND_WEBHOOK_REPLAY_DIR!, "expired.json"), JSON.stringify({ key: "a", expiresAt: "2000-01-01T00:00:00.000Z" }));
    await fs.mkdir(process.env.CAUSEHOUND_SAML_CACHE_DIR!, { recursive: true });
    await fs.writeFile(path.join(process.env.CAUSEHOUND_SAML_CACHE_DIR!, "expired.json"), JSON.stringify({ value: "a", expiresAt: 1 }));

    expect(await pruneExpiredSecurityRecords()).toEqual({ backend: "files", revokedSessions: 1, rateLimits: 1, webhookReplays: 1, samlCache: 1 });
    expect(await fs.readdir(process.env.CAUSEHOUND_RATE_LIMIT_DIR!)).toEqual(["live.json"]);
    expect(await fs.readdir(process.env.CAUSEHOUND_WEBHOOK_REPLAY_DIR!)).toEqual([]);
    expect(await fs.readdir(process.env.CAUSEHOUND_SAML_CACHE_DIR!)).toEqual([]);
  });

  it("delegates to PostgreSQL and optionally sweeps the revocation override file", async () => {
    snapshotEnv();
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-retention-pg-"));
    tempDirs.push(root);
    process.env.CAUSEHOUND_POSTGRES_URL = "postgres://db/app";
    process.env.CAUSEHOUND_SESSION_REVOCATION_FILE = path.join(root, "revoked.json");
    await fs.writeFile(process.env.CAUSEHOUND_SESSION_REVOCATION_FILE, JSON.stringify({ version: 1, entries: { expired: 1 } }));
    const migrate = vi.fn(async () => undefined);
    const pruneExpired = vi.fn(async () => ({ revokedSessions: 2, rateLimits: 3, webhookReplays: 4, samlCache: 5 }));
    vi.spyOn(PostgresCoordination, "fromEnvironment").mockResolvedValue({ migrate, pruneExpired } as unknown as PostgresCoordination);
    expect(await pruneExpiredSecurityRecords()).toEqual({ backend: "postgres", revokedSessions: 3, rateLimits: 3, webhookReplays: 4, samlCache: 5 });
    expect(migrate).toHaveBeenCalledWith("postgres://db/app");
    expect(pruneExpired).toHaveBeenCalledTimes(1);
  });
});
