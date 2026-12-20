import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { GET } from "@/app/api/health/route";
import { GET as READY } from "@/app/api/health/ready/route";
import { closeAllPostgresPools } from "@/lib/db/postgres";

const previous = { ...process.env };
const tempDirs: string[] = [];
afterEach(async () => {
  process.env = { ...previous };
  await closeAllPostgresPools();
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe("health routes", () => {
  it("reports deployment posture without returning secrets", async () => {
    process.env.REPOCAUSAL_POSTGRES_URL = "postgres://user:super-secret@db/app";
    process.env.REPOCAUSAL_CMK = Buffer.alloc(32, 7).toString("base64");
    process.env.REPOCAUSAL_OIDC_ISSUER = "https://id.example";
    process.env.REPOCAUSAL_OIDC_CLIENT_ID = "client";
    process.env.REPOCAUSAL_OIDC_CLIENT_SECRET = "oidc-super-secret";
    process.env.REPOCAUSAL_OIDC_REDIRECT_URI = "https://app.example/callback";
    process.env.REPOCAUSAL_AIR_GAPPED = "1";
    process.env.REPOCAUSAL_REGIONS = JSON.stringify({ defaultRegion: "eu", regions: { eu: { label: "EU" } } });
    const response = await GET();
    const body = await response.json();
    expect(body).toMatchObject({ status: "ok", metadataStore: "postgres", region: "eu", regionLabel: "EU", airGapped: true, customerKeyConfigured: true, sso: { oidc: true } });
    expect(JSON.stringify(body)).not.toContain("super-secret");
  });

  it("reports ready when filesystem dependencies are writable", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "repocausal-ready-"));
    tempDirs.push(root);
    delete process.env.REPOCAUSAL_POSTGRES_URL;
    process.env.REPOCAUSAL_INBOX_DIR = path.join(root, "inbox");
    process.env.REPOCAUSAL_JOB_DIR = path.join(root, "jobs");
    process.env.REPOCAUSAL_QUARANTINE_DIR = path.join(root, "quarantine");
    const response = await READY();
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body).toMatchObject({ status: "ready" });
    expect(body.checks.every((check: { status: string }) => check.status === "ok")).toBe(true);
  });

  it("reports not ready when PostgreSQL cannot be reached", async () => {
    process.env.REPOCAUSAL_POSTGRES_URL = "postgres://user:pass@127.0.0.1:1/db";
    process.env.REPOCAUSAL_POSTGRES_CONNECT_TIMEOUT_MS = "100";
    const response = await READY();
    const body = await response.json();
    expect(response.status).toBe(503);
    expect(body).toMatchObject({ status: "not-ready" });
    expect(body.checks.find((check: { name: string }) => check.name === "incident-store").status).toBe("error");
    expect(JSON.stringify(body)).not.toContain("postgres://");
  });

  it("reports invalid runtime configuration as not ready", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "repocausal-ready-"));
    tempDirs.push(root);
    delete process.env.REPOCAUSAL_POSTGRES_URL;
    process.env.REPOCAUSAL_INBOX_DIR = path.join(root, "inbox");
    process.env.REPOCAUSAL_JOB_DIR = path.join(root, "jobs");
    process.env.REPOCAUSAL_QUARANTINE_DIR = path.join(root, "quarantine");
    process.env.REPOCAUSAL_REGIONS = "{";
    const response = await READY();
    const body = await response.json();
    expect(response.status).toBe(503);
    expect(body.checks.find((check: { name: string }) => check.name === "configuration").status).toBe("error");
  });
});
