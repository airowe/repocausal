import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomBytes, generateKeyPairSync } from "node:crypto";

const mocks = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock("@/lib/auth/server", () => ({ getSession: mocks.getSession }));

import { GET as teamMapGet, PUT as teamMapPut } from "@/app/api/admin/team-map/route";
import { GET as policyGet, PUT as policyPut } from "@/app/api/admin/tenant-policy/route";
import { GET as huseControlGet, PUT as huseControlPut } from "@/app/api/admin/huse/control/route";
import { POST as huseApprove } from "@/app/api/admin/huse/approve/route";
import { POST as huseCancel } from "@/app/api/admin/huse/jobs/[id]/cancel/route";
import { POST as huseRetry } from "@/app/api/admin/huse/jobs/[id]/retry/route";
import { GET as auditExportGet } from "@/app/api/admin/audit/export/route";
import { GET as tenantExportGet } from "@/app/api/admin/tenant/export/route";
import { POST as rotateKeys } from "@/app/api/admin/rotate-keys/route";
import { GET as ledgerAttestationGet } from "@/app/api/admin/ledger/attestation/route";
import { GET as archivesGet, POST as archivesRestore } from "@/app/api/admin/tenant/archives/[id]/route";
import { DELETE as tenantDelete } from "@/app/api/admin/tenant/delete/route";
import { FileJobQueue } from "@/lib/jobs/durable-queue";
import { IncidentInbox } from "@/lib/intake/store";
import { normalizeIncident } from "@/lib/intake/normalize";
import { EvidenceLedger } from "@/lib/audit/evidence-ledger";

const originalEnv = { ...process.env };
const originalCwd = process.cwd();
const sessions = {
  admin: { sub: "acme-admin", role: "admin" as const, tenant: "acme", exp: Math.floor(Date.now() / 1000) + 3600 },
  viewer: { sub: "acme-viewer", role: "viewer" as const, tenant: "acme", exp: Math.floor(Date.now() / 1000) + 3600 }
};
let root = "";

