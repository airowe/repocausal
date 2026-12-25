import { createHash, createPublicKey, createVerify, randomBytes, type JsonWebKey } from "node:crypto";
import type { Role } from "./session";
import { runtimeEnvironment } from "@/lib/runtime/config";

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
  jwks_uri: string | null;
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

export function oidcConfigFromEnv(env: Record<string, string | undefined> = runtimeEnvironment()): OidcConfig | null {
  const issuer = env.CAUSEHOUND_OIDC_ISSUER;
  const clientId = env.CAUSEHOUND_OIDC_CLIENT_ID;
  const clientSecret = env.CAUSEHOUND_OIDC_CLIENT_SECRET;
  const redirectUri = env.CAUSEHOUND_OIDC_REDIRECT_URI;
  if (!issuer || !clientId || !clientSecret || !redirectUri) return null;
  return {
    issuer: issuer.replace(/\/$/, ""),
    clientId,
    clientSecret,
    redirectUri,
    scopes: env.CAUSEHOUND_OIDC_SCOPES ?? "openid email profile",
    groupClaim: env.CAUSEHOUND_OIDC_GROUP_CLAIM ?? "groups",
    adminGroup: env.CAUSEHOUND_OIDC_ADMIN_GROUP ?? null,
    responderGroup: env.CAUSEHOUND_OIDC_RESPONDER_GROUP ?? null,
    tenantClaim: env.CAUSEHOUND_OIDC_TENANT_CLAIM ?? "tenant",
    defaultTenant: env.CAUSEHOUND_TENANT_ID ?? "default"
  };
}

