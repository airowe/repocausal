import { afterEach, describe, expect, it, vi } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { isSessionRevoked, pruneRevokedSessions, revokeSession } from "@/lib/auth/revocation";

const tempDirs: string[] = [];
afterEach(async () => { await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))); vi.useRealTimers(); });

describe("session revocation", () => {
  it("rejects a revoked unexpired token and prunes expired entries", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-revocation-"));
    tempDirs.push(root);
    const previous = process.env.CAUSEHOUND_SESSION_REVOCATION_FILE;
    process.env.CAUSEHOUND_SESSION_REVOCATION_FILE = path.join(root, "revoked.json");
    try {
      const now = Math.floor(Date.now() / 1000);
      await revokeSession("copied-token", now + 3_600);
      expect(await isSessionRevoked("copied-token")).toBe(true);
      expect(await isSessionRevoked("other-token")).toBe(false);
      await revokeSession("expiring-token", now + 60);
      vi.setSystemTime(new Date((now + 120) * 1000));
      expect(await pruneRevokedSessions()).toBe(1);
      expect((await fs.stat(path.join(root, "revoked.json"))).mode & 0o777).toBe(0o600);
    } finally {
      if (previous === undefined) delete process.env.CAUSEHOUND_SESSION_REVOCATION_FILE; else process.env.CAUSEHOUND_SESSION_REVOCATION_FILE = previous;
    }
  });
});
