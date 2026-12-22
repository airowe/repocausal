import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";

const auth = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock("@/lib/auth/server", () => ({ getSession: auth.session }));

import { POST as acknowledge } from "@/app/api/inbox/[id]/acknowledge/route";
import { POST as escalate } from "@/app/api/inbox/[id]/escalate/route";
import { IncidentInbox } from "@/lib/intake/store";
import { normalizeIncident } from "@/lib/intake/normalize";

let root = "";
let acmeId = "";
let betaId = "";
const previous = { inbox: process.env.CAUSEHOUND_INBOX_DIR, pg: process.env.CAUSEHOUND_POSTGRES_URL };
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-lifecycle-route-"));
  process.env.CAUSEHOUND_INBOX_DIR = root;
  delete process.env.CAUSEHOUND_POSTGRES_URL;
  const inbox = new IncidentInbox(root);
  acmeId = (await inbox.ingest(normalizeIncident("generic", { id: "route-acme", title: "Route lifecycle" }), {}, "acme")).id;
  betaId = (await inbox.ingest(normalizeIncident("generic", { id: "route-beta", title: "Other tenant" }), {}, "beta")).id;
  auth.session.mockReset().mockResolvedValue({ sub: "alice@example.com", role: "responder", tenant: "acme", exp: Math.floor(Date.now() / 1000) + 3600 });
});
afterEach(async () => {
  if (previous.inbox === undefined) delete process.env.CAUSEHOUND_INBOX_DIR; else process.env.CAUSEHOUND_INBOX_DIR = previous.inbox;
  if (previous.pg === undefined) delete process.env.CAUSEHOUND_POSTGRES_URL; else process.env.CAUSEHOUND_POSTGRES_URL = previous.pg;
  await fs.rm(root, { recursive: true, force: true });
});

function request(body: unknown, origin?: string): Request {
  return new Request("http://localhost/api/inbox/aaaaaaaaaaaaaaaa/acknowledge", {
    method: "POST",
    headers: { "content-type": "application/json", ...(origin ? { origin } : {}) },
    body: JSON.stringify(body)
  });
}

describe("inbox lifecycle routes", () => {
  it("enforces authentication, role, origin and tenant isolation for acknowledgement", async () => {
    auth.session.mockResolvedValueOnce(null);
    expect((await acknowledge(request({}), { params: Promise.resolve({ id: acmeId }) })).status).toBe(401);
    auth.session.mockResolvedValueOnce({ sub: "viewer", role: "viewer", tenant: "acme", exp: 1 });
    expect((await acknowledge(request({}), { params: Promise.resolve({ id: acmeId }) })).status).toBe(403);
    expect((await acknowledge(request({}, "https://evil.example"), { params: Promise.resolve({ id: acmeId }) })).status).toBe(403);

    const ok = await acknowledge(request({ assignee: "oncall@example.com" }), { params: Promise.resolve({ id: acmeId }) });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ incident: { id: acmeId, status: "investigating", acknowledgedBy: "alice@example.com", assignee: "oncall@example.com" } });
    expect((await acknowledge(request({}), { params: Promise.resolve({ id: betaId }) })).status).toBe(404);
  });

  it("escalates an authorized tenant incident and validates the target", async () => {
    const invalid = await escalate(request({ reason: "no target" }), { params: Promise.resolve({ id: acmeId }) });
    expect(invalid.status).toBe(400);
    const response = await escalate(request({ target: "database-oncall@example.com", reason: "Connection pool exhaustion" }), { params: Promise.resolve({ id: acmeId }) });
    expect(response.status).toBe(200);
    const payload = await response.json() as { incident: { assignee: string; escalations: Array<{ target: string; reason: string }> } };
    expect(payload.incident.assignee).toBe("database-oncall@example.com");
    expect(payload.incident.escalations[0]).toMatchObject({ target: "database-oncall@example.com", reason: "Connection pool exhaustion" });
    expect((await escalate(request({ target: "other" }), { params: Promise.resolve({ id: betaId }) })).status).toBe(404);
  });
});
