import type { CodeHost, CodeHostAvailability, CodeHostDescriptor, CodeHostPublication, PublicationResult } from "./types";
import { providerSettings } from "@/lib/runtime/settings";
import { isAirGapped } from "@/lib/runtime/policy";

export interface GitLabConfig {
  token?: string;
  projectId?: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}

export class GitLabCodeHost implements CodeHost {
  descriptor: CodeHostDescriptor = { id: "gitlab", label: "GitLab", capabilities: ["draft-pull-request", "check-run", "labels"] };
  private readonly token: string;
  private readonly projectId: string;
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;

  constructor(config: GitLabConfig = {}) {
    const settings = providerSettings();
    this.token = config.token ?? settings.gitlabToken ?? "";
    this.projectId = config.projectId ?? settings.gitlabProjectId ?? "";
    this.baseUrl = (config.baseUrl ?? settings.gitlabUrl).replace(/\/$/, "");
    this.fetchImpl = config.fetchImpl ?? fetch;
  }

  async availability(): Promise<CodeHostAvailability> {
    return this.token && this.projectId
      ? { available: true, reason: null }
      : { available: false, reason: "GITLAB_TOKEN and GITLAB_PROJECT_ID are required" };
  }

  async publish(publication: CodeHostPublication): Promise<PublicationResult> {
    if (isAirGapped()) return { ok: false, kind: publication.kind, provider: "gitlab", id: null, url: null, output: "", error: "Code-host publication is disabled in air-gapped mode." };
    const project = encodeURIComponent(this.projectId);
    try {
      if (publication.kind === "pull-request") {
        return this.request(publication.kind, `/api/v4/projects/${project}/merge_requests`, {
          method: "POST",
          body: JSON.stringify({
            source_branch: publication.head,
            target_branch: publication.base,
            title: publication.draft ? `Draft: ${publication.title}` : publication.title,
            description: publication.body,
            labels: publication.labels?.join(",")
          })
        });
      }
      if (publication.kind === "inline-comment") {
        const position = publication.position ?? await this.mergeRequestPosition(publication.pullNumber);
        if (!position) {
          return {
            ok: false,
            kind: publication.kind,
            provider: "gitlab",
            id: null,
            url: null,
            output: "",
            error: "GitLab inline comments require base, start and head SHAs."
          };
        }
        return this.request(publication.kind, `/api/v4/projects/${project}/merge_requests/${publication.pullNumber}/discussions`, {
          method: "POST",
          body: JSON.stringify({
            body: publication.body,
            position: {
              position_type: "text",
              base_sha: position.baseSha,
              start_sha: position.startSha,
              head_sha: position.headSha,
              new_path: publication.path,
              new_line: publication.line
            }
          })
        });
      }
      return this.request(publication.kind, `/api/v4/projects/${project}/statuses/${encodeURIComponent(publication.headSha)}`, {
        method: "POST",
        body: JSON.stringify({
          state: publication.conclusion === "success" ? "success" : publication.conclusion === "failure" ? "failed" : "pending",
          name: publication.name,
          description: publication.title,
          target_url: publication.detailsUrl
        })
      });
    } catch (error) {
      return { ok: false, kind: publication.kind, provider: "gitlab", id: null, url: null, output: "", error: error instanceof Error ? error.message : "GitLab request failed" };
    }
  }

  private async mergeRequestPosition(pullNumber: number): Promise<{ baseSha: string; startSha: string; headSha: string } | null> {
    try {
      const project = encodeURIComponent(this.projectId);
      const response = await this.fetchImpl(`${this.baseUrl}/api/v4/projects/${project}/merge_requests/${pullNumber}`, {
        headers: { "PRIVATE-TOKEN": this.token },
        signal: AbortSignal.timeout(20_000)
      });
      if (!response.ok) return null;
      const value = await response.json() as { diff_refs?: { base_sha?: string; start_sha?: string; head_sha?: string } };
      const refs = value.diff_refs;
      if (!refs?.base_sha || !refs.start_sha || !refs.head_sha) return null;
      return { baseSha: refs.base_sha, startSha: refs.start_sha, headSha: refs.head_sha };
    } catch {
      return null;
    }
  }

  private async request(kind: CodeHostPublication["kind"], pathname: string, init: RequestInit): Promise<PublicationResult> {
    const response = await this.fetchImpl(`${this.baseUrl}${pathname}`, {
      ...init,
      headers: { "Content-Type": "application/json", "PRIVATE-TOKEN": this.token, ...init.headers },
      signal: AbortSignal.timeout(20_000)
    });
    const text = await response.text();
    if (!response.ok) return { ok: false, kind, provider: "gitlab", id: null, url: null, output: text.slice(0, 500), error: `GitLab returned ${response.status}` };
    const value = text ? JSON.parse(text) as Record<string, unknown> : {};
    return {
      ok: true,
      kind,
      provider: "gitlab",
      id: value.id === undefined ? null : String(value.id),
      url: typeof value.web_url === "string" ? value.web_url : typeof value.target_url === "string" ? value.target_url : null,
      output: text.slice(0, 2_000),
      error: null
    };
  }
}
