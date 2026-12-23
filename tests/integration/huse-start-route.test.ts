import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";

const mocks = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock("@/lib/auth/server", () => ({ getSession: mocks.getSession }));

import { POST as startHuse } from "@/app/api/admin/huse/start/route";
import { FileJobQueue } from "@/lib/jobs/durable-queue";

const originalEnv = { ...process.env };
const originalCwd = process.cwd();
const admin = { sub: "acme-admin", role: "admin" as const, tenant: "acme", exp: Math.floor(Date.now() / 1000) + 3600 };
const viewer = { sub: "acme-viewer", role: "viewer" as const, tenant: "acme", exp: Math.floor(Date.now() / 1000) + 3600 };
let root = "";

function request(body: unknown, origin = "http://localhost"): Request {
  return new Request("http://localhost/api/admin/huse/start", {
    method: "POST",
    headers: { "content-type": "application/json", origin, host: "localhost" },
    body: JSON.stringify(body)
  });
}

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-huse-start-"));
  process.chdir(root);
  await fs.mkdir(path.join(root, "authorized"), { recursive: true });
  await fs.writeFile(path.join(root, "authorized", "incident.json"), "{}");
  process.env = {
    ...originalEnv,
    CAUSEHOUND_ROOT: path.join(root, "authorized"),
    CAUSEHOUND_JOB_DIR: path.join(root, "jobs"),
    CAUSEHOUND_JOB_CONTROL_FILE: path.join(root, "jobs", "control.json"),
    CAUSEHOUND_EVIDENCE_LEDGER: path.join(root, "ledger.jsonl"),
    CAUSEHOUND_INBOX_DIR: path.join(root, "inbox")
  };
  delete process.env.CAUSEHOUND_POSTGRES_URL;
  mocks.getSession.mockReset();
});

afterEach(async () => {
  process.chdir(originalCwd);
  process.env = { ...originalEnv };
  await fs.rm(root, { recursive: true, force: true });
});

describe("Huse start route", () => {
  it("requires admin access, same origin and the session tenant", async () => {
    mocks.getSession.mockResolvedValueOnce(null);
    expect((await startHuse(request({ incidentId: "inc-1" }))).status).toBe(401);
    mocks.getSession.mockResolvedValueOnce(viewer);
    expect((await startHuse(request({ incidentId: "inc-1" }))).status).toBe(403);
    mocks.getSession.mockResolvedValue(admin);
    expect((await startHuse(request({ incidentId: "inc-1" }, "https://evil.example"))).status).toBe(403);
    expect((await startHuse(request({ incidentId: "inc-1", tenant: "beta" }))).status).toBe(403);
    expect((await startHuse(request({}))).status).toBe(400);
    const malformed = await startHuse(new Request("http://localhost/api/admin/huse/start", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost", host: "localhost" },
      body: "{"
    }));
    expect(malformed.status).toBe(400);
  });

  it("queues a tenant job and authorizes optional analysis paths under CAUSEHOUND_ROOT", async () => {
    mocks.getSession.mockResolvedValue(admin);
    const outside = await startHuse(request({ incidentId: "inc-outside", analysisPath: "../outside.json" }));
    expect(outside.status).toBe(400);
    expect(await outside.json()).toMatchObject({ code: "ANALYSIS_PATH_INVALID" });

    const response = await startHuse(request({ incidentId: "inc-1", analysisPath: "incident.json" }));
    expect(response.status).toBe(200);
    const body = await response.json() as { job: { id: string; tenant: string; payload: { tenant: string; incidentId: string; stage: string; data: { analysisPath?: string } } } };
    expect(body.job).toMatchObject({
      tenant: "acme",
      payload: {
        tenant: "acme",
        incidentId: "inc-1",
        stage: "received",
        data: { analysisPath: await fs.realpath(path.join(root, "authorized", "incident.json")) }
      }
    });
    const second = await startHuse(request({ incidentId: "inc-2" }));
    expect(second.status).toBe(200);
    const summary = await new FileJobQueue(process.env.CAUSEHOUND_JOB_DIR).summary();
    expect(summary.countsByTenant.acme).toMatchObject({ queued: 2 });
  });
});
