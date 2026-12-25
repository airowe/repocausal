import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  getSessionToken: vi.fn(),
  samlClient: vi.fn(),
  discoverOidc: vi.fn(),
  githubFromEnvironment: vi.fn()
}));

vi.mock("@/lib/auth/server", () => ({
  getSession: mocks.getSession,
  getSessionToken: mocks.getSessionToken
}));
vi.mock("@/lib/auth/saml-session", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/saml-session")>();
  return { ...actual, samlClientFromEnv: mocks.samlClient };
});
vi.mock("@/lib/auth/oidc", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/oidc")>();
  return { ...actual, discoverOidc: mocks.discoverOidc };
});
vi.mock("@/lib/codehost/github-app", () => ({
  GitHubAppClient: { fromEnvironment: mocks.githubFromEnvironment }
}));

import { POST as logout } from "@/app/api/auth/logout/route";
import { POST as login } from "@/app/api/auth/login/route";
import { GET as oidcStart } from "@/app/api/auth/oidc/start/route";
import { GET as samlMetadata } from "@/app/api/auth/saml/metadata/route";
import { GET as samlLogin } from "@/app/api/auth/saml/login/route";
import { POST as samlAcs } from "@/app/api/auth/saml/acs/route";
import { GET as samlLogout } from "@/app/api/auth/saml/logout/route";
import { GET as githubRepos } from "@/app/api/codehost/github/repositories/route";
import { GET as githubSetup } from "@/app/api/codehost/github/setup/route";
import { isSessionRevoked } from "@/lib/auth/revocation";

const originalEnv = { ...process.env };
const originalCwd = process.cwd();
let root = "";
const admin = { sub: "acme-admin", role: "admin" as const, tenant: "acme", exp: Math.floor(Date.now() / 1000) + 3600 };
const viewer = { sub: "acme-viewer", role: "viewer" as const, tenant: "acme", exp: Math.floor(Date.now() / 1000) + 3600 };

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-auth-routes-"));
  process.chdir(root);
  process.env = {
    ...originalEnv,
    CAUSEHOUND_INBOX_DIR: path.join(root, "inbox"),
    CAUSEHOUND_SESSION_REVOCATION_FILE: path.join(root, "revoked.json"),
    CAUSEHOUND_SAML_CACHE_DIR: path.join(root, "saml"),
    CAUSEHOUND_SESSION_SECRET: "test-session-secret-at-least-24-chars",
    CAUSEHOUND_INBOX_TOKEN: "admin-token"
  };
  for (const name of [
    "CAUSEHOUND_OIDC_ISSUER", "CAUSEHOUND_OIDC_CLIENT_ID", "CAUSEHOUND_OIDC_CLIENT_SECRET", "CAUSEHOUND_OIDC_REDIRECT_URI",
    "CAUSEHOUND_SAML_ENTITY_ID", "CAUSEHOUND_SAML_ACS_URL", "CAUSEHOUND_SAML_IDP_SSO_URL", "CAUSEHOUND_SAML_IDP_ENTITY_ID", "CAUSEHOUND_SAML_IDP_CERTIFICATE"
  ]) delete process.env[name];
  for (const mock of Object.values(mocks)) mock.mockReset();
});

afterEach(async () => {
  process.chdir(originalCwd);
  process.env = { ...originalEnv };
  await fs.rm(root, { recursive: true, force: true });
});

