import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { authenticateAccessToken, createSession, hasRole, verifySession } from "@/lib/auth/session";

const previous = { secret: process.env.CAUSEHOUND_SESSION_SECRET, inbox: process.env.CAUSEHOUND_INBOX_TOKEN, viewer: process.env.CAUSEHOUND_VIEWER_TOKEN };
beforeEach(() => {
  process.env.CAUSEHOUND_SESSION_SECRET = "test-session-secret-at-least-24-chars";
  process.env.CAUSEHOUND_INBOX_TOKEN = "admin-token";
  process.env.CAUSEHOUND_VIEWER_TOKEN = "viewer-token";
});
afterEach(() => {
  if (previous.secret === undefined) delete process.env.CAUSEHOUND_SESSION_SECRET; else process.env.CAUSEHOUND_SESSION_SECRET = previous.secret;
  if (previous.inbox === undefined) delete process.env.CAUSEHOUND_INBOX_TOKEN; else process.env.CAUSEHOUND_INBOX_TOKEN = previous.inbox;
  if (previous.viewer === undefined) delete process.env.CAUSEHOUND_VIEWER_TOKEN; else process.env.CAUSEHOUND_VIEWER_TOKEN = previous.viewer;
});

describe("inbox sessions", () => {
  it("signs, verifies, expires and rejects tampered sessions", () => {
    const token = createSession({ sub: "alice", role: "responder", tenant: "acme", samlNameId: "alice@example.com", samlSessionIndex: "session-1" }, 60);
    expect(verifySession(token)).toMatchObject({ sub: "alice", role: "responder", tenant: "acme", samlNameId: "alice@example.com", samlSessionIndex: "session-1" });
    const [payload, signature] = token.split(".");
    expect(verifySession(`${payload}x.${signature}`)).toBeNull();
    expect(verifySession(`${token}.`)).toBeNull();
    expect(verifySession(`${token}.extra`)).toBeNull();
    expect(verifySession(createSession({ sub: "alice", role: "responder", tenant: "acme" }, -1))).toBeNull();
  });

  it("maps configured access tokens to roles with hierarchy", () => {
    expect(authenticateAccessToken("admin-token")).toEqual({ sub: "inbox-admin", role: "admin", tenant: "default" });
    expect(authenticateAccessToken("viewer-token")).toEqual({ sub: "inbox-viewer", role: "viewer", tenant: "default" });
    expect(authenticateAccessToken("wrong")).toBeNull();
    expect(hasRole({ sub: "a", role: "admin", tenant: "t", exp: 1 }, "responder")).toBe(true);
    expect(hasRole({ sub: "a", role: "viewer", tenant: "t", exp: 1 }, "responder")).toBe(false);
  });
});
