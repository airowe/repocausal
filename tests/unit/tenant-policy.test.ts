import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { getTenantPolicy, loadTenantPolicies, saveTenantPolicy } from "@/lib/tenants/policy";
import { regionSettings } from "@/lib/runtime/regions";
import { effectiveConcurrency } from "@/lib/tenants/limits";

const tempDirs: string[] = [];
afterEach(async () => { await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))); });

describe("tenant policy", () => {
  it("persists region and retention overrides with actor metadata", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "repocausal-policy-"));
    tempDirs.push(root);
    const saved = await saveTenantPolicy("acme", { region: "eu", retentionDays: 45, notificationPolicy: { defaultAction: "suppress", rules: [] }, allowedProviders: ["local", "oci"], maxConcurrentJobs: 4, webhookRateLimitPerMinute: 90 }, "admin@example.com", root);
    expect(saved).toMatchObject({ region: "eu", retentionDays: 45, updatedBy: "admin@example.com", notificationPolicy: { defaultAction: "suppress" }, allowedProviders: ["local", "oci"], maxConcurrentJobs: 4, webhookRateLimitPerMinute: 90 });
    expect(effectiveConcurrency(16, saved)).toBe(4);
    expect(effectiveConcurrency(2, saved)).toBe(2);
    expect(await getTenantPolicy("acme", root)).toMatchObject({ region: "eu", retentionDays: 45, notificationPolicy: { defaultAction: "suppress" } });
    expect(await getTenantPolicy("other", root)).toEqual({});
    expect(Object.keys(await loadTenantPolicies(root))).toEqual(["acme"]);
    expect((await fs.stat(path.join(root, "data", "tenant-policies.json"))).mode & 0o777).toBe(0o600);
  });

  it("applies a tenant region override ahead of the environment mapping", () => {
    process.env.REPOCAUSAL_REGIONS = JSON.stringify({ defaultRegion: "us", regions: { us: { inboxDir: "/us" }, eu: { inboxDir: "/eu" } } });
    process.env.REPOCAUSAL_TENANT_REGIONS = JSON.stringify({ acme: "us" });
    expect(regionSettings("acme").region).toBe("us");
    expect(regionSettings("acme", "eu").region).toBe("eu");
    expect(regionSettings("acme", "eu").inboxDir).toBe("/eu");
  });
});
