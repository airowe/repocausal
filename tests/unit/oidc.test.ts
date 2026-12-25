import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPublicKey, createSign, generateKeyPairSync } from "node:crypto";
import { buildOidcLogoutUrl, completeOidcLogin, createOidcAuthorization, discoverOidc, mapOidcUser, oidcConfigFromEnv, validateOidcIdToken, type OidcConfig, type OidcDiscovery } from "@/lib/auth/oidc";

const previous = { ...process.env };
beforeEach(() => {
  process.env.CAUSEHOUND_OIDC_ISSUER = "https://id.example";
  process.env.CAUSEHOUND_OIDC_CLIENT_ID = "client";
  process.env.CAUSEHOUND_OIDC_CLIENT_SECRET = "client-secret";
  process.env.CAUSEHOUND_OIDC_REDIRECT_URI = "https://causehound.example/api/auth/oidc/callback";
  process.env.CAUSEHOUND_OIDC_ADMIN_GROUP = "causehound-admins";
  process.env.CAUSEHOUND_OIDC_RESPONDER_GROUP = "causehound-responders";
  process.env.CAUSEHOUND_OIDC_TENANT_CLAIM = "organization";
});
afterEach(() => { process.env = { ...previous }; });

const discovery: OidcDiscovery = { issuer: "https://id.example", authorization_endpoint: "https://id.example/auth", token_endpoint: "https://id.example/token", userinfo_endpoint: "https://id.example/userinfo", jwks_uri: "https://id.example/jwks", end_session_endpoint: "https://id.example/logout" };
const keys = generateKeyPairSync("rsa", { modulusLength: 2048, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
const publicJwk = { ...createPublicKey(keys.publicKey).export({ format: "jwk" }), kid: "test-key", alg: "RS256", use: "sig" };

function signedIdToken(nonce: string, claims: Record<string, unknown> = {}): string {
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: "RS256", kid: "test-key", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({ iss: "https://id.example", aud: "client", sub: "u1", exp: now + 300, iat: now, nonce, ...claims })).toString("base64url");
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${payload}`);
  signer.end();
  return `${header}.${payload}.${signer.sign(keys.privateKey).toString("base64url")}`;
}

describe("OIDC SSO", () => {
  it("builds a PKCE authorization URL and maps identity groups to roles and tenant", () => {
    const config = oidcConfigFromEnv()!;
    const flow = createOidcAuthorization({ discovery, config });
    const url = new URL(flow.url);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("state")).toBe(flow.state);
    expect(url.searchParams.get("redirect_uri")).toBe(config.redirectUri);
    expect(mapOidcUser({ sub: "u1", email: "a@example.com", groups: ["causehound-admins"], organization: "acme" }, config)).toMatchObject({ sub: "u1", role: "admin", tenant: "acme" });
    expect(mapOidcUser({ sub: "u2", groups: ["causehound-responders"] }, config)).toMatchObject({ role: "responder", tenant: "default" });
    expect(mapOidcUser({ sub: "u3" }, config)).toMatchObject({ role: "viewer" });
  });

  it("builds RP-initiated logout only when the provider advertises an end-session endpoint", () => {
    const config = oidcConfigFromEnv()!;
    expect(buildOidcLogoutUrl(config, discovery, "https://app.example/login")).toContain("post_logout_redirect_uri=https%3A%2F%2Fapp.example%2Flogin");
    expect(buildOidcLogoutUrl(config, { ...discovery, end_session_endpoint: null }, "https://app.example/login")).toBeNull();
  });

  it("discovers endpoints and exchanges the code without leaking the client secret into output", async () => {
    const config: OidcConfig = oidcConfigFromEnv()!;
    const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      if (String(url).includes("well-known")) return Response.json(discovery);
      if (String(url) === discovery.token_endpoint) {
        expect(String(init?.body)).toContain("code_verifier=verifier");
        expect(String(init?.body)).toContain("client_secret=client-secret");
        return Response.json({ access_token: "access", id_token: signedIdToken("nonce") });
      }
      if (String(url) === discovery.jwks_uri) return Response.json({ keys: [publicJwk] });
      if (String(url) === discovery.userinfo_endpoint) {
        expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer access");
        return Response.json({ sub: "u1", groups: ["causehound-admins"], organization: "acme" });
      }
      return Response.json({}, { status: 404 });
    }) as unknown as typeof fetch;
    expect((await discoverOidc(config, fetchImpl)).token_endpoint).toBe(discovery.token_endpoint);
    const identity = await completeOidcLogin({ code: "code", verifier: "verifier", nonce: "nonce", discovery, config, fetchImpl });
    expect(identity).toMatchObject({ sub: "u1", role: "admin", tenant: "acme" });
    const jwksFetch = fetchImpl;
    await expect(validateOidcIdToken({ idToken: signedIdToken("wrong"), discovery, config, nonce: "nonce", fetchImpl: jwksFetch })).rejects.toThrow("nonce");
    const mismatched = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      if (String(url) === discovery.userinfo_endpoint) return Response.json({ sub: "other", groups: ["causehound-admins"], organization: "acme" });
      return fetchImpl(url, init);
    }) as unknown as typeof fetch;
    await expect(completeOidcLogin({ code: "code", verifier: "verifier", nonce: "nonce", discovery, config, fetchImpl: mismatched })).rejects.toThrow("subject");
    await expect(validateOidcIdToken({ idToken: signedIdToken("nonce", { aud: "other" }), discovery, config, nonce: "nonce", fetchImpl: jwksFetch })).rejects.toThrow("audience");
  });
});
