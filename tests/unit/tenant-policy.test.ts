import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { deleteTenantPolicy, getTenantPolicy, loadTenantPolicies, saveTenantPolicy } from "@/lib/tenants/policy";
import { regionSettings } from "@/lib/runtime/regions";
import { effectiveConcurrency } from "@/lib/tenants/limits";

const tempDirs: string[] = [];
afterEach(async () => { await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))); });

describe("tenant policy", () => {
  it("persists region and retention overrides with actor metadata", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-policy-"));
    tempDirs.push(root);
    const saved = await saveTenantPolicy("acme", { region: "eu", retentionDays: 45, notificationPolicy: { defaultAction: "suppress", rules: [] }, allowedProviders: ["local", "oci"], maxConcurrentJobs: 4, webhookRateLimitPerMinute: 90 }, "admin@example.com", root);
    expect(saved).toMatchObject({ region: "eu", retentionDays: 45, updatedBy: "admin@example.com", notificationPolicy: { defaultAction: "suppress" }, allowedProviders: ["local", "oci"], maxConcurrentJobs: 4, webhookRateLimitPerMinute: 90 });
    expect(effectiveConcurrency(16, saved)).toBe(4);
    expect(effectiveConcurrency(2, saved)).toBe(2);
    expect(await getTenantPolicy("acme", root)).toMatchObject({ region: "eu", retentionDays: 45, notificationPolicy: { defaultAction: "suppress" } });
    expect(await getTenantPolicy("other", root)).toEqual({});
    expect(Object.keys(await loadTenantPolicies(root))).toEqual(["acme"]);
    expect((await fs.stat(path.join(root, ".causehound", "tenant-policies.json"))).mode & 0o777).toBe(0o600);
  });

  it("applies a tenant region override ahead of the environment mapping", () => {
    const previous = { regions: process.env.CAUSEHOUND_REGIONS, tenants: process.env.CAUSEHOUND_TENANT_REGIONS };
    try {
      process.env.CAUSEHOUND_REGIONS = JSON.stringify({ defaultRegion: "us", regions: { us: { inboxDir: "/us" }, eu: { inboxDir: "/eu" } } });
      process.env.CAUSEHOUND_TENANT_REGIONS = JSON.stringify({ acme: "us" });
      expect(regionSettings("acme").region).toBe("us");
      expect(regionSettings("acme", "eu").region).toBe("eu");
      expect(regionSettings("acme", "eu").inboxDir).toBe("/eu");
    } finally {
      if (previous.regions === undefined) delete process.env.CAUSEHOUND_REGIONS; else process.env.CAUSEHOUND_REGIONS = previous.regions;
      if (previous.tenants === undefined) delete process.env.CAUSEHOUND_TENANT_REGIONS; else process.env.CAUSEHOUND_TENANT_REGIONS = previous.tenants;
    }
  });

  it("serializes concurrent tenant updates and deletes one tenant only", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-policy-"));
    tempDirs.push(root);
    await Promise.all(Array.from({ length: 6 }, (_, index) => saveTenantPolicy(`tenant-${index}`, { retentionDays: 30 + index }, "admin", root)));
    expect(Object.keys(await loadTenantPolicies(root))).toHaveLength(6);
    expect(await deleteTenantPolicy("tenant-0", root)).toBe(true);
    expect(await getTenantPolicy("tenant-0", root)).toEqual({});
    expect((await getTenantPolicy("tenant-1", root)).retentionDays).toBe(31);
    expect(await deleteTenantPolicy("tenant-0", root)).toBe(false);
  });
});
