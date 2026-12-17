import { afterEach, describe, expect, it } from "vitest";
import { samlAssertionReady, samlConfigFromEnv, samlSpMetadata } from "@/lib/auth/saml";

const previous = { entity: process.env.REPOCAUSAL_SAML_ENTITY_ID, acs: process.env.REPOCAUSAL_SAML_ACS_URL, idp: process.env.REPOCAUSAL_SAML_IDP_SSO_URL, cert: process.env.REPOCAUSAL_SAML_IDP_CERTIFICATE, idpEntity: process.env.REPOCAUSAL_SAML_IDP_ENTITY_ID };
afterEach(() => { for (const [key, value] of Object.entries({ REPOCAUSAL_SAML_ENTITY_ID: previous.entity, REPOCAUSAL_SAML_ACS_URL: previous.acs, REPOCAUSAL_SAML_IDP_SSO_URL: previous.idp, REPOCAUSAL_SAML_IDP_CERTIFICATE: previous.cert, REPOCAUSAL_SAML_IDP_ENTITY_ID: previous.idpEntity })) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } });

describe("SAML service provider metadata", () => {
  it("returns null until entity and ACS URLs are configured", () => {
    delete process.env.REPOCAUSAL_SAML_ENTITY_ID; delete process.env.REPOCAUSAL_SAML_ACS_URL;
    expect(samlConfigFromEnv()).toBeNull();
  });

  it("escapes configuration and requires IdP material before assertion handling", () => {
    process.env.REPOCAUSAL_SAML_ENTITY_ID = "https://sp.example/metadata?a=1&b=2";
    process.env.REPOCAUSAL_SAML_ACS_URL = "https://sp.example/acs";
    process.env.REPOCAUSAL_SAML_IDP_SSO_URL = "https://idp.example/sso";
    process.env.REPOCAUSAL_SAML_IDP_ENTITY_ID = "https://idp.example";
    delete process.env.REPOCAUSAL_SAML_IDP_CERTIFICATE;
    const config = samlConfigFromEnv()!;
    const xml = samlSpMetadata(config);
    expect(xml).toContain("entityID=\"https://sp.example/metadata?a=1&amp;b=2\"");
    expect(xml).toContain("Location=\"https://sp.example/acs\"");
    expect(xml).toContain("WantAssertionsSigned=\"true\"");
    expect(samlAssertionReady(config)).toBe(false);
    process.env.REPOCAUSAL_SAML_IDP_CERTIFICATE = "certificate";
    expect(samlAssertionReady(samlConfigFromEnv()!)).toBe(true);
  });
});
