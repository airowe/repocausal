import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";

const mocks = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock("@/lib/auth/server", () => ({ getSession: mocks.session }));

import { GET } from "@/app/api/inbox/route";
import { IncidentInbox } from "@/lib/intake/store";
import { normalizeIncident } from "@/lib/intake/normalize";

let root = "";
const previous = { inbox: process.env.CAUSEHOUND_INBOX_DIR, postgres: process.env.CAUSEHOUND_POSTGRES_URL };

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-inbox-page-"));
  process.env.CAUSEHOUND_INBOX_DIR = root;
  delete process.env.CAUSEHOUND_POSTGRES_URL;
  mocks.session.mockReset();
});

afterEach(async () => {
  if (previous.inbox === undefined) delete process.env.CAUSEHOUND_INBOX_DIR; else process.env.CAUSEHOUND_INBOX_DIR = previous.inbox;
  if (previous.postgres === undefined) delete process.env.CAUSEHOUND_POSTGRES_URL; else process.env.CAUSEHOUND_POSTGRES_URL = previous.postgres;
  await fs.rm(root, { recursive: true, force: true });
});

describe("inbox list route", () => {
  it("requires a session and returns tenant-scoped pages beyond the first 200", async () => {
    const inbox = new IncidentInbox(root);
    for (let index = 0; index < 205; index += 1) {
      await inbox.ingest(normalizeIncident("generic", { id: `page-${index}`, title: `Incident ${index}` }), {}, "acme");
    }
    await inbox.ingest(normalizeIncident("generic", { id: "other", title: "Other tenant" }), {}, "beta");

    expect((await GET(new Request("http://localhost/api/inbox"))).status).toBe(401);
    mocks.session.mockResolvedValue({ sub: "viewer", role: "viewer", tenant: "acme", exp: Math.floor(Date.now() / 1000) + 60 });
    const response = await GET(new Request("http://localhost/api/inbox?offset=200&limit=200"));
    expect(response.status).toBe(200);
    const body = await response.json() as { incidents: Array<{ tenant: string }>; total: number; offset: number; limit: number };
    expect(body).toMatchObject({ total: 205, offset: 200, limit: 200 });
    expect(body.incidents).toHaveLength(5);
    expect(body.incidents.every((item) => item.tenant === "acme")).toBe(true);

    const clamped = await GET(new Request("http://localhost/api/inbox?offset=-5&limit=99999"));
    expect(await clamped.json()).toMatchObject({ offset: 0, limit: 500, total: 205 });
  }, 30_000);
});
