import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  policy: vi.fn()
}));

vi.mock("@/lib/auth/server", () => ({ requireSession: mocks.session }));
vi.mock("@/lib/tenants/policy", () => ({ getTenantPolicy: mocks.policy }));
vi.mock("@/components/inbox/inbox-client", () => ({
  InboxClient: () => null
}));

import InboxPage from "@/app/inbox/page";
import { IncidentInbox } from "@/lib/intake/store";
import { normalizeIncident } from "@/lib/intake/normalize";

let root = "";
const previous = {
  inbox: process.env.CAUSEHOUND_INBOX_DIR,
  postgres: process.env.CAUSEHOUND_POSTGRES_URL,
  retention: process.env.CAUSEHOUND_INBOX_RETENTION_DAYS
};

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-inbox-retention-route-"));
  process.env.CAUSEHOUND_INBOX_DIR = root;
  delete process.env.CAUSEHOUND_POSTGRES_URL;
  delete process.env.CAUSEHOUND_INBOX_RETENTION_DAYS;
  mocks.session.mockReset().mockResolvedValue({ sub: "acme-viewer", role: "viewer", tenant: "acme", exp: Math.floor(Date.now() / 1000) + 3600 });
  mocks.policy.mockReset().mockResolvedValue({ retentionDays: 1 });
});

afterEach(async () => {
  for (const [key, value] of Object.entries({
    CAUSEHOUND_INBOX_DIR: previous.inbox,
    CAUSEHOUND_POSTGRES_URL: previous.postgres,
    CAUSEHOUND_INBOX_RETENTION_DAYS: previous.retention
  })) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  await fs.rm(root, { recursive: true, force: true });
});

async function seed(): Promise<{ acmeOld: string; betaOld: string; acmeRecent: string }> {
  const inbox = new IncidentInbox(root);
  const acmeOld = (await inbox.ingest(normalizeIncident("generic", { id: "route-acme-old", title: "Acme old" }), {}, "acme")).id;
  const betaOld = (await inbox.ingest(normalizeIncident("generic", { id: "route-beta-old", title: "Beta old" }), {}, "beta")).id;
  const acmeRecent = (await inbox.ingest(normalizeIncident("generic", { id: "route-acme-recent", title: "Acme recent" }), {}, "acme")).id;
  for (const id of [acmeOld, betaOld]) {
    const file = path.join(root, "incidents", `${id}.json`);
    const record = JSON.parse(await fs.readFile(file, "utf8"));
    record.lastSeenAt = new Date(Date.now() - 10 * 86_400_000).toISOString();
    await fs.writeFile(file, JSON.stringify(record));
  }
  return { acmeOld, betaOld, acmeRecent };
}

describe("inbox retention route", () => {
  it("prunes the policy tenant only and renders only that tenant's incidents", async () => {
    const { acmeOld, betaOld, acmeRecent } = await seed();
    const element = await InboxPage({ searchParams: Promise.resolve({}) });
    const listed = ((element as unknown as { props: { children: { props: { incidents: Array<{ tenant: string }> } } } }).props.children.props.incidents);
    const inbox = new IncidentInbox(root);
    expect(await inbox.get(acmeOld, "acme")).toBeNull();
    expect(await inbox.get(betaOld, "beta")).not.toBeNull();
    expect(await inbox.get(acmeRecent, "acme")).not.toBeNull();
    expect(listed.length).toBe(1);
    expect(listed.every((item) => item.tenant === "acme")).toBe(true);
    expect(listed.some((item) => item.tenant === "beta")).toBe(false);
  });

  it("uses the environment retention default without pruning another tenant", async () => {
    const { acmeOld, betaOld } = await seed();
    mocks.policy.mockResolvedValue({});
    process.env.CAUSEHOUND_INBOX_RETENTION_DAYS = "1";
    await InboxPage({ searchParams: Promise.resolve({}) });
    const inbox = new IncidentInbox(root);
    expect(await inbox.get(acmeOld, "acme")).toBeNull();
    expect(await inbox.get(betaOld, "beta")).not.toBeNull();
  });
});
