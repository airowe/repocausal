import { describe, expect, it } from "vitest";
import { applyTeamMap, TeamMapSchema } from "@/lib/auth/team-map";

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
});
