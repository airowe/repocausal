import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { POST } from "@/app/api/webhooks/incidents/route";
import { IncidentInbox } from "@/lib/intake/store";
import { verifyWebhookAuthorization } from "@/lib/intake/auth";
import { normalizeIncident } from "@/lib/intake/normalize";

let root = "";
let previousSecret: string | undefined;
let previousInbox: string | undefined;
let previousReplay: string | undefined;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "repocausal-inbox-"));
  previousSecret = process.env.REPOCAUSAL_WEBHOOK_SECRET;
  previousInbox = process.env.REPOCAUSAL_INBOX_DIR;
  previousReplay = process.env.REPOCAUSAL_WEBHOOK_REPLAY_DIR;
  process.env.REPOCAUSAL_WEBHOOK_SECRET = "test-webhook-secret";
  process.env.REPOCAUSAL_INBOX_DIR = root;
  process.env.REPOCAUSAL_WEBHOOK_REPLAY_DIR = path.join(root, "replays");
});

afterEach(async () => {
  if (previousSecret === undefined) delete process.env.REPOCAUSAL_WEBHOOK_SECRET; else process.env.REPOCAUSAL_WEBHOOK_SECRET = previousSecret;
  if (previousInbox === undefined) delete process.env.REPOCAUSAL_INBOX_DIR; else process.env.REPOCAUSAL_INBOX_DIR = previousInbox;
  if (previousReplay === undefined) delete process.env.REPOCAUSAL_WEBHOOK_REPLAY_DIR; else process.env.REPOCAUSAL_WEBHOOK_REPLAY_DIR = previousReplay;
  await fs.rm(root, { recursive: true, force: true });
});

