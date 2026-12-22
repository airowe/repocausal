import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sha256 } from "@/lib/hash";

const mocks = vi.hoisted(() => ({ fromEnvironment: vi.fn() }));
vi.mock("@/lib/persistence/postgres-coordination", () => ({ PostgresCoordination: { fromEnvironment: mocks.fromEnvironment } }));

import { createReplayGuard, FileReplayGuard } from "@/lib/intake/replay-guard";

const previous = { url: process.env.CAUSEHOUND_POSTGRES_URL, dir: process.env.CAUSEHOUND_WEBHOOK_REPLAY_DIR, ttl: process.env.CAUSEHOUND_WEBHOOK_REPLAY_TTL_MS };
beforeEach(() => { mocks.fromEnvironment.mockReset(); });
afterEach(() => {
  if (previous.url === undefined) delete process.env.CAUSEHOUND_POSTGRES_URL; else process.env.CAUSEHOUND_POSTGRES_URL = previous.url;
  if (previous.dir === undefined) delete process.env.CAUSEHOUND_WEBHOOK_REPLAY_DIR; else process.env.CAUSEHOUND_WEBHOOK_REPLAY_DIR = previous.dir;
  if (previous.ttl === undefined) delete process.env.CAUSEHOUND_WEBHOOK_REPLAY_TTL_MS; else process.env.CAUSEHOUND_WEBHOOK_REPLAY_TTL_MS = previous.ttl;
});

describe("replay guard factory", () => {
  it("uses PostgreSQL when configured and hashes the delivery key", async () => {
    process.env.CAUSEHOUND_POSTGRES_URL = "postgres://db/app";
    process.env.CAUSEHOUND_WEBHOOK_REPLAY_TTL_MS = "1234";
    const check = vi.fn(async () => ({ duplicate: true, expiresAt: "2026-12-20T00:00:00Z" }));
    const migrate = vi.fn(async () => undefined);
    mocks.fromEnvironment.mockResolvedValue({ migrate, checkAndRememberReplay: check });
    const guard = await createReplayGuard();
    expect(await guard.checkAndRemember("github:acme:delivery-1")).toEqual({ duplicate: true, expiresAt: "2026-12-20T00:00:00Z" });
    expect(migrate).toHaveBeenCalledWith("postgres://db/app");
    expect(check).toHaveBeenCalledWith(sha256("github:acme:delivery-1"), 1234);
  });
  it("falls back to file storage without PostgreSQL", async () => {
    delete process.env.CAUSEHOUND_POSTGRES_URL;
    process.env.CAUSEHOUND_WEBHOOK_REPLAY_DIR = "/tmp/causehound-replay-fallback";
    expect(await createReplayGuard()).toBeInstanceOf(FileReplayGuard);
    expect(mocks.fromEnvironment).not.toHaveBeenCalled();
  });
});
