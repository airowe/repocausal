import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { GET, POST } from "@/app/api/mobile/debug-artifacts/route";

let root = "";
const previous = { secret: process.env.REPOCAUSAL_WEBHOOK_SECRET, tenantSecrets: process.env.REPOCAUSAL_TENANT_WEBHOOK_SECRETS, quarantine: process.env.REPOCAUSAL_QUARANTINE_DIR };
beforeEach(async () => { root = await fs.mkdtemp(path.join(os.tmpdir(), "repocausal-debug-artifacts-")); process.env.REPOCAUSAL_WEBHOOK_SECRET = "test-secret"; process.env.REPOCAUSAL_TENANT_WEBHOOK_SECRETS = JSON.stringify({ acme: "acme-secret" }); process.env.REPOCAUSAL_QUARANTINE_DIR = root; });
afterEach(async () => {
  for (const [key, value] of Object.entries({ REPOCAUSAL_WEBHOOK_SECRET: previous.secret, REPOCAUSAL_TENANT_WEBHOOK_SECRETS: previous.tenantSecrets, REPOCAUSAL_QUARANTINE_DIR: previous.quarantine })) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  await fs.rm(root, { recursive: true, force: true });
});

describe("mobile debug-artifact route", () => {
  it("uploads and queries a labeled source map without returning its content", async () => {
    const content = JSON.stringify({ version: 3, sources: ["src/app.ts"], names: [], mappings: "" });
    const uploaded = await POST(new Request("http://localhost/api/mobile/debug-artifacts", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer acme-secret", "x-repocausal-tenant": "acme" },
      body: JSON.stringify({ platform: "react-native", kind: "hermes-map", release: "1.2.0", build: "42", filename: "index.map", contentBase64: Buffer.from(content).toString("base64") })
    }));
    expect(uploaded.status).toBe(202);
    const body = await uploaded.json() as { artifact: { id: string; labels: Record<string, string> } };
    expect(body.artifact.labels).toMatchObject({ tenant: "acme", platform: "react-native", release: "1.2.0", kind: "hermes-map" });
    const listed = await GET(new Request("http://localhost/api/mobile/debug-artifacts?platform=react-native&release=1.2.0", { headers: { authorization: "Bearer acme-secret", "x-repocausal-tenant": "acme" } }));
    const list = await listed.json() as { artifacts: Array<{ id: string; labels: Record<string, string> }> };
    expect(list.artifacts).toHaveLength(1);
    expect(list.artifacts[0].id).toBe(body.artifact.id);
    expect(JSON.stringify(list)).not.toContain("src/app.ts");
  });

  it("rejects an unauthenticated upload", async () => {
    const response = await POST(new Request("http://localhost/api/mobile/debug-artifacts", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }));
    expect(response.status).toBe(401);
  });

  it("rejects a valid credential used for another tenant", async () => {
    const response = await GET(new Request("http://localhost/api/mobile/debug-artifacts", { headers: { authorization: "Bearer acme-secret", "x-repocausal-tenant": "beta" } }));
    expect(response.status).toBe(403);
  });
});