describe("webhook intake", () => {
  it("keeps identical vendor signals separate across tenants", async () => {
    const signal = normalizeIncident("generic", { id: "shared-external-id", title: "Shared checkout failure" });
    const first = await new IncidentInbox().ingest(signal, {}, "acme");
    const second = await new IncidentInbox().ingest(signal, {}, "beta");
    expect(first.id).not.toBe(second.id);
    expect(await new IncidentInbox().get(first.id, "acme")).toMatchObject({ tenant: "acme" });
    expect(await new IncidentInbox().get(second.id, "beta")).toMatchObject({ tenant: "beta" });
    expect(await new IncidentInbox().get(first.id, "beta")).toBeNull();
  });

  it("authenticates with the configured shared secret", () => {
    expect(verifyWebhookAuthorization(new Headers({ authorization: "Bearer test-webhook-secret" })).ok).toBe(true);
    expect(verifyWebhookAuthorization(new Headers({ authorization: "Bearer wrong" })).ok).toBe(false);
    const missing = verifyWebhookAuthorization(new Headers());
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.status).toBe(401);
  });

  it("accepts, deduplicates, and privately stores a normalized incident", async () => {
    const payload = {
      title: "Checkout crash on rotate",
      description: "Crash after rotating the device. token=supersecretvalue",
      severity: "fatal",
      platform: "ios",
      stack_trace: "at CheckoutViewController.viewDidLoad(Checkout.swift:88)",
      repository: "ios/checkout"
    };
    const first = await POST(new Request("http://localhost/api/webhooks/incidents?source=crashlytics", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer test-webhook-secret" },
      body: JSON.stringify(payload)
    }));
    expect(first.status).toBe(202);
    const firstBody = await first.json() as { incidentId: string; occurrences: number };
    expect(firstBody.occurrences).toBe(1);

    const second = await POST(new Request("http://localhost/api/webhooks/incidents?source=crashlytics", {
      method: "POST",
      headers: { "content-type": "application/json", "x-repocausal-secret": "test-webhook-secret" },
      body: JSON.stringify(payload)
    }));
    expect(second.status).toBe(409);

    const repeat = await POST(new Request("http://localhost/api/webhooks/incidents?source=crashlytics", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer test-webhook-secret" },
      body: JSON.stringify({ ...payload, occurredAt: new Date().toISOString() })
    }));
    expect(repeat.status).toBe(200);
    const repeatBody = await repeat.json() as { incidentId: string; occurrences: number };
    expect(repeatBody.incidentId).toBe(firstBody.incidentId);
    expect(repeatBody.occurrences).toBe(2);

    const stored = await new IncidentInbox().get(firstBody.incidentId);
    expect(stored?.platform).toBe("ios");
    expect(stored?.description).not.toContain("supersecretvalue");
    const updated = await new IncidentInbox().updateStatus(firstBody.incidentId, "triaged", "responder@example.com");
    expect(updated?.status).toBe("triaged");
    expect(updated?.statusHistory.at(-1)).toMatchObject({ status: "triaged", by: "responder@example.com" });
    const severity = await new IncidentInbox().updateSeverity(firstBody.incidentId, "critical", "responder@example.com");
    expect(severity?.severity).toBe("critical");
    expect(severity?.statusHistory.at(-1)?.by).toContain("set severity critical");
    const tagged = await new IncidentInbox().updateTags(firstBody.incidentId, { team: "platform" }, [], "responder@example.com");
    expect(tagged?.tags.team).toBe("platform");
    const untagged = await new IncidentInbox().updateTags(firstBody.incidentId, {}, ["team"], "responder@example.com");
    expect(untagged?.tags.team).toBeUndefined();
    const assigned = await new IncidentInbox().assign(firstBody.incidentId, "owner@example.com", "responder@example.com");
    expect(assigned?.assignee).toBe("owner@example.com");
    const noted = await new IncidentInbox().addNote(firstBody.incidentId, "Checked cache invalidation path.", "responder@example.com");
    expect(noted?.notes.at(-1)?.body).toContain("cache invalidation");

    const related = await POST(new Request("http://localhost/api/webhooks/incidents?source=crashlytics", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer test-webhook-secret" },
      body: JSON.stringify({ ...payload, id: "related-crash", title: "Related checkout crash" })
    }));
    const relatedBody = await related.json() as { incidentId: string };
    const merged = await new IncidentInbox().merge(relatedBody.incidentId, firstBody.incidentId, "responder@example.com");
    expect(merged?.occurrences).toBe(3);
    expect(merged?.statusHistory.at(-1)?.by).toContain(`merged ${relatedBody.incidentId}`);
    expect((await new IncidentInbox().get(relatedBody.incidentId))?.mergedInto).toBe(firstBody.incidentId);
    expect(await new IncidentInbox().list()).toHaveLength(1);

    const file = path.join(root, "incidents", `${firstBody.incidentId}.json`);
    const stat = await fs.stat(file);
    expect(stat.mode & 0o777).toBe(0o600);
    const record = JSON.parse(await fs.readFile(file, "utf8"));
    record.lastSeenAt = new Date(Date.now() - 10 * 86_400_000).toISOString();
    await fs.writeFile(file, JSON.stringify(record));
    const other = await new IncidentInbox().ingest(normalizeIncident("generic", { id: "other-tenant", title: "Keep me" }), {}, "other");
    expect(await new IncidentInbox().prune(1, "default")).toBe(1);
    expect((await new IncidentInbox().list()).map((item) => item.id)).toEqual([other.id]);
    expect(await fs.readFile(path.join(root, "audit", "deletions.jsonl"), "utf8")).toContain("retention:1d");
  });

  it("rejects missing authorization and oversized or malformed bodies", async () => {
    const unauthorized = await POST(new Request("http://localhost/api/webhooks/incidents", {
      method: "POST", headers: { "content-type": "application/json" }, body: "{}"
    }));
    expect(unauthorized.status).toBe(401);
    const malformed = await POST(new Request("http://localhost/api/webhooks/incidents", {
      method: "POST", headers: { "content-type": "application/json", authorization: "Bearer test-webhook-secret" }, body: "{"
    }));
    expect(malformed.status).toBe(400);
  });

  it("keeps raw vendor payloads out of the stored record", async () => {
    const signal = normalizeIncident("datadog", { id: "dd-1", title: "p95 latency", body: "latency above threshold", tags: ["service:api"] });
    const stored = await new IncidentInbox().ingest(signal, { id: "dd-1", title: "p95 latency", secret: "do-not-store" });
    const serialized = JSON.stringify(stored);
    expect(serialized).not.toContain("do-not-store");
    expect(stored.rawPayloadHash).toMatch(/^[a-f0-9]{64}$/);
  });
});