describe("auth route behavior matrix", () => {

  it("logs in with a configured token and rejects invalid or missing tokens", async () => {
    const invalid = await login(new Request("http://localhost/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost", host: "localhost" },
      body: JSON.stringify({ token: "wrong" })
    }));
    expect(invalid.status).toBe(401);
    const missing = await login(new Request("http://localhost/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost", host: "localhost" },
      body: JSON.stringify({})
    }));
    expect(missing.status).toBe(400);
    const malformed = await login(new Request("http://localhost/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost", host: "localhost" },
      body: "{"
    }));
    expect(malformed.status).toBe(400);
    const ok = await login(new Request("http://localhost/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost", host: "localhost" },
      body: JSON.stringify({ token: "admin-token" })
    }));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ role: "admin" });
    expect(ok.headers.get("set-cookie")).toContain("causehound_session=");
  });

  it("logs out and revokes the copied session token", async () => {
    mocks.getSession.mockResolvedValueOnce(null);
    expect((await logout(new Request("http://localhost/api/auth/logout", { method: "POST", body: "{" }))).status).toBe(200);
    mocks.getSession.mockResolvedValue(admin);
    mocks.getSessionToken.mockResolvedValue("session-token-to-revoke");
    const response = await logout(new Request("http://localhost/api/auth/logout", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ federated: true })
    }));
    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toContain("causehound_session=");
    expect(await isSessionRevoked("session-token-to-revoke")).toBe(true);
  });

  it("starts OIDC only when configured and sets state, verifier and nonce cookies", async () => {
    expect((await oidcStart(new Request("http://localhost/api/auth/oidc/start"))).status).toBe(503);
    process.env.CAUSEHOUND_OIDC_ISSUER = "https://idp.example";
    process.env.CAUSEHOUND_OIDC_CLIENT_ID = "client";
    process.env.CAUSEHOUND_OIDC_CLIENT_SECRET = "secret";
    process.env.CAUSEHOUND_OIDC_REDIRECT_URI = "https://app.example/api/auth/oidc/callback";
    mocks.discoverOidc.mockResolvedValue({
      authorization_endpoint: "https://idp.example/authorize",
      token_endpoint: "https://idp.example/token",
      userinfo_endpoint: "https://idp.example/userinfo",
      jwks_uri: null,
      end_session_endpoint: null,
      issuer: "https://idp.example"
    });
    const response = await oidcStart(new Request("http://localhost/api/auth/oidc/start?next=%2Finbox"));
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toContain("https://idp.example/authorize?");
    expect(response.headers.get("location")).toContain("code_challenge_method=S256");
    const cookies = response.headers.get("set-cookie") ?? "";
    expect(cookies).toContain("causehound_oidc_state=");
    expect(cookies).toContain("causehound_oidc_verifier=");
    expect(cookies).toContain("causehound_oidc_nonce=");
  });

  it("serves SAML metadata, starts SAML login and validates ACS responses", async () => {
    expect((await samlMetadata()).status).toBe(503);
    process.env.CAUSEHOUND_SAML_ENTITY_ID = "https://app.example/saml";
    process.env.CAUSEHOUND_SAML_ACS_URL = "https://app.example/acs";
    process.env.CAUSEHOUND_SAML_IDP_SSO_URL = "https://idp.example/sso";
    const metadata = await samlMetadata();
    expect(metadata.status).toBe(200);
    expect(metadata.headers.get("content-type")).toContain("application/samlmetadata+xml");
    expect(await metadata.text()).toContain("https://app.example/saml");

    mocks.samlClient.mockReturnValue({
      getAuthorizeUrlAsync: async () => "https://idp.example/sso"
    });
    const login = await samlLogin(new Request("http://localhost/api/auth/saml/login?next=%2Finbox"));
    expect(login.status).toBe(307);
    expect(login.headers.get("location")).toBe("https://idp.example/sso");
    expect(login.headers.get("set-cookie")).toContain("causehound_saml_next=");

    mocks.samlClient.mockReturnValue({
      validatePostResponseAsync: async () => ({ profile: { nameID: "alice@example.com", email: "alice@example.com", displayName: "Alice" } })
    });
    const missing = new Request("http://localhost/api/auth/saml/acs", { method: "POST", body: new URLSearchParams() });
    Object.defineProperty(missing, "cookies", { value: { get: () => undefined } });
    expect((await samlAcs(missing as never)).status).toBe(400);

    const missingStart = new Request("http://localhost/api/auth/saml/acs", { method: "POST", body: new URLSearchParams({ SAMLResponse: "assertion" }) });
    Object.defineProperty(missingStart, "cookies", { value: { get: () => undefined } });
    expect((await samlAcs(missingStart as never)).status).toBe(400);

    const form = new Request("http://localhost/api/auth/saml/acs", { method: "POST", body: new URLSearchParams({ SAMLResponse: "assertion" }) });
    Object.defineProperty(form, "cookies", { value: { get: (name: string) => name === "causehound_saml_next" ? { value: "/inbox" } : undefined } });
    const acs = await samlAcs(form as never);
    expect(acs.status).toBe(307);
    expect(acs.headers.get("set-cookie")).toContain("causehound_session=");
  });

  it("handles SAML logout with and without a session", async () => {
    mocks.getSession.mockResolvedValueOnce(null);
    const anonymous = await samlLogout(new Request("http://localhost/api/auth/saml/logout"));
    expect(anonymous.status).toBe(307);
    expect(anonymous.headers.get("location")).toBe("http://localhost/login");

    mocks.getSession.mockResolvedValueOnce({ ...admin, samlNameId: "alice@example.com", samlSessionIndex: "index-1" });
    mocks.getSessionToken.mockResolvedValueOnce("saml-session-token");
    mocks.samlClient.mockReturnValueOnce({ getLogoutUrlAsync: async () => "https://idp.example/logout" });
    const federated = await samlLogout(new Request("http://localhost/api/auth/saml/logout"));
    expect(federated.status).toBe(307);
    expect(federated.headers.get("location")).toBe("https://idp.example/logout");
    expect(await isSessionRevoked("saml-session-token")).toBe(true);
  });
});

