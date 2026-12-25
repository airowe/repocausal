import type { CodeHost, CodeHostAvailability, CodeHostDescriptor, CodeHostPublication, PublicationResult } from "./types";
import type { GitHubAppClient } from "./github-app";
import { isAirGapped } from "@/lib/runtime/policy";

export class GitHubApiCodeHost implements CodeHost {
  descriptor: CodeHostDescriptor = { id: "github-app", label: "GitHub App", capabilities: ["draft-pull-request", "inline-comment", "check-run", "labels"] };

  constructor(
    private readonly client: GitHubAppClient,
    private readonly installationId: number,
    private readonly repository: string
  ) {}

  async availability(): Promise<CodeHostAvailability> {
    return this.client.configured()
      ? { available: true, reason: null }
      : { available: false, reason: "GitHub App credentials are not configured" };
  }

  async publish(publication: CodeHostPublication): Promise<PublicationResult> {
    if (isAirGapped()) return { ok: false, kind: publication.kind, provider: "github-app", id: null, url: null, output: "", error: "Code-host publication is disabled in air-gapped mode." };
    try {
      const token = await this.client.installationToken(this.installationId);
      if (publication.kind === "pull-request") {
        const response = await this.client.request(`/repos/${this.repository}/pulls`, {
          method: "POST",
          body: JSON.stringify({ title: publication.title, body: publication.body, head: publication.head, base: publication.base, draft: publication.draft ?? false })
        }, token);
        return success(publication.kind, response);
      }
      if (publication.kind === "inline-comment") {
        const response = await this.client.request(`/repos/${this.repository}/pulls/${publication.pullNumber}/comments`, {
          method: "POST",
          body: JSON.stringify({ body: publication.body, commit_id: publication.commitId, path: publication.path, line: publication.line, side: "RIGHT" })
        }, token);
        return success(publication.kind, response);
      }
      const response = await this.client.request(`/repos/${this.repository}/check-runs`, {
        method: "POST",
        body: JSON.stringify({
          name: publication.name,
          head_sha: publication.headSha,
          status: "completed",
          conclusion: publication.conclusion,
          output: { title: publication.title, summary: publication.summary },
          details_url: publication.detailsUrl
        })
      }, token);
      return success(publication.kind, response);
    } catch (error) {
      return {
        ok: false,
        kind: publication.kind,
        provider: "github-app",
        id: null,
        url: null,
        output: "",
        error: error instanceof Error ? error.message : "GitHub App publication failed"
      };
    }
  }
}

function success(kind: CodeHostPublication["kind"], value: unknown): PublicationResult {
  const record = value && typeof value === "object" ? value as { id?: number | string; html_url?: string; url?: string } : {};
  return {
    ok: true,
    kind,
    provider: "github-app",
    id: record.id === undefined ? null : String(record.id),
    url: record.html_url ?? record.url ?? null,
    output: JSON.stringify(value),
    error: null
  };
}
