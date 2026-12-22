import { describe, expect, it, vi } from "vitest";
import { GitLabCodeHost } from "@/lib/codehost/gitlab";

describe("GitLab CodeHost adapter", () => {
  it("creates a draft merge request with labels and auth", async () => {
    const fetchImpl = vi.fn(async () => Response.json({ id: 8, web_url: "https://gitlab.com/acme/repo/-/merge_requests/8" })) as unknown as typeof fetch;
    const host = new GitLabCodeHost({ token: "token", projectId: "acme/repo", fetchImpl });
    expect((await host.availability()).available).toBe(true);
    const result = await host.publish({ kind: "pull-request", repository: "acme/repo", base: "main", head: "fix", title: "Repair", body: "Evidence", draft: true, labels: ["causehound"] });
    expect(result.ok).toBe(true);
    expect(result.url).toContain("merge_requests/8");
    const [url, init] = (fetchImpl as unknown as { mock: { calls: Array<[string, RequestInit]> } }).mock.calls[0];
    expect(url).toBe("https://gitlab.com/api/v4/projects/acme%2Frepo/merge_requests");
    expect((init.headers as Record<string, string>)["PRIVATE-TOKEN"]).toBe("token");
    expect(JSON.parse(String(init.body))).toMatchObject({ source_branch: "fix", target_branch: "main", title: "Draft: Repair", labels: "causehound" });
  });

  it("posts a commit status and rejects unanchored inline comments", async () => {
    const fetchImpl = vi.fn(async () => Response.json({ id: 9, target_url: "https://gitlab.com/acme/repo/-/commit/abc/statuses" })) as unknown as typeof fetch;
    const host = new GitLabCodeHost({ token: "token", projectId: "acme/repo", fetchImpl });
    const status = await host.publish({ kind: "check-run", repository: "acme/repo", headSha: "abc", name: "causehound", conclusion: "success", title: "Verified", summary: "before failed, after passed", detailsUrl: "https://example.com/run" });
    expect(status.ok).toBe(true);
    expect((fetchImpl as unknown as { mock: { calls: Array<[string, RequestInit]> } }).mock.calls[0][0]).toContain("/statuses/abc");
    const rejected = await host.publish({ kind: "inline-comment", repository: "acme/repo", pullNumber: 8, commitId: "abc", path: "src/a.ts", line: 4, body: "Evidence" });
    expect(rejected.ok).toBe(false);
    expect(rejected.error).toContain("base, start and head SHAs");
    const comment = await host.publish({ kind: "inline-comment", repository: "acme/repo", pullNumber: 8, commitId: "abc", path: "src/a.ts", line: 4, body: "Evidence", position: { baseSha: "base", startSha: "start", headSha: "head" } });
    expect(comment.ok).toBe(true);
    const call = (fetchImpl as unknown as { mock: { calls: Array<[string, RequestInit]> } }).mock.calls.at(-1)!;
    expect(call[0]).toContain("/merge_requests/8/discussions");
    expect(JSON.parse(String(call[1].body)).position).toMatchObject({ base_sha: "base", start_sha: "start", head_sha: "head", new_path: "src/a.ts", new_line: 4 });
  });

  it("resolves merge-request diff refs automatically for automated inline comments", async () => {
    const fetchImpl = vi.fn(async (url: string | URL | Request) => {
      if (String(url).endsWith("/merge_requests/12")) {
        return Response.json({ id: 12, diff_refs: { base_sha: "base-sha", start_sha: "start-sha", head_sha: "head-sha" } });
      }
      return Response.json({ id: 99 });
    }) as unknown as typeof fetch;
    const host = new GitLabCodeHost({ token: "token", projectId: "acme/repo", fetchImpl });
    const result = await host.publish({ kind: "inline-comment", repository: "acme/repo", pullNumber: 12, commitId: "head-sha", path: "src/a.ts", line: 7, body: "Evidence" });
    expect(result.ok).toBe(true);
    const calls = (fetchImpl as unknown as { mock: { calls: Array<[string, RequestInit]> } }).mock.calls;
    expect(calls[0][0]).toBe("https://gitlab.com/api/v4/projects/acme%2Frepo/merge_requests/12");
    expect((calls[0][1].headers as Record<string, string>)["PRIVATE-TOKEN"]).toBe("token");
    expect(calls[1][0]).toContain("/merge_requests/12/discussions");
    expect(JSON.parse(String(calls[1][1].body)).position).toMatchObject({ base_sha: "base-sha", start_sha: "start-sha", head_sha: "head-sha", new_path: "src/a.ts", new_line: 7 });
  });

  it("rejects an automated inline comment when the merge request has no diff refs", async () => {
    const fetchImpl = vi.fn(async () => Response.json({ id: 12 })) as unknown as typeof fetch;
    const host = new GitLabCodeHost({ token: "token", projectId: "acme/repo", fetchImpl });
    const result = await host.publish({ kind: "inline-comment", repository: "acme/repo", pullNumber: 12, commitId: "head-sha", path: "src/a.ts", line: 7, body: "Evidence" });
    expect(result.ok).toBe(false);
    expect(result.error).toContain("base, start and head SHAs");
  });
});
