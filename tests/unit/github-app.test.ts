import { describe, expect, it, vi } from "vitest";
import { createVerify, generateKeyPairSync } from "node:crypto";
import { createGitHubAppJwt, githubAppInstallUrl, GitHubAppClient } from "@/lib/codehost/github-app";
import { GitHubApiCodeHost } from "@/lib/codehost/github-api";

const keys = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" }
});

describe("GitHub App authentication", () => {
  it("builds an install URL only from a safe App slug", () => {
    expect(githubAppInstallUrl("repo-causal")).toBe("https://github.com/apps/repo-causal/installations/new");
    expect(githubAppInstallUrl("bad/slug")).toBeNull();
    expect(githubAppInstallUrl(undefined)).toBeNull();
  });

  it("creates a signed short-lived RS256 JWT", () => {
    const jwt = createGitHubAppJwt({ appId: "12345", privateKey: keys.privateKey, now: Date.parse("2026-12-15T12:00:00Z") });
    const [header, payload, signature] = jwt.split(".");
    expect(JSON.parse(Buffer.from(header, "base64url").toString())).toEqual({ alg: "RS256", typ: "JWT" });
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString());
    expect(claims.iss).toBe("12345");
    expect(claims.exp - claims.iat).toBe(600);
    const verifier = createVerify("RSA-SHA256");
    verifier.update(`${header}.${payload}`);
    verifier.end();
    expect(verifier.verify(keys.publicKey, signature, "base64url")).toBe(true);
  });

  it("exchanges and caches an installation token before listing repositories", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      if (String(url).endsWith("/app/installations/7/access_tokens")) return Response.json({ token: "installation-token", expires_at: "2026-12-15T14:00:00Z" });
      if (String(url).includes("/installation/repositories")) return Response.json({ total_count: 1, repositories: [{ id: 1, full_name: "acme/repo", private: true, html_url: "https://github.com/acme/repo", default_branch: "main" }] });
      return Response.json({}, { status: 404 });
    }) as unknown as typeof fetch;
    const client = new GitHubAppClient({ appId: "12345", privateKey: keys.privateKey, fetchImpl, now: () => Date.parse("2026-12-15T12:30:00Z") });
    const first = await client.listRepositories(7);
    const second = await client.listRepositories(7);
    expect(first[0].full_name).toBe("acme/repo");
    expect(second).toEqual(first);
    expect(calls.filter((call) => call.url.endsWith("/access_tokens"))).toHaveLength(1);
    expect(String(calls[1].init?.headers && (calls[1].init.headers as Record<string, string>).Authorization)).toBe("Bearer installation-token");
  });

  it("publishes a draft PR through the installation-scoped API host", async () => {
    const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      if (String(url).endsWith("/access_tokens")) return Response.json({ token: "installation-token", expires_at: "2026-12-15T14:00:00Z" });
      if (String(url).endsWith("/repos/acme/repo/pulls")) {
        expect(JSON.parse(String(init?.body))).toMatchObject({ title: "Verified repair", head: "repocausal/fix", base: "main", draft: true });
        return Response.json({ id: 9, html_url: "https://github.com/acme/repo/pull/9" });
      }
      return Response.json({}, { status: 404 });
    }) as unknown as typeof fetch;
    const client = new GitHubAppClient({ appId: "12345", privateKey: keys.privateKey, fetchImpl, now: () => Date.parse("2026-12-15T12:30:00Z") });
    const host = new GitHubApiCodeHost(client, 7, "acme/repo");
    const result = await host.publish({ kind: "pull-request", repository: "acme/repo", base: "main", head: "repocausal/fix", title: "Verified repair", body: "Evidence", draft: true });
    expect(result.ok).toBe(true);
    expect(result.url).toBe("https://github.com/acme/repo/pull/9");
  });
});
