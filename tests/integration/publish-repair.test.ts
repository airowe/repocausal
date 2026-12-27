import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { IncidentAnalysisSchema, type IncidentAnalysis } from "@/lib/contracts";
import { publishRepair } from "@/lib/codehost/publish-repair";
import { nodeCommandRunner } from "@/lib/execution/runner";
import type { CodeHost, CodeHostDescriptor, CodeHostPublication, PublicationResult } from "@/lib/codehost/types";
import type { CommandRunner } from "@/lib/execution/types";

const execute = promisify(execFile);
const tempDirs: string[] = [];
afterEach(async () => { await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))); });

class FakeCodeHost implements CodeHost {
  descriptor: CodeHostDescriptor = { id: "fake", label: "Fake", capabilities: ["draft-pull-request", "inline-comment", "check-run", "labels"] };
  publications: CodeHostPublication[] = [];
  async availability() { return { available: true, reason: null }; }
  async publish(publication: CodeHostPublication): Promise<PublicationResult> {
    this.publications.push(publication);
    return { ok: true, kind: publication.kind, provider: "fake", id: publication.kind === "pull-request" ? "12" : "1", url: publication.kind === "pull-request" ? "https://github.com/acme/repo/pull/12" : null, output: "", error: null };
  }
}

describe("repair publication", () => {
  it("commits in an isolated clone, pushes a branch, and opens evidence-backed PR surfaces", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-publish-test-"));
    tempDirs.push(root);
    const remote = path.join(root, "remote.git");
    const source = path.join(root, "source");
    await execute("git", ["init", "--bare", remote]);
    await execute("git", ["init", "-b", "main", source]);
    await execute("git", ["-C", source, "config", "user.name", "Test"]);
    await execute("git", ["-C", source, "config", "user.email", "test@example.com"]);
    await fs.mkdir(path.join(source, "src"), { recursive: true });
    await fs.writeFile(path.join(source, "src", "a.ts"), "export const value = 1;\n");
    await execute("git", ["-C", source, "add", "."]);
    await execute("git", ["-C", source, "commit", "-m", "base"]);
    await execute("git", ["-C", source, "remote", "add", "origin", "https://github.com/acme/repo.git"]);

    const base = IncidentAnalysisSchema.parse(JSON.parse(await fs.readFile("data/demo/RC-02.json", "utf8")));
    const diff = "--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1 +1 @@\n-export const value = 1;\n+export const value = 2;\n";
    const analysis: IncidentAnalysis = {
      ...base,
      rootCause: { ...base.rootCause, filePath: "src/a.ts", startLine: 1, endLine: 1 },
      evidence: [{ ...base.evidence[0], filePath: "src/a.ts", startLine: 1, endLine: 1, excerpt: "    1 │ export const value = 1;", verified: true }],
      patch: { ...base.patch, diff, touchedFiles: ["src/a.ts"] },
      verification: base.verification ? { ...base.verification, status: "passed", patchApplied: true, failingBefore: true, passingAfter: true } : null
    };
    const runner: CommandRunner = {
      run: (executable, args, options) => nodeCommandRunner.run(executable, args, { ...options, env: { ...process.env, GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.com", GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.com" } })
    };
    const host = new FakeCodeHost();
    const result = await publishRepair({ repositoryPath: source, baseBranch: "main", branchName: "causehound/fix", repository: "acme/repo", remote, analysis, codeHost: host, publish: true, runner });
    expect(result.pushed).toBe(true);
    expect(result.commitSha).toMatch(/^[a-f0-9]{40}$/);
    expect(result.pullRequest?.url).toBe("https://github.com/acme/repo/pull/12");
    expect(result.comments).toHaveLength(1);
    expect(result.check?.ok).toBe(true);
    expect(host.publications.map((item) => item.kind)).toEqual(["pull-request", "inline-comment", "check-run"]);
    expect((host.publications[0] as { body: string }).body).toContain("## Root cause");
    const pushed = (await execute("git", ["--git-dir", remote, "rev-parse", "causehound/fix"])).stdout.trim();
    expect(pushed).toBe(result.commitSha);
  }, 30_000);

  it("checks out a base branch that exists only as a remote-tracking ref after clone", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-publish-remote-base-"));
    tempDirs.push(root);
    const source = path.join(root, "source");
    await execute("git", ["init", "-b", "master", source]);
    await execute("git", ["-C", source, "config", "user.name", "Test"]);
    await execute("git", ["-C", source, "config", "user.email", "test@example.com"]);
    await fs.mkdir(path.join(source, "src"), { recursive: true });
    await fs.writeFile(path.join(source, "src", "a.ts"), "export const value = 1;\n");
    await execute("git", ["-C", source, "add", "."]);
    await execute("git", ["-C", source, "commit", "-m", "base"]);
    await execute("git", ["-C", source, "checkout", "-b", "main"]);
    await fs.writeFile(path.join(source, "src", "a.ts"), "export const value = 1;\n");
    await execute("git", ["-C", source, "commit", "--allow-empty", "-m", "main"]);
    await execute("git", ["-C", source, "checkout", "master"]);

    const base = IncidentAnalysisSchema.parse(JSON.parse(await fs.readFile("data/demo/RC-02.json", "utf8")));
    const diff = "--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1 +1 @@\n-export const value = 1;\n+export const value = 2;\n";
    const analysis: IncidentAnalysis = {
      ...base,
      rootCause: { ...base.rootCause, filePath: "src/a.ts", startLine: 1, endLine: 1 },
      evidence: [{ ...base.evidence[0], filePath: "src/a.ts", startLine: 1, endLine: 1, excerpt: "    1 │ export const value = 1;", verified: true }],
      patch: { ...base.patch, diff, touchedFiles: ["src/a.ts"] },
      verification: base.verification ? { ...base.verification, status: "passed", patchApplied: true, failingBefore: true, passingAfter: true } : null
    };
    const runner: CommandRunner = {
      run: (executable, args, options) => nodeCommandRunner.run(executable, args, { ...options, env: { ...process.env, GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.com", GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.com" } })
    };
    const result = await publishRepair({ repositoryPath: source, baseBranch: "main", branchName: "causehound/fix", repository: "acme/repo", analysis, codeHost: new FakeCodeHost(), publish: false, runner });
    expect(result.commitSha).toMatch(/^[a-f0-9]{40}$/);
    expect(result.pushed).toBe(false);
  }, 30_000);

  it("fails when the requested base branch is missing from the clone", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-publish-missing-base-"));
    tempDirs.push(root);
    const source = path.join(root, "source");
    await execute("git", ["init", "-b", "main", source]);
    await execute("git", ["-C", source, "config", "user.name", "Test"]);
    await execute("git", ["-C", source, "config", "user.email", "test@example.com"]);
    await fs.mkdir(path.join(source, "src"), { recursive: true });
    await fs.writeFile(path.join(source, "src", "a.ts"), "export const value = 1;\n");
    await execute("git", ["-C", source, "add", "."]);
    await execute("git", ["-C", source, "commit", "-m", "base"]);

    const base = IncidentAnalysisSchema.parse(JSON.parse(await fs.readFile("data/demo/RC-02.json", "utf8")));
    const diff = "--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1 +1 @@\n-export const value = 1;\n+export const value = 2;\n";
    const analysis: IncidentAnalysis = {
      ...base,
      rootCause: { ...base.rootCause, filePath: "src/a.ts", startLine: 1, endLine: 1 },
      evidence: [{ ...base.evidence[0], filePath: "src/a.ts", startLine: 1, endLine: 1, excerpt: "    1 │ export const value = 1;", verified: true }],
      patch: { ...base.patch, diff, touchedFiles: ["src/a.ts"] },
      verification: base.verification ? { ...base.verification, status: "passed", patchApplied: true, failingBefore: true, passingAfter: true } : null
    };
    const runner: CommandRunner = {
      run: (executable, args, options) => nodeCommandRunner.run(executable, args, { ...options, env: { ...process.env, GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.com", GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.com" } })
    };
    await expect(publishRepair({ repositoryPath: source, baseBranch: "release", branchName: "causehound/fix", repository: "acme/repo", analysis, codeHost: new FakeCodeHost(), publish: false, runner })).rejects.toThrow("Base branch release was not found in the clone");
  }, 30_000);
});
