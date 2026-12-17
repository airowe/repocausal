import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { getIncidentStore } from "@/lib/intake/store-factory";
import { normalizeIncident } from "@/lib/intake/normalize";

let root = "";
const previous = { regions: process.env.REPOCAUSAL_REGIONS, tenants: process.env.REPOCAUSAL_TENANT_REGIONS, pg: process.env.REPOCAUSAL_POSTGRES_URL };
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "repocausal-regions-"));
  delete process.env.REPOCAUSAL_POSTGRES_URL;
  process.env.REPOCAUSAL_REGIONS = JSON.stringify({ defaultRegion: "us", regions: { us: { inboxDir: path.join(root, "us") }, eu: { inboxDir: path.join(root, "eu") } } });
  process.env.REPOCAUSAL_TENANT_REGIONS = JSON.stringify({ acme: "eu" });
});
afterEach(async () => {
  for (const [key, value] of Object.entries({ REPOCAUSAL_REGIONS: previous.regions, REPOCAUSAL_TENANT_REGIONS: previous.tenants, REPOCAUSAL_POSTGRES_URL: previous.pg })) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  await fs.rm(root, { recursive: true, force: true });
});

describe("regional store selection", () => {
  it("writes a tenant to its regional inbox and another tenant to the default region", async () => {
    await (await getIncidentStore("acme")).ingest(normalizeIncident("generic", { id: "eu", title: "EU incident" }), {}, "acme");
    await (await getIncidentStore("other")).ingest(normalizeIncident("generic", { id: "us", title: "US incident" }), {}, "other");
    expect(await fs.readdir(path.join(root, "eu", "incidents"))).toHaveLength(1);
    expect(await fs.readdir(path.join(root, "us", "incidents"))).toHaveLength(1);
  });
});
