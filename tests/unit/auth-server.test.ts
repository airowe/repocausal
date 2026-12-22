import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";

const { cookies, redirect } = vi.hoisted(() => ({
  cookies: vi.fn(),
  redirect: vi.fn((target: string): never => { throw new Error(`REDIRECT:${target}`); })
}));
vi.mock("next/headers", () => ({ cookies }));
vi.mock("next/navigation", () => ({ redirect }));

import { getSession, requireSession } from "@/lib/auth/server";
import { createSession } from "@/lib/auth/session";
import { revokeSession } from "@/lib/auth/revocation";

const previous = { secret: process.env.CAUSEHOUND_SESSION_SECRET, revocation: process.env.CAUSEHOUND_SESSION_REVOCATION_FILE };
let token: string | undefined;
let root = "";
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-auth-server-"));
  process.env.CAUSEHOUND_SESSION_SECRET = "test-session-secret-at-least-24-chars";
  process.env.CAUSEHOUND_SESSION_REVOCATION_FILE = path.join(root, "revoked.json");
  cookies.mockResolvedValue({ get: () => token === undefined ? undefined : { value: token } });
  redirect.mockClear();
});
afterEach(async () => {
  if (previous.secret === undefined) delete process.env.CAUSEHOUND_SESSION_SECRET; else process.env.CAUSEHOUND_SESSION_SECRET = previous.secret;
  if (previous.revocation === undefined) delete process.env.CAUSEHOUND_SESSION_REVOCATION_FILE; else process.env.CAUSEHOUND_SESSION_REVOCATION_FILE = previous.revocation;
  await fs.rm(root, { recursive: true, force: true });
});

describe("server session access", () => {
  it("returns a valid session and treats a missing cookie or secret as unauthenticated", async () => {
    token = createSession({ sub: "alice", role: "admin", tenant: "acme" });
    expect(await getSession()).toMatchObject({ sub: "alice", role: "admin", tenant: "acme" });
    token = undefined;
    expect(await getSession()).toBeNull();
    token = createSession({ sub: "alice", role: "admin", tenant: "acme" });
    delete process.env.CAUSEHOUND_SESSION_SECRET;
    expect(await getSession()).toBeNull();
  });

  it("rejects a revoked session", async () => {
    process.env.CAUSEHOUND_SESSION_SECRET = "test-session-secret-at-least-24-chars";
    token = createSession({ sub: "alice", role: "admin", tenant: "acme" });
    const session = (await getSession())!;
    await revokeSession(token, session.exp, session.tenant);
    expect(await getSession()).toBeNull();
  });

  it("redirects missing and insufficient roles", async () => {
    token = undefined;
    await expect(requireSession("viewer", "/inbox")).rejects.toThrow("REDIRECT:/login?next=%2Finbox");
    token = createSession({ sub: "viewer", role: "viewer", tenant: "acme" });
    await expect(requireSession("responder", "/inbox")).rejects.toThrow("REDIRECT:/inbox?error=forbidden");
  });
});
