import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { authenticateAccessToken, createSession, hasRole, verifySession } from "@/lib/auth/session";

const previous = { secret: process.env.REPOCAUSAL_SESSION_SECRET, inbox: process.env.REPOCAUSAL_INBOX_TOKEN, viewer: process.env.REPOCAUSAL_VIEWER_TOKEN };
beforeEach(() => {
  process.env.REPOCAUSAL_SESSION_SECRET = "test-session-secret-at-least-24-chars";
  process.env.REPOCAUSAL_INBOX_TOKEN = "admin-token";
  process.env.REPOCAUSAL_VIEWER_TOKEN = "viewer-token";
});
afterEach(() => {
  if (previous.secret === undefined) delete process.env.REPOCAUSAL_SESSION_SECRET; else process.env.REPOCAUSAL_SESSION_SECRET = previous.secret;
  if (previous.inbox === undefined) delete process.env.REPOCAUSAL_INBOX_TOKEN; else process.env.REPOCAUSAL_INBOX_TOKEN = previous.inbox;
  if (previous.viewer === undefined) delete process.env.REPOCAUSAL_VIEWER_TOKEN; else process.env.REPOCAUSAL_VIEWER_TOKEN = previous.viewer;
});

describe("inbox sessions", () => {
  it("signs, verifies, expires and rejects tampered sessions", () => {
    const token = createSession({ sub: "alice", role: "responder" }, 60);
    expect(verifySession(token)).toMatchObject({ sub: "alice", role: "responder" });
    const [payload, signature] = token.split(".");
    expect(verifySession(`${payload}x.${signature}`)).toBeNull();
    expect(verifySession(createSession({ sub: "alice", role: "responder" }, -1))).toBeNull();
  });

  it("maps configured access tokens to roles with hierarchy", () => {
    expect(authenticateAccessToken("admin-token")).toEqual({ sub: "inbox-admin", role: "admin" });
    expect(authenticateAccessToken("viewer-token")).toEqual({ sub: "inbox-viewer", role: "viewer" });
    expect(authenticateAccessToken("wrong")).toBeNull();
    expect(hasRole({ sub: "a", role: "admin", exp: 1 }, "responder")).toBe(true);
    expect(hasRole({ sub: "a", role: "viewer", exp: 1 }, "responder")).toBe(false);
  });
});