describe("code-host route behavior matrix", () => {
  it("redirects GitHub setup by session and role", async () => {
    mocks.getSession.mockResolvedValueOnce(null);
    const anonymous = await githubSetup(new Request("http://localhost/api/codehost/github/setup?installation_id=123"));
    expect(anonymous.status).toBe(307);
    expect(anonymous.headers.get("location")).toContain("/login?next=");

    mocks.getSession.mockResolvedValueOnce(viewer);
    expect((await githubSetup(new Request("http://localhost/api/codehost/github/setup"))).headers.get("location")).toContain("/inbox?error=forbidden");

    mocks.getSession.mockResolvedValueOnce(admin);
    const adminRedirect = await githubSetup(new Request("http://localhost/api/codehost/github/setup?installation_id=123"));
    expect(adminRedirect.headers.get("location")).toBe("http://localhost/connect?installation=123");
  });

  it("lists GitHub App repositories only for an authenticated admin when configured", async () => {
    expect((await githubRepos()).status).toBe(401);
    mocks.getSession.mockResolvedValueOnce(viewer);
    expect((await githubRepos()).status).toBe(403);

    mocks.getSession.mockResolvedValue(admin);
    mocks.githubFromEnvironment.mockReturnValueOnce(null);
    expect((await githubRepos()).status).toBe(503);
    process.env.CAUSEHOUND_GITHUB_INSTALLATION_TENANTS = JSON.stringify({ "11": "acme", "12": "beta" });
    const listed: number[] = [];
    mocks.githubFromEnvironment.mockReturnValueOnce({
      listInstallations: async () => [
        { id: 11, account: { login: "acme", type: "Organization" }, repository_selection: "selected" },
        { id: 12, account: { login: "beta", type: "Organization" }, repository_selection: "selected" }
      ],
      listRepositories: async (installationId: number) => {
        listed.push(installationId);
        return [{ id: 22, full_name: "acme/repo", private: true, html_url: "https://github.com/acme/repo", default_branch: "main" }];
      }
    });
    const response = await githubRepos();
    expect(response.status).toBe(200);
    expect(listed).toEqual([11]);
    expect(await response.json()).toMatchObject({
      configured: true,
      installations: [{ installationId: 11, repositories: [{ id: 22, fullName: "acme/repo", defaultBranch: "main" }] }]
    });
    delete process.env.CAUSEHOUND_GITHUB_INSTALLATION_TENANTS;
  });
});
