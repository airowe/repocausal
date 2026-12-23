import { afterEach, describe, expect, it, vi } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";

vi.mock("@/lib/execution/adapters", () => ({
  createDefaultGateway: () => ({
    providers: async () => [
      { id: "local", label: "Local isolated checkout", kind: "local", capabilities: ["run-command"], isolation: "process", available: true, unavailableReason: null }
    ]
  })
}));

import { GET } from "@/app/api/metrics/route";
import { IncidentInbox } from "@/lib/intake/store";
import { normalizeIncident } from "@/lib/intake/normalize";
import { FileJobQueue } from "@/lib/jobs/durable-queue";

const tempDirs: string[] = [];
const previous: Record<string, string | undefined> = {};
const names = ["CAUSEHOUND_METRICS_TOKEN", "CAUSEHOUND_INBOX_DIR", "CAUSEHOUND_JOB_DIR", "CAUSEHOUND_JOB_CONTROL_FILE", "CAUSEHOUND_QUARANTINE_DIR", "CAUSEHOUND_POSTGRES_URL"] as const;
for (const name of names) previous[name] = process.env[name];
afterEach(async () => {
  for (const name of names) {
    if (previous[name] === undefined) delete process.env[name];
    else process.env[name] = previous[name];
  }
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe("metrics route", () => {
  it("requires the configured bearer token and reports incident counts by tenant, status and source", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-metrics-route-"));
    tempDirs.push(root);
    delete process.env.CAUSEHOUND_POSTGRES_URL;
    process.env.CAUSEHOUND_METRICS_TOKEN = "metrics-token";
    process.env.CAUSEHOUND_INBOX_DIR = path.join(root, "inbox");
    process.env.CAUSEHOUND_JOB_DIR = path.join(root, "jobs");
    process.env.CAUSEHOUND_JOB_CONTROL_FILE = path.join(root, "jobs", "control.json");
    process.env.CAUSEHOUND_QUARANTINE_DIR = path.join(root, "quarantine");
    const inbox = new IncidentInbox(process.env.CAUSEHOUND_INBOX_DIR);
    await inbox.ingest(normalizeIncident("generic", { id: "m-1", title: "First metric incident" }), { id: "m-1" }, "acme");
    await inbox.ingest(normalizeIncident("sentry", { id: "m-2", title: "Second metric incident" }), { id: "m-2" }, "beta");
    await new FileJobQueue(process.env.CAUSEHOUND_JOB_DIR).enqueue({ type: "inspect", tenant: "acme", payload: { stage: "received" } });

    expect((await GET(new Request("http://localhost/api/metrics"))).status).toBe(401);
    const response = await GET(new Request("http://localhost/api/metrics", { headers: { authorization: "Bearer metrics-token" } }));
    expect(response.status).toBe(200);
    const text = await response.text();
    expect(text).toContain('causehound_build_info{version="0.1.0"} 1');
    expect(text).toContain('causehound_incidents{status="new",tenant="acme"} 1');
    expect(text).toContain('causehound_incidents{status="new",tenant="beta"} 1');
    expect(text).toContain('causehound_incidents_by_source{source="generic",tenant="acme"} 1');
    expect(text).toContain('causehound_incidents_by_source{source="sentry",tenant="beta"} 1');
    expect(text).toContain('causehound_provider_available{isolation="process",provider="local"} 1');
    expect(text).toContain('causehound_huse_jobs{status="queued",tenant="acme"} 1');
  });
});
