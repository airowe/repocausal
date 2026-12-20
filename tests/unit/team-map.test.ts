import { describe, expect, it } from "vitest";
import { applyTeamMap, replaceTenantTeamMap, TeamMapSchema, teamMapForTenant } from "@/lib/auth/team-map";

const map = TeamMapSchema.parse({ "repocausal-viewers": { role: "viewer" }, "repocausal-responders": { role: "responder", tenant: "acme" }, "repocausal-admins": { role: "admin", tenant: "admin-tenant" } });

describe("team map", () => {
  it("uses the highest matching role and its tenant", () => {
    expect(applyTeamMap({ role: "viewer", tenant: "default", groups: ["repocausal-responders", "repocausal-admins"] }, map)).toMatchObject({ role: "admin", tenant: "admin-tenant" });
    expect(applyTeamMap({ role: "viewer", tenant: "default", groups: ["repocausal-responders"] }, map)).toMatchObject({ role: "responder", tenant: "acme" });
  });
  it("leaves unmapped identities unchanged and rejects invalid roles", () => {
    expect(applyTeamMap({ role: "viewer", tenant: "default", groups: ["unknown"] }, map)).toMatchObject({ role: "viewer", tenant: "default" });
    expect(() => TeamMapSchema.parse({ group: { role: "owner" } })).toThrow();
  });
  it("shows and replaces only the current tenant's mappings", () => {
    expect(teamMapForTenant(map, "acme")).toEqual({ "repocausal-responders": { role: "responder", tenant: "acme" } });
    const updated = replaceTenantTeamMap(map, "acme", { "acme-owners": { role: "admin", tenant: "acme" } });
    expect(teamMapForTenant(updated, "acme")).toEqual({ "acme-owners": { role: "admin", tenant: "acme" } });
    expect(updated["repocausal-admins"]).toEqual({ role: "admin", tenant: "admin-tenant" });
    expect(() => replaceTenantTeamMap(map, "acme", { "repocausal-admins": { role: "viewer", tenant: "acme" } })).toThrow("another tenant");
    expect(() => replaceTenantTeamMap(map, "acme", { global: { role: "admin" } })).toThrow("current tenant");
  });
});
