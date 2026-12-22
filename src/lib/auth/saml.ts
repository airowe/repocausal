import { runtimeEnvironment } from "@/lib/runtime/config";

export interface SamlSpConfig {
  entityId: string;
  acsUrl: string;
  nameIdFormat: string;
  idpSsoUrl: string | null;
  idpEntityId: string | null;
  idpCertificate: string | null;
}

export function samlConfigFromEnv(env: Record<string, string | undefined> = runtimeEnvironment()): SamlSpConfig | null {
  const entityId = env.CAUSEHOUND_SAML_ENTITY_ID;
  const acsUrl = env.CAUSEHOUND_SAML_ACS_URL;
  if (!entityId || !acsUrl) return null;
  try { new URL(entityId); new URL(acsUrl); } catch { throw new Error("SAML entity ID and ACS URL must be absolute URLs"); }
  return {
    entityId,
    acsUrl,
    nameIdFormat: env.CAUSEHOUND_SAML_NAME_ID_FORMAT ?? "urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress",
    idpSsoUrl: env.CAUSEHOUND_SAML_IDP_SSO_URL ?? null,
    idpEntityId: env.CAUSEHOUND_SAML_IDP_ENTITY_ID ?? null,
    idpCertificate: env.CAUSEHOUND_SAML_IDP_CERTIFICATE ?? null
  };
}

export function samlSpMetadata(config: SamlSpConfig): string {
  const entity = escapeXml(config.entityId);
  const acs = escapeXml(config.acsUrl);
  const nameId = escapeXml(config.nameIdFormat);
  return `<?xml version="1.0" encoding="UTF-8"?>
<md:EntityDescriptor xmlns:md="urn:oasis:names:tc:SAML:2.0:metadata" entityID="${entity}">
  <md:SPSSODescriptor AuthnRequestsSigned="false" WantAssertionsSigned="true" protocolSupportEnumeration="urn:oasis:names:tc:SAML:2.0:protocol">
    <md:NameIDFormat>${nameId}</md:NameIDFormat>
    <md:AssertionConsumerService Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST" Location="${acs}" index="0" isDefault="true"/>
  </md:SPSSODescriptor>
</md:EntityDescriptor>
`;
}

export function samlAssertionReady(config: SamlSpConfig): boolean {
  return Boolean(config.idpSsoUrl && config.idpEntityId && config.idpCertificate);
}

function escapeXml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&apos;");
}