export async function discoverOidc(config: OidcConfig, fetchImpl: typeof fetch = fetch): Promise<OidcDiscovery> {
  const response = await fetchImpl(`${config.issuer}/.well-known/openid-configuration`, { signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error(`OIDC discovery returned ${response.status}`);
  const value = await response.json() as Partial<OidcDiscovery>;
  if (!value.authorization_endpoint || !value.token_endpoint || !value.userinfo_endpoint) throw new Error("OIDC discovery is missing required endpoints");
  const issuer = (value.issuer ?? config.issuer).replace(/\/$/, "");
  if (issuer !== config.issuer) throw new Error("OIDC discovery issuer does not match configuration");
  return { issuer, authorization_endpoint: value.authorization_endpoint, token_endpoint: value.token_endpoint, userinfo_endpoint: value.userinfo_endpoint, jwks_uri: typeof (value as Record<string, unknown>).jwks_uri === "string" ? String((value as Record<string, unknown>).jwks_uri) : null, end_session_endpoint: typeof (value as Record<string, unknown>).end_session_endpoint === "string" ? String((value as Record<string, unknown>).end_session_endpoint) : null };
}

export function buildOidcLogoutUrl(config: OidcConfig, discovery: OidcDiscovery, postLogoutRedirectUri: string): string | null {
  if (!discovery.end_session_endpoint) return null;
  const url = new URL(discovery.end_session_endpoint);
  url.searchParams.set("client_id", config.clientId);
  url.searchParams.set("post_logout_redirect_uri", postLogoutRedirectUri);
  return url.toString();
}

export function createOidcAuthorization(input: { discovery: OidcDiscovery; config: OidcConfig }): { url: string; state: string; verifier: string; nonce: string } {
  const state = randomBytes(24).toString("base64url");
  const verifier = randomBytes(48).toString("base64url");
  const nonce = randomBytes(24).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const url = new URL(input.discovery.authorization_endpoint);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", input.config.clientId);
  url.searchParams.set("redirect_uri", input.config.redirectUri);
  url.searchParams.set("scope", input.config.scopes);
  url.searchParams.set("state", state);
  url.searchParams.set("nonce", nonce);
  url.searchParams.set("code_challenge", challenge);
  url.searchParams.set("code_challenge_method", "S256");
  return { url: url.toString(), state, verifier, nonce };
}

export async function completeOidcLogin(input: { code: string; verifier: string; nonce: string; discovery: OidcDiscovery; config: OidcConfig; fetchImpl?: typeof fetch; now?: number }): Promise<OidcIdentity> {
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
  const token = await tokenResponse.json() as { access_token?: string; id_token?: string };
  if (!token.access_token) throw new Error("OIDC token response did not include an access token");
  if (!token.id_token) throw new Error("OIDC token response did not include an ID token");
  const claims = await validateOidcIdToken({ idToken: token.id_token, discovery: input.discovery, config: input.config, nonce: input.nonce, fetchImpl, now: input.now });
  const userResponse = await fetchImpl(input.discovery.userinfo_endpoint, { headers: { Authorization: `Bearer ${token.access_token}` }, signal: AbortSignal.timeout(10_000) });
  if (!userResponse.ok) throw new Error(`OIDC userinfo returned ${userResponse.status}`);
  const identity = mapOidcUser(await userResponse.json() as Record<string, unknown>, input.config);
  if (typeof claims.sub !== "string" || claims.sub !== identity.sub) throw new Error("OIDC userinfo subject does not match the ID token");
  return identity;
}

export async function validateOidcIdToken(input: { idToken: string; discovery: OidcDiscovery; config: OidcConfig; nonce: string; fetchImpl?: typeof fetch; now?: number }): Promise<Record<string, unknown>> {
  if (!input.discovery.jwks_uri) throw new Error("OIDC discovery does not provide a JWKS endpoint");
  const parts = input.idToken.split(".");
  if (parts.length !== 3) throw new Error("OIDC ID token is malformed");
  const [headerPart, payloadPart, signaturePart] = parts;
  if (!headerPart || !payloadPart || !signaturePart) throw new Error("OIDC ID token is malformed");
  const header = JSON.parse(Buffer.from(headerPart, "base64url").toString("utf8")) as { alg?: string; kid?: string };
  const claims = JSON.parse(Buffer.from(payloadPart, "base64url").toString("utf8")) as Record<string, unknown>;
  if (header.alg !== "RS256" && header.alg !== "ES256") throw new Error("OIDC ID token algorithm is not supported");
  const fetchImpl = input.fetchImpl ?? fetch;
  const jwks = await fetchImpl(input.discovery.jwks_uri, { signal: AbortSignal.timeout(10_000) });
  if (!jwks.ok) throw new Error(`OIDC JWKS returned ${jwks.status}`);
  const keys = ((await jwks.json()) as { keys?: JsonWebKey[] }).keys ?? [];
  const jwk = keys.find((key) => (key as JsonWebKey & { kid?: string }).kid === header.kid) ?? keys[0];
  if (!jwk) throw new Error("OIDC JWKS did not contain a signing key");
  const key = createPublicKey({ key: jwk, format: "jwk" });
  const verifier = createVerify("sha256");
  verifier.update(`${headerPart}.${payloadPart}`);
  verifier.end();
  const signature = Buffer.from(signaturePart, "base64url");
  const valid = header.alg === "ES256"
    ? verifier.verify({ key, dsaEncoding: "ieee-p1363" }, signature)
    : verifier.verify(key, signature);
  if (!valid) throw new Error("OIDC ID token signature is invalid");
  const now = Math.floor((input.now ?? Date.now()) / 1000);
  const audience = Array.isArray(claims.aud) ? claims.aud.map(String) : typeof claims.aud === "string" ? [claims.aud] : [];
  if (claims.iss !== input.config.issuer) throw new Error("OIDC ID token issuer is invalid");
  if (!audience.includes(input.config.clientId)) throw new Error("OIDC ID token audience is invalid");
  if (typeof claims.azp === "string" && claims.azp !== input.config.clientId) throw new Error("OIDC ID token authorized party is invalid");
  if (typeof claims.exp !== "number" || claims.exp <= now - 30) throw new Error("OIDC ID token is expired");
  if (typeof claims.iat !== "number" || claims.iat > now + 60) throw new Error("OIDC ID token issue time is invalid");
  if (claims.nonce !== input.nonce) throw new Error("OIDC ID token nonce is invalid");
  return claims;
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
