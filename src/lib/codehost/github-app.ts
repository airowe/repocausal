import { createSign } from "node:crypto";
import { providerSettings } from "@/lib/runtime/settings";
import { z } from "zod";

const InstallationSchema = z.object({
  id: z.number(),
  account: z.object({ login: z.string(), type: z.string(), avatar_url: z.string().nullable().optional() }),
  repository_selection: z.string().optional()
});
const RepositorySchema = z.object({
  id: z.number(),
  full_name: z.string(),
  private: z.boolean(),
  html_url: z.string(),
  default_branch: z.string()
});
const InstallationTokenSchema = z.object({ token: z.string(), expires_at: z.string() });
const RepositoryListSchema = z.object({ total_count: z.number(), repositories: z.array(RepositorySchema) });

export type GitHubInstallation = z.infer<typeof InstallationSchema>;
export type GitHubRepository = z.infer<typeof RepositorySchema>;

export interface GitHubAppConfig {
  appId: string;
  privateKey: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  now?: () => number;
}

export function githubAppInstallUrl(slug = providerSettings().githubAppSlug): string | null {
  if (!slug || !/^[a-zA-Z0-9-]+$/.test(slug)) return null;
  return `https://github.com/apps/${slug}/installations/new`;
}

export class GitHubAppClient {
  private readonly fetchImpl: typeof fetch;
  private readonly baseUrl: string;
  private readonly now: () => number;
  private readonly tokens = new Map<number, { token: string; expiresAt: number }>();

  constructor(private readonly config: GitHubAppConfig) {
    this.fetchImpl = config.fetchImpl ?? fetch;
    this.baseUrl = (config.baseUrl ?? "https://api.github.com").replace(/\/$/, "");
    this.now = config.now ?? Date.now;
  }

  static fromEnvironment(fetchImpl?: typeof fetch): GitHubAppClient | null {
    const { githubAppId: appId, githubAppPrivateKey: privateKey } = providerSettings();
    return appId && privateKey ? new GitHubAppClient({ appId, privateKey, fetchImpl }) : null;
  }

  configured(): boolean { return Boolean(this.config.appId && this.config.privateKey); }

  async listInstallations(): Promise<GitHubInstallation[]> {
    const response = await this.request("/app/installations?per_page=100");
    return z.array(InstallationSchema).parse(response);
  }

  async listRepositories(installationId: number): Promise<GitHubRepository[]> {
    const token = await this.installationToken(installationId);
    const response = await this.request("/installation/repositories?per_page=100", {}, token);
    return RepositoryListSchema.parse(response).repositories;
  }

  async installationToken(installationId: number): Promise<string> {
    const cached = this.tokens.get(installationId);
    if (cached && cached.expiresAt - 60_000 > this.now()) return cached.token;
    const response = InstallationTokenSchema.parse(await this.request(`/app/installations/${installationId}/access_tokens`, { method: "POST" }));
    this.tokens.set(installationId, { token: response.token, expiresAt: Date.parse(response.expires_at) });
    return response.token;
  }

  async request(pathname: string, init: RequestInit = {}, token?: string): Promise<unknown> {
    const bearer = token ?? this.jwt();
    const response = await this.fetchImpl(`${this.baseUrl}${pathname}`, {
      ...init,
      headers: {
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "Causehound",
        Authorization: `Bearer ${bearer}`,
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...init.headers
      }
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`GitHub API returned ${response.status}: ${text.replace(/\s+/g, " ").slice(0, 400)}`);
    return text ? JSON.parse(text) : {};
  }

  private jwt(): string {
    return createGitHubAppJwt({ appId: this.config.appId, privateKey: this.config.privateKey, now: this.now() });
  }
}

export function createGitHubAppJwt(input: { appId: string; privateKey: string; now?: number }): string {
  const now = Math.floor((input.now ?? Date.now()) / 1000);
  const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const payload = base64url(JSON.stringify({ iat: now - 60, exp: now + 9 * 60, iss: input.appId }));
  const unsigned = `${header}.${payload}`;
  const signer = createSign("RSA-SHA256");
  signer.update(unsigned);
  signer.end();
  const signature = signer.sign(input.privateKey.replaceAll("\\n", "\n")).toString("base64url");
  return `${unsigned}.${signature}`;
}

function base64url(value: string): string {
  return Buffer.from(value).toString("base64url");
}