function request(url: string, method = "GET", body?: unknown, origin = "http://localhost"): Request {
  return new Request(`http://localhost${url}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...(origin ? { origin } : {}),
      host: "localhost"
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
}

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-admin-routes-"));
  process.chdir(root);
  process.env = {
    ...originalEnv,
    CAUSEHOUND_INBOX_DIR: path.join(root, "inbox"),
    CAUSEHOUND_JOB_DIR: path.join(root, "jobs"),
    CAUSEHOUND_QUARANTINE_DIR: path.join(root, "quarantine"),
    CAUSEHOUND_ANALYSIS_CACHE_DIR: path.join(root, "cache"),
    CAUSEHOUND_WEBHOOK_REPLAY_DIR: path.join(root, "replays"),
    CAUSEHOUND_RATE_LIMIT_DIR: path.join(root, "rate"),
    CAUSEHOUND_SESSION_REVOCATION_FILE: path.join(root, "revoked.json"),
    CAUSEHOUND_JOB_CONTROL_FILE: path.join(root, "jobs", "control.json"),
    CAUSEHOUND_EVIDENCE_LEDGER: path.join(root, "ledger.jsonl"),
    CAUSEHOUND_MEMORY_FILE: path.join(root, "memory.json"),
    CAUSEHOUND_SAML_CACHE_DIR: path.join(root, "saml")
  };
  delete process.env.CAUSEHOUND_POSTGRES_URL;
  delete process.env.CAUSEHOUND_TEAM_MAP;
  delete process.env.CAUSEHOUND_CMK;
  delete process.env.CAUSEHOUND_CMK_FILE;
  delete process.env.CAUSEHOUND_LEDGER_SIGNING_KEY;
  mocks.getSession.mockReset();
});

afterEach(async () => {
  process.chdir(originalCwd);
  process.env = { ...originalEnv };
  await fs.rm(root, { recursive: true, force: true });
});

describe("admin route behavior matrix", () => {
  it("enforces authentication, admin role, origin and tenant-scoped reads and writes", async () => {
    mocks.getSession.mockResolvedValueOnce(null);
    expect((await teamMapGet()).status).toBe(401);
    mocks.getSession.mockResolvedValueOnce(sessions.viewer);
    expect((await teamMapGet()).status).toBe(403);
    mocks.getSession.mockResolvedValueOnce(null);
    expect((await teamMapPut(request("/api/admin/team-map", "PUT", {}, ""))).status).toBe(401);

    mocks.getSession.mockResolvedValue(sessions.admin);
    expect((await teamMapGet()).status).toBe(200);
    expect((await policyGet()).status).toBe(200);
    expect((await huseControlGet()).status).toBe(200);
    expect((await teamMapPut(request("/api/admin/team-map", "PUT", { admins: { role: "admin", tenant: "acme" } }, "https://evil.example"))).status).toBe(403);

    const teamMap = await teamMapPut(request("/api/admin/team-map", "PUT", { admins: { role: "admin", tenant: "acme" } }));
    expect(teamMap.status).toBe(200);
    expect(await teamMap.json()).toMatchObject({ teamMap: { admins: { role: "admin", tenant: "acme" } } });

    const policy = await policyPut(request("/api/admin/tenant-policy", "PUT", { retentionDays: 30, webhookRateLimitPerMinute: 60 }));
    expect(policy.status).toBe(200);
    expect(await policy.json()).toMatchObject({ policy: { retentionDays: 30, webhookRateLimitPerMinute: 60 } });

    const control = await huseControlPut(request("/api/admin/huse/control", "PUT", { paused: true, reason: "maintenance" }));
    expect(control.status).toBe(200);
    expect(await control.json()).toMatchObject({ control: { paused: true, reason: "maintenance" } });

    expect((await policyPut(request("/api/admin/tenant-policy", "PUT", { retentionDays: 0 }))).status).toBe(400);
    expect((await huseControlPut(request("/api/admin/huse/control", "PUT", {}))).status).toBe(400);
    const malformed = () => new Request("http://localhost/api/admin/huse/control", {
      method: "PUT",
      headers: { "content-type": "application/json", origin: "http://localhost", host: "localhost" },
      body: "{"
    });
    expect((await huseControlPut(malformed())).status).toBe(400);
    expect((await policyPut(malformed())).status).toBe(400);
    expect((await teamMapPut(malformed())).status).toBe(400);
  });

  it("approves, cancels and retries only the caller's tenant jobs", async () => {
    const queue = new FileJobQueue(process.env.CAUSEHOUND_JOB_DIR);
    await queue.enqueue({
      type: "incident-commander",
      tenant: "acme",
      payload: { tenant: "acme", incidentId: "inc-approval", stage: "awaiting-approval", data: {} }
    });
    const cancellable = await queue.enqueue({ type: "incident-commander", tenant: "acme", payload: { tenant: "acme", incidentId: "inc-cancel", stage: "received", data: {} } });
    const dead = await queue.enqueue({ type: "incident-commander", tenant: "acme", payload: { tenant: "acme", incidentId: "inc-retry", stage: "received", data: {} } });
    await queue.cancel(dead.id, "failed for retry");
    const other = await queue.enqueue({ type: "incident-commander", tenant: "beta", payload: { tenant: "beta", incidentId: "inc-other", stage: "awaiting-approval", data: {} } });

    mocks.getSession.mockResolvedValueOnce(null);
    expect((await huseApprove(request("/api/admin/huse/approve", "POST", { incidentId: "inc-approval", tenant: "acme" }))).status).toBe(401);
    mocks.getSession.mockResolvedValueOnce(sessions.viewer);
    expect((await huseApprove(request("/api/admin/huse/approve", "POST", { incidentId: "inc-approval", tenant: "acme" }))).status).toBe(403);
    mocks.getSession.mockResolvedValue(sessions.admin);
    expect((await huseApprove(request("/api/admin/huse/approve", "POST", { incidentId: "inc-approval", tenant: "beta" }))).status).toBe(403);
    expect((await huseApprove(request("/api/admin/huse/approve", "POST", { incidentId: "inc-approval" }))).status).toBe(400);

    const approved = await huseApprove(request("/api/admin/huse/approve", "POST", { incidentId: "inc-approval", tenant: "acme" }));
    expect(approved.status).toBe(200);
    expect(await approved.json()).toMatchObject({ job: { tenant: "acme" } });

    expect((await huseCancel(request(`/api/admin/huse/jobs/${other.id}/cancel`, "POST"), { params: Promise.resolve({ id: other.id }) })).status).toBe(404);
    expect((await huseCancel(request(`/api/admin/huse/jobs/${cancellable.id}/cancel`, "POST"), { params: Promise.resolve({ id: cancellable.id }) })).status).toBe(200);

    expect((await huseRetry(request(`/api/admin/huse/jobs/${other.id}/retry`, "POST"), { params: Promise.resolve({ id: other.id }) })).status).toBe(404);
    expect((await huseRetry(request(`/api/admin/huse/jobs/${dead.id}/retry`, "POST"), { params: Promise.resolve({ id: dead.id }) })).status).toBe(200);
  });

  it("exports, archives, restores, rotates keys and attests the ledger for one tenant", async () => {
    const key = randomBytes(32);
    process.env.CAUSEHOUND_CMK = key.toString("base64");
    const inbox = new IncidentInbox(process.env.CAUSEHOUND_INBOX_DIR, new (await import("@/lib/security/data-cipher")).DataCipher(key));
    const stored = await inbox.ingest(normalizeIncident("generic", { id: "admin-data", title: "Admin data" }), {}, "acme");
    mocks.getSession.mockResolvedValue(sessions.admin);

    const auditResponse = await auditExportGet(request("/api/admin/audit/export"));
    expect(auditResponse.status).toBe(200);
    expect(auditResponse.headers.get("content-type")).toContain("text/markdown");

    const bundleResponse = await tenantExportGet();
    expect(bundleResponse.status).toBe(200);
    expect(await bundleResponse.json()).toMatchObject({ tenant: "acme", stores: { incidents: { status: "exported" } } });

    expect((await tenantDelete(request("/api/admin/tenant/delete", "DELETE", { confirm: "wrong" }))).status).toBe(400);
    const deletedResponse = await tenantDelete(request("/api/admin/tenant/delete", "DELETE", { confirm: "acme" }));
    expect(deletedResponse.status).toBe(200);
    const deleted = await deletedResponse.json() as { archivePath: string };
    const archiveId = path.basename(deleted.archivePath);
    const archive = await archivesGet(request(`/api/admin/tenant/archives/${archiveId}`), { params: Promise.resolve({ id: archiveId }) });
    expect(archive.status).toBe(200);
    expect(await archive.json()).toMatchObject({ tenant: "acme", incidents: [{ id: stored.id, title: "Admin data" }] });
    expect((await archivesRestore(request(`/api/admin/tenant/archives/${archiveId}`, "POST"), { params: Promise.resolve({ id: archiveId }) })).status).toBe(200);

    const rotated = await rotateKeys(request("/api/admin/rotate-keys", "POST"));
    expect(rotated.status).toBe(200);
    expect(await rotated.json()).toMatchObject({ rotated: 2 });

    expect((await ledgerAttestationGet()).status).toBe(503);
    const keys = generateKeyPairSync("ed25519", { publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
    process.env.CAUSEHOUND_LEDGER_SIGNING_KEY = keys.privateKey;
    await new EvidenceLedger().append({ kind: "review", actor: "acme-admin", tenant: "acme", subject: stored.id, payload: { ok: true } });
    const attestation = await ledgerAttestationGet();
    expect(attestation.status).toBe(200);
    expect(await attestation.json()).toMatchObject({ ledger: "causehound-evidence", signer: "acme-admin" });
  });
});
