import { nodeCommandRunner } from "@/lib/execution/runner";
import type { CommandRunner } from "@/lib/execution/types";
import type { CodeHost, CodeHostDescriptor, CodeHostPublication, CodeHostAvailability, PublicationResult } from "./types";
import { isAirGapped } from "@/lib/runtime/policy";

export class GitHubCodeHost implements CodeHost {
  descriptor: CodeHostDescriptor = { id: "github", label: "GitHub", capabilities: ["draft-pull-request", "inline-comment", "check-run", "labels"] };
  constructor(private readonly runner: CommandRunner = nodeCommandRunner) {}

  async availability(): Promise<CodeHostAvailability> {
    const result = await this.runner.run("gh", ["auth", "status"], { cwd: process.cwd(), timeoutMs: 15_000 });
    return result.exitCode === 0 ? { available: true, reason: null } : { available: false, reason: "GitHub CLI is not authenticated" };
  }

  async publish(publication: CodeHostPublication): Promise<PublicationResult> {
    if (isAirGapped()) return { ok: false, kind: publication.kind, provider: "github", id: null, url: null, output: "", error: "Code-host publication is disabled in air-gapped mode." };
    const args = this.args(publication);
    const result = await this.runner.run("gh", args, { cwd: process.cwd(), timeoutMs: 60_000 });
    return {
      ok: result.exitCode === 0,
      kind: publication.kind,
      provider: "github",
      id: parseId(result.stdout),
      url: parseUrl(result.stdout),
      output: result.stdout.trim(),
      error: result.exitCode === 0 ? null : result.stderr.trim() || `gh exited ${result.exitCode}`
    };
  }

  private args(publication: CodeHostPublication): string[] {
    if (publication.kind === "pull-request") {
      const args = ["pr", "create", "--repo", publication.repository, "--base", publication.base, "--head", publication.head, "--title", publication.title, "--body", publication.body];
      if (publication.draft) args.push("--draft");
      for (const label of publication.labels ?? []) args.push("--label", label);
      return args;
    }
    if (publication.kind === "inline-comment") {
      return [
        "api", "--method", "POST", `repos/${publication.repository}/pulls/${publication.pullNumber}/comments`,
        "-f", `body=${publication.body}`,
        "-f", `path=${publication.path}`,
        "-F", `line=${publication.line}`,
        "-f", "side=RIGHT",
        "-f", `commit_id=${publication.commitId}`
      ];
    }
    const args = [
      "api", "--method", "POST", `repos/${publication.repository}/check-runs`,
      "-f", `name=${publication.name}`,
      "-f", `head_sha=${publication.headSha}`,
      "-f", "status=completed",
      "-f", `conclusion=${publication.conclusion}`,
      "-f", `output[title]=${publication.title}`,
      "-f", `output[summary]=${publication.summary}`
    ];
    if (publication.detailsUrl) args.push("-f", `details_url=${publication.detailsUrl}`);
    return args;
  }
}

function parseUrl(output: string): string | null {
  const direct = output.match(/https:\/\/github\.com\/\S+/)?.[0];
  if (direct) return direct;
  try {
    const parsed = JSON.parse(output) as { html_url?: string; url?: string };
    return parsed.html_url ?? parsed.url ?? null;
  } catch {
    return null;
  }
}

function parseId(output: string): string | null {
  try {
    const parsed = JSON.parse(output) as { id?: number | string };
    return parsed.id === undefined ? null : String(parsed.id);
  } catch {
    return null;
  }
}
