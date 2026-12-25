import { describe, expect, it } from "vitest";
import { GitHubCodeHost } from "@/lib/codehost/github";
import type { CommandResult, CommandRunner } from "@/lib/execution/types";

class FakeRunner implements CommandRunner {
  calls: string[][] = [];
  constructor(private readonly result: Partial<CommandResult> = {}) {}
  async run(_executable: string, args: string[]): Promise<CommandResult> {
    this.calls.push(args);
    return { exitCode: this.result.exitCode ?? 0, stdout: this.result.stdout ?? "", stderr: this.result.stderr ?? "", durationMs: 4 };
  }
}

describe("GitHub CodeHost adapter", () => {
  it("reports availability through gh auth", async () => {
    const runner = new FakeRunner();
    expect((await new GitHubCodeHost(runner).availability()).available).toBe(true);
    expect(runner.calls[0]).toEqual(["auth", "status"]);
  });

  it("creates a draft PR with labels", async () => {
    const runner = new FakeRunner({ stdout: "https://github.com/acme/repo/pull/42\n" });
    const result = await new GitHubCodeHost(runner).publish({ kind: "pull-request", repository: "acme/repo", base: "main", head: "causehound/fix", title: "Verified repair", body: "Evidence attached", draft: true, labels: ["causehound", "verified"] });
    expect(result.ok).toBe(true);
    expect(result.url).toBe("https://github.com/acme/repo/pull/42");
    expect(runner.calls[0]).toEqual(["pr", "create", "--repo", "acme/repo", "--base", "main", "--head", "causehound/fix", "--title", "Verified repair", "--body", "Evidence attached", "--draft", "--label", "causehound", "--label", "verified"]);
  });

  it("posts an inline comment and a check run through gh api", async () => {
    const runner = new FakeRunner({ stdout: '{"id":7,"html_url":"https://github.com/acme/repo/pull/42#discussion_r7"}' });
    const host = new GitHubCodeHost(runner);
    await host.publish({ kind: "inline-comment", repository: "acme/repo", pullNumber: 42, commitId: "abc123", path: "src/cache.ts", line: 14, body: "This line retains the stale entry." });
    expect(runner.calls[0]).toContain("repos/acme/repo/pulls/42/comments");
    expect(runner.calls[0]).toContain("line=14");
    await host.publish({ kind: "check-run", repository: "acme/repo", headSha: "abc123", name: "causehound/verify", conclusion: "success", title: "Verified repair", summary: "Before failed. After passed.", detailsUrl: "https://example.com/run/1" });
    expect(runner.calls[1]).toContain("repos/acme/repo/check-runs");
    expect(runner.calls[1]).toContain("output[summary]=Before failed. After passed.");
  });

  it("refuses publication in air-gapped mode", async () => {
    const previous = process.env.CAUSEHOUND_AIR_GAPPED;
    process.env.CAUSEHOUND_AIR_GAPPED = "1";
    try {
      const runner = new FakeRunner({ stdout: "https://github.com/acme/repo/pull/42\n" });
      const result = await new GitHubCodeHost(runner).publish({ kind: "pull-request", repository: "acme/repo", base: "main", head: "x", title: "t", body: "b" });
      expect(result.ok).toBe(false);
      expect(result.error).toContain("air-gapped");
      expect(runner.calls).toHaveLength(0);
    } finally {
      if (previous === undefined) delete process.env.CAUSEHOUND_AIR_GAPPED; else process.env.CAUSEHOUND_AIR_GAPPED = previous;
    }
  });

  it("returns a failure rather than throwing when the host command fails", async () => {
    const result = await new GitHubCodeHost(new FakeRunner({ exitCode: 1, stderr: "forbidden" })).publish({ kind: "pull-request", repository: "acme/repo", base: "main", head: "x", title: "t", body: "b" });
    expect(result.ok).toBe(false);
    expect(result.error).toBe("forbidden");
  });
});
