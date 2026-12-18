import { createHash, randomBytes } from "node:crypto";
import type { Role } from "./session";

export interface OidcConfig {
  issuer: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  scopes: string;
  groupClaim: string;
  adminGroup: string | null;
  responderGroup: string | null;
  tenantClaim: string;
  defaultTenant: string;
}

export interface OidcDiscovery {
  authorization_endpoint: string;
  token_endpoint: string;
  userinfo_endpoint: string;
  end_session_endpoint: string | null;
  issuer: string;
}

export interface OidcIdentity {
  sub: string;
  email: string | null;
  name: string | null;
  role: Role;
  tenant: string;
  groups: string[];
}

export function oidcConfigFromEnv(): OidcConfig | null {
  const issuer = process.env.REPOCAUSAL_OIDC_ISSUER;
  const clientId = process.env.REPOCAUSAL_OIDC_CLIENT_ID;
  const clientSecret = process.env.REPOCAUSAL_OIDC_CLIENT_SECRET;
  const redirectUri = process.env.REPOCAUSAL_OIDC_REDIRECT_URI;
  if (!issuer || !clientId || !clientSecret || !redirectUri) return null;
  return {
    issuer: issuer.replace(/\/$/, ""),
    clientId,
    clientSecret,
    redirectUri,
    scopes: process.env.REPOCAUSAL_OIDC_SCOPES ?? "openid email profile",
    groupClaim: process.env.REPOCAUSAL_OIDC_GROUP_CLAIM ?? "groups",
    adminGroup: process.env.REPOCAUSAL_OIDC_ADMIN_GROUP ?? null,
    responderGroup: process.env.REPOCAUSAL_OIDC_RESPONDER_GROUP ?? null,
    tenantClaim: process.env.REPOCAUSAL_OIDC_TENANT_CLAIM ?? "tenant",
    defaultTenant: process.env.REPOCAUSAL_TENANT_ID ?? "default"
  };
}

export async function discoverOidc(config: OidcConfig, fetchImpl: typeof fetch = fetch): Promise<OidcDiscovery> {
  const response = await fetchImpl(`${config.issuer}/.well-known/openid-configuration`, { signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error(`OIDC discovery returned ${response.status}`);
  const value = await response.json() as Partial<OidcDiscovery>;
  if (!value.authorization_endpoint || !value.token_endpoint || !value.userinfo_endpoint) throw new Error("OIDC discovery is missing required endpoints");
  return { issuer: value.issuer ?? config.issuer, authorization_endpoint: value.authorization_endpoint, token_endpoint: value.token_endpoint, userinfo_endpoint: value.userinfo_endpoint, end_session_endpoint: typeof (value as Record<string, unknown>).end_session_endpoint === "string" ? String((value as Record<string, unknown>).end_session_endpoint) : null };
}

export function buildOidcLogoutUrl(config: OidcConfig, discovery: OidcDiscovery, postLogoutRedirectUri: string): string | null {
  if (!discovery.end_session_endpoint) return null;
  const url = new URL(discovery.end_session_endpoint);
  url.searchParams.set("client_id", config.clientId);
  url.searchParams.set("post_logout_redirect_uri", postLogoutRedirectUri);
  return url.toString();
}

export function createOidcAuthorization(input: { discovery: OidcDiscovery; config: OidcConfig }): { url: string; state: string; verifier: string } {
  const state = randomBytes(24).toString("base64url");
  const verifier = randomBytes(48).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const url = new URL(input.discovery.authorization_endpoint);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", input.config.clientId);
  url.searchParams.set("redirect_uri", input.config.redirectUri);
  url.searchParams.set("scope", input.config.scopes);
  url.searchParams.set("state", state);
  url.searchParams.set("code_challenge", challenge);
  url.searchParams.set("code_challenge_method", "S256");
  return { url: url.toString(), state, verifier };
}

export async function completeOidcLogin(input: { code: string; verifier: string; discovery: OidcDiscovery; config: OidcConfig; fetchImpl?: typeof fetch }): Promise<OidcIdentity> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const tokenResponse = await fetchImpl(input.discovery.token_endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: input.code,
      client_id: input.config.clientId,
      client_secret: input.config.clientSecret,
      redirect_uri: input.config.redirectUri,
      code_verifier: input.verifier
    }),
    signal: AbortSignal.timeout(10_000)
  });
  if (!tokenResponse.ok) throw new Error(`OIDC token exchange returned ${tokenResponse.status}`);
  const token = await tokenResponse.json() as { access_token?: string };
  if (!token.access_token) throw new Error("OIDC token response did not include an access token");
  const userResponse = await fetchImpl(input.discovery.userinfo_endpoint, { headers: { Authorization: `Bearer ${token.access_token}` }, signal: AbortSignal.timeout(10_000) });
  if (!userResponse.ok) throw new Error(`OIDC userinfo returned ${userResponse.status}`);
  return mapOidcUser(await userResponse.json() as Record<string, unknown>, input.config);
}

export function mapOidcUser(user: Record<string, unknown>, config: OidcConfig): OidcIdentity {
  const sub = typeof user.sub === "string" ? user.sub : "";
  if (!sub) throw new Error("OIDC userinfo is missing sub");
  const groupsValue = user[config.groupClaim];
  const groups = Array.isArray(groupsValue) ? groupsValue.filter((item): item is string => typeof item === "string") : typeof groupsValue === "string" ? groupsValue.split(/[ ,]+/).filter(Boolean) : [];
  const role: Role = config.adminGroup && groups.includes(config.adminGroup)
    ? "admin"
    : config.responderGroup && groups.includes(config.responderGroup)
      ? "responder"
      : "viewer";
  const tenantValue = user[config.tenantClaim];
  return {
    sub,
    email: typeof user.email === "string" ? user.email : null,
    name: typeof user.name === "string" ? user.name : typeof user.preferred_username === "string" ? user.preferred_username : null,
    role,
    tenant: typeof tenantValue === "string" && tenantValue ? tenantValue : config.defaultTenant,
    groups
  };
}
