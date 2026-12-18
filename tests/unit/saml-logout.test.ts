import { describe, expect, it } from "vitest";
import { samlLogoutProfile } from "@/lib/auth/saml-logout";

describe("SAML logout profile", () => {
  it("uses the SAML NameID and SessionIndex when present", () => {
    expect(samlLogoutProfile({ sub: "user-1", samlNameId: "ada@example.com", samlSessionIndex: "idx-1" })).toEqual({ nameID: "ada@example.com", sessionIndex: "idx-1" });
  });
  it("falls back to the session subject", () => {
    expect(samlLogoutProfile({ sub: "user-1" })).toEqual({ nameID: "user-1" });
  });
});
