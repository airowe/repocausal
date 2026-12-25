import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { applyTeamMap, deleteTenantTeamMap, loadTeamMap, replaceTenantTeamMap, saveTeamMap, TeamMapSchema, teamMapForTenant, updateTenantTeamMap } from "@/lib/auth/team-map";

const map = TeamMapSchema.parse({ "causehound-viewers": { role: "viewer" }, "causehound-responders": { role: "responder", tenant: "acme" }, "causehound-admins": { role: "admin", tenant: "admin-tenant" } });
const tempDirs: string[] = [];
const previousTeamMap = process.env.CAUSEHOUND_TEAM_MAP;
afterEach(async () => {
  if (previousTeamMap === undefined) delete process.env.CAUSEHOUND_TEAM_MAP; else process.env.CAUSEHOUND_TEAM_MAP = previousTeamMap;
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe("team map", () => {
  it("uses the highest matching role and its tenant", () => {
    expect(applyTeamMap({ role: "viewer", tenant: "default", groups: ["causehound-responders", "causehound-admins"] }, map)).toMatchObject({ role: "admin", tenant: "admin-tenant" });
    expect(applyTeamMap({ role: "viewer", tenant: "default", groups: ["causehound-responders"] }, map)).toMatchObject({ role: "responder", tenant: "acme" });
  });
  it("leaves unmapped identities unchanged and rejects invalid roles", () => {
    expect(applyTeamMap({ role: "viewer", tenant: "default", groups: ["unknown"] }, map)).toMatchObject({ role: "viewer", tenant: "default" });
    expect(applyTeamMap({ role: "viewer", tenant: "beta", groups: ["causehound-admins"] }, map)).toMatchObject({ role: "viewer", tenant: "beta" });
    expect(applyTeamMap({ role: "viewer", tenant: "beta", groups: ["causehound-admins"] }, map, { allowCrossTenantAssignment: true })).toMatchObject({ role: "admin", tenant: "admin-tenant" });
    expect(() => TeamMapSchema.parse({ group: { role: "owner" } })).toThrow();
  });
  it("shows and replaces only the current tenant's mappings", () => {
    expect(teamMapForTenant(map, "acme")).toEqual({ "causehound-responders": { role: "responder", tenant: "acme" } });
    const updated = replaceTenantTeamMap(map, "acme", { "acme-owners": { role: "admin", tenant: "acme" } });
    expect(teamMapForTenant(updated, "acme")).toEqual({ "acme-owners": { role: "admin", tenant: "acme" } });
    expect(updated["causehound-admins"]).toEqual({ role: "admin", tenant: "admin-tenant" });
    expect(() => replaceTenantTeamMap(map, "acme", { "causehound-admins": { role: "viewer", tenant: "acme" } })).toThrow("another tenant");
    expect(() => replaceTenantTeamMap(map, "acme", { global: { role: "admin" } })).toThrow("current tenant");
  });
  it("persists scoped updates and deletion without touching another tenant", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-team-map-"));
    tempDirs.push(root);
    delete process.env.CAUSEHOUND_TEAM_MAP;
    await saveTeamMap({ "acme-viewers": { role: "viewer", tenant: "acme" }, "beta-admins": { role: "admin", tenant: "beta" } }, root);
    expect(await updateTenantTeamMap("acme", { "acme-admins": { role: "admin", tenant: "acme" } }, root)).toEqual({ teamMap: { "acme-admins": { role: "admin", tenant: "acme" } }, previousEntries: 1 });
    expect((await loadTeamMap(root))["beta-admins"]).toEqual({ role: "admin", tenant: "beta" });
    expect(await deleteTenantTeamMap("acme", root)).toBe(1);
    const remaining = await loadTeamMap(root);
    expect(remaining["acme-admins"]).toBeUndefined();
    expect(remaining["beta-admins"]).toBeDefined();
  });
  it("serializes concurrent updates for separate tenants", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-team-map-"));
    tempDirs.push(root);
    delete process.env.CAUSEHOUND_TEAM_MAP;
    await saveTeamMap({}, root);
    await Promise.all(Array.from({ length: 6 }, (_, index) => updateTenantTeamMap(`tenant-${index}`, { [`group-${index}`]: { role: "viewer", tenant: `tenant-${index}` } }, root)));
    expect(Object.keys(await loadTeamMap(root))).toHaveLength(6);
  });
  it("keeps environment-managed maps read-only and rejects malformed files", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-team-map-"));
    tempDirs.push(root);
    process.env.CAUSEHOUND_TEAM_MAP = JSON.stringify({ env: { role: "admin", tenant: "acme" } });
    expect(await loadTeamMap(root)).toEqual({ env: { role: "admin", tenant: "acme" } });
    await expect(saveTeamMap({}, root)).rejects.toThrow("CAUSEHOUND_TEAM_MAP");
    await expect(updateTenantTeamMap("acme", {}, root)).rejects.toThrow("CAUSEHOUND_TEAM_MAP");
    await expect(deleteTenantTeamMap("acme", root)).rejects.toThrow("CAUSEHOUND_TEAM_MAP");
    delete process.env.CAUSEHOUND_TEAM_MAP;
    await fs.mkdir(path.join(root, ".causehound"), { recursive: true });
    await fs.writeFile(path.join(root, ".causehound", "team-map.json"), "{");
    await expect(loadTeamMap(root)).rejects.toThrow();
  });
});
