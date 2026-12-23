import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  redirect: vi.fn((target: string): never => { throw new Error(`REDIRECT:${target}`); }),
  loadDemoDataset: vi.fn(async () => ({ investigations: [], benchmarkReport: null }))
}));

vi.mock("@/lib/auth/server", () => ({ getSession: mocks.getSession }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("@/lib/demo/load-demo-data", () => ({ loadDemoDataset: mocks.loadDemoDataset }));

import HomePage from "@/app/page";
import { IncidentInbox } from "@/lib/intake/store";
import { normalizeIncident } from "@/lib/intake/normalize";

let root = "";
let acmeId = "";
let betaId = "";
const previous = { inbox: process.env.CAUSEHOUND_INBOX_DIR, postgres: process.env.CAUSEHOUND_POSTGRES_URL };

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-intake-handoff-"));
  process.env.CAUSEHOUND_INBOX_DIR = root;
  delete process.env.CAUSEHOUND_POSTGRES_URL;
  const inbox = new IncidentInbox(root);
  acmeId = (await inbox.ingest(normalizeIncident("generic", { id: "handoff-acme", title: "Acme intake title", description: "Acme private description" }), {}, "acme")).id;
  betaId = (await inbox.ingest(normalizeIncident("generic", { id: "handoff-beta", title: "Beta intake title", description: "Beta private description" }), {}, "beta")).id;
  mocks.getSession.mockReset();
  mocks.redirect.mockClear();
  mocks.loadDemoDataset.mockClear();
});

afterEach(async () => {
  if (previous.inbox === undefined) delete process.env.CAUSEHOUND_INBOX_DIR; else process.env.CAUSEHOUND_INBOX_DIR = previous.inbox;
  if (previous.postgres === undefined) delete process.env.CAUSEHOUND_POSTGRES_URL; else process.env.CAUSEHOUND_POSTGRES_URL = previous.postgres;
  await fs.rm(root, { recursive: true, force: true });
});

function propsOf(element: unknown): { initialIntake: { id: string; tenant: string; title: string; description: string } | null } {
  return (element as { props: { initialIntake: { id: string; tenant: string; title: string; description: string } | null } }).props;
}

describe("authenticated inbox intake handoff", () => {
  it("redirects anonymous intake requests to login without loading or returning incident data", async () => {
    mocks.getSession.mockResolvedValue(null);
    const expected = `REDIRECT:/login?next=${encodeURIComponent(`/?intake=${acmeId}`)}`;
    await expect(HomePage({ searchParams: Promise.resolve({ intake: acmeId }) })).rejects.toThrow(expected);
    expect(mocks.loadDemoDataset).not.toHaveBeenCalled();
  });

  it("returns the signed-in tenant's incident", async () => {
    mocks.getSession.mockResolvedValue({ sub: "acme-admin", role: "admin", tenant: "acme", exp: Math.floor(Date.now() / 1000) + 3600 });
    const props = propsOf(await HomePage({ searchParams: Promise.resolve({ intake: acmeId }) }));
    expect(props.initialIntake).toMatchObject({ id: acmeId, tenant: "acme", title: "Acme intake title", description: "Acme private description" });
  });

  it("does not expose another tenant's incident to a signed-in tenant", async () => {
    mocks.getSession.mockResolvedValue({ sub: "acme-admin", role: "admin", tenant: "acme", exp: Math.floor(Date.now() / 1000) + 3600 });
    const props = propsOf(await HomePage({ searchParams: Promise.resolve({ intake: betaId }) }));
    expect(props.initialIntake).toBeNull();
  });

  it("keeps the public replay available without an intake parameter", async () => {
    mocks.getSession.mockResolvedValue(null);
    const props = propsOf(await HomePage({ searchParams: Promise.resolve({}) }));
    expect(props.initialIntake).toBeNull();
    expect(mocks.getSession).not.toHaveBeenCalled();
    expect(mocks.loadDemoDataset).toHaveBeenCalledTimes(1);
  });
});
