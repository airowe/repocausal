import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";

const mocks = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock("@/lib/auth/server", () => ({ getSession: mocks.getSession }));

import { PATCH as updateIncident } from "@/app/api/inbox/[id]/route";
import { POST as collaborate } from "@/app/api/inbox/[id]/collaboration/route";
import { POST as notify } from "@/app/api/inbox/[id]/notify/route";
import { POST as split } from "@/app/api/inbox/[id]/split/route";
import { POST as merge } from "@/app/api/inbox/merge/route";
import { IncidentInbox } from "@/lib/intake/store";
import { normalizeIncident } from "@/lib/intake/normalize";

const originalEnv = { ...process.env };
const sessions = {
  responder: { sub: "acme-responder", role: "responder" as const, tenant: "acme", exp: Math.floor(Date.now() / 1000) + 3600 },
  viewer: { sub: "acme-viewer", role: "viewer" as const, tenant: "acme", exp: Math.floor(Date.now() / 1000) + 3600 }
};
let root = "";
let acmeFirstId = "";
let acmeSecondId = "";
let betaId = "";

function request(url: string, method: string, body?: unknown): Request {
  return new Request(`http://localhost${url}`, {
    method,
    headers: { "content-type": "application/json", origin: "http://localhost", host: "localhost" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
}

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-inbox-routes-"));
  process.env = {
    ...originalEnv,
    CAUSEHOUND_INBOX_DIR: root,
    CAUSEHOUND_EVIDENCE_LEDGER: path.join(root, "ledger.jsonl"),
    CAUSEHOUND_WEBHOOK_REPLAY_DIR: path.join(root, "replays"),
    CAUSEHOUND_RATE_LIMIT_DIR: path.join(root, "rate")
  };
  delete process.env.CAUSEHOUND_POSTGRES_URL;
  delete process.env.CAUSEHOUND_SLACK_WEBHOOK_URL;
  mocks.getSession.mockReset();
  const inbox = new IncidentInbox(root);
  const firstSignal = normalizeIncident("generic", { id: "matrix-first", title: "First matrix incident" });
  await inbox.ingest(firstSignal, { event: 1 }, "acme");
  const first = await inbox.ingest(firstSignal, { event: 2 }, "acme");
  acmeFirstId = first.id;
  acmeSecondId = (await inbox.ingest(normalizeIncident("generic", { id: "matrix-second", title: "Second matrix incident" }), { event: 3 }, "acme")).id;
  betaId = (await inbox.ingest(normalizeIncident("generic", { id: "matrix-other", title: "Other tenant incident" }), { event: 4 }, "beta")).id;
});

afterEach(async () => {
  process.env = { ...originalEnv };
  await fs.rm(root, { recursive: true, force: true });
});

describe("inbox route behavior matrix", () => {
  it("enforces roles and tenant isolation for status and collaboration updates", async () => {
    mocks.getSession.mockResolvedValueOnce(null);
    expect((await updateIncident(request(`/api/inbox/${acmeFirstId}`, "PATCH", { status: "triaged" }), { params: Promise.resolve({ id: acmeFirstId }) })).status).toBe(401);
    mocks.getSession.mockResolvedValueOnce(sessions.viewer);
    expect((await updateIncident(request(`/api/inbox/${acmeFirstId}`, "PATCH", { status: "triaged" }), { params: Promise.resolve({ id: acmeFirstId }) })).status).toBe(403);

    mocks.getSession.mockResolvedValue(sessions.responder);
    const malformed = new Request(`http://localhost/api/inbox/${acmeFirstId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json", origin: "http://localhost", host: "localhost" },
      body: "{"
    });
    expect((await updateIncident(malformed, { params: Promise.resolve({ id: acmeFirstId }) })).status).toBe(400);
    const updated = await updateIncident(request(`/api/inbox/${acmeFirstId}`, "PATCH", { status: "triaged", severity: "critical" }), { params: Promise.resolve({ id: acmeFirstId }) });
    expect(updated.status).toBe(200);
    expect(await updated.json()).toMatchObject({ incident: { id: acmeFirstId, tenant: "acme", status: "triaged", severity: "critical" } });
    expect((await updateIncident(request(`/api/inbox/${betaId}`, "PATCH", { status: "triaged" }), { params: Promise.resolve({ id: betaId }) })).status).toBe(404);

    const collaboration = await collaborate(request(`/api/inbox/${acmeFirstId}/collaboration`, "POST", {
      assignee: "owner@example.com",
      note: "Investigating cache path",
      tags: { area: "api" }
    }), { params: Promise.resolve({ id: acmeFirstId }) });
    expect(collaboration.status).toBe(200);
    expect(await collaboration.json()).toMatchObject({
      incident: { id: acmeFirstId, assignee: "owner@example.com", tags: { area: "api" } }
    });
    expect((await collaborate(request(`/api/inbox/${acmeFirstId}/collaboration`, "POST", {}), { params: Promise.resolve({ id: acmeFirstId }) })).status).toBe(400);
    expect((await collaborate(request(`/api/inbox/${betaId}/collaboration`, "POST", { note: "x" }), { params: Promise.resolve({ id: betaId }) })).status).toBe(404);
  });

  it("previews notifications only after authentication, role and sink checks", async () => {
    mocks.getSession.mockResolvedValueOnce(null);
    expect((await notify(request(`/api/inbox/${acmeFirstId}/notify`, "POST", { dryRun: true }), { params: Promise.resolve({ id: acmeFirstId }) })).status).toBe(401);
    mocks.getSession.mockResolvedValueOnce(sessions.viewer);
    expect((await notify(request(`/api/inbox/${acmeFirstId}/notify`, "POST", { dryRun: true }), { params: Promise.resolve({ id: acmeFirstId }) })).status).toBe(403);
    mocks.getSession.mockResolvedValue(sessions.responder);
    expect((await notify(request(`/api/inbox/${acmeFirstId}/notify`, "POST", { dryRun: true }), { params: Promise.resolve({ id: acmeFirstId }) })).status).toBe(503);

    process.env.CAUSEHOUND_SLACK_WEBHOOK_URL = "https://hooks.example/slack";
    const preview = await notify(request(`/api/inbox/${acmeFirstId}/notify`, "POST", { dryRun: true }), { params: Promise.resolve({ id: acmeFirstId }) });
    expect(preview.status).toBe(200);
    expect(await preview.json()).toMatchObject({ decision: { decision: "notify", sinkIds: ["slack"] }, dryRun: true, delivered: 0 });
  });

  it("splits and merges within the tenant and rejects another tenant's incident", async () => {
    const inbox = new IncidentInbox(root);
    const before = await inbox.get(acmeFirstId, "acme");
    expect(before?.events).toHaveLength(2);
    mocks.getSession.mockResolvedValue(sessions.responder);

    expect((await split(request(`/api/inbox/${acmeFirstId}/split`, "POST", {}), { params: Promise.resolve({ id: acmeFirstId }) })).status).toBe(400);
    expect((await split(new Request(`http://localhost/api/inbox/${acmeFirstId}/split`, { method: "POST", headers: { origin: "http://localhost", host: "localhost" }, body: "{" }), { params: Promise.resolve({ id: acmeFirstId }) })).status).toBe(400);
    expect((await merge(new Request("http://localhost/api/inbox/merge", { method: "POST", headers: { origin: "http://localhost", host: "localhost" }, body: "{" }))).status).toBe(400);
    expect((await split(request(`/api/inbox/${betaId}/split`, "POST", { eventIds: ["x"] }), { params: Promise.resolve({ id: betaId }) })).status).toBe(404);
    const splitResponse = await split(request(`/api/inbox/${acmeFirstId}/split`, "POST", { eventIds: [before!.events[1].id] }), { params: Promise.resolve({ id: acmeFirstId }) });
    expect(splitResponse.status).toBe(200);
    expect(await splitResponse.json()).toMatchObject({ incident: { tenant: "acme" }, source: { id: acmeFirstId, tenant: "acme" } });

    expect((await merge(request("/api/inbox/merge", "POST", { sourceId: acmeSecondId, targetId: betaId }))).status).toBe(404);
    const merged = await merge(request("/api/inbox/merge", "POST", { sourceId: acmeSecondId, targetId: acmeFirstId }));
    expect(merged.status).toBe(200);
    expect(await merged.json()).toMatchObject({ incident: { id: acmeFirstId, tenant: "acme" }, source: { id: acmeSecondId, mergedInto: acmeFirstId } });
  });
});
