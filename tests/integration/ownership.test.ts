import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { collectOwnership } from "@/lib/ownership/ownership";

const execute = promisify(execFile);
const tempDirs: string[] = [];
afterEach(async () => { await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))); });

async function git(root: string, ...args: string[]): Promise<string> {
  const { stdout } = await execute("git", ["-C", root, ...args]);
  return stdout.trim();
}

describe("ownership intelligence", () => {
  it("blames lines, resolves CODEOWNERS, drafts notification and proposes rollback", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-own-"));
    tempDirs.push(root);
    await git(root, "init");
    await git(root, "config", "user.name", "First Author");
    await git(root, "config", "user.email", "first@example.com");
    await fs.mkdir(path.join(root, "src"), { recursive: true });
    await fs.writeFile(path.join(root, "CODEOWNERS"), "src/* @cache-team\n");
    await fs.writeFile(path.join(root, "src", "cache.ts"), "export const a = 1;\nexport const b = 2;\nexport const c = 3;\n");
    await git(root, "add", ".");
    await git(root, "commit", "-m", "initial cache");
    await git(root, "config", "user.name", "Second Author");
    await git(root, "config", "user.email", "second@example.com");
    await fs.writeFile(path.join(root, "src", "cache.ts"), "export const a = 1;\nexport const b = 20;\nexport const c = 3;\n");
    await git(root, "commit", "-am", "change cache value");
    const second = await git(root, "rev-parse", "HEAD");

    const report = await collectOwnership({ repositoryPath: root, filePath: "src/cache.ts", startLine: 2, endLine: 2, incidentTitle: "Stale cache value" });
    expect(report.filePath).toBe("src/cache.ts");
    expect(report.commits.some((commit) => commit.sha === second && commit.author === "Second Author")).toBe(true);
    expect(report.owners.some((owner) => owner.email === "second@example.com")).toBe(true);
    expect(report.codeOwners).toEqual(["@cache-team"]);
    expect(report.rollback[0]?.sha).toBe(second);
    expect(report.rollback[0]?.command).toContain("git -C");
    expect(report.rollback[0]?.command).toContain("revert");
    expect(report.notification.to).toContain("@cache-team");
    expect(report.notification.to).toContain("second@example.com");
    expect(report.notification.subject).toContain("src/cache.ts");
    expect(report.notification.body).toContain("does not send notifications");
  }, 15_000);

  it("ignores a CODEOWNERS symlink that leaves the repository", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-own-link-"));
    tempDirs.push(root);
    const repo = path.join(root, "repo");
    await fs.mkdir(repo);
    await git(repo, "init");
    await git(repo, "config", "user.name", "Owner");
    await git(repo, "config", "user.email", "owner@example.com");
    await fs.writeFile(path.join(root, "secret-owners"), "src/* @leaked\n");
    await fs.symlink(path.join(root, "secret-owners"), path.join(repo, "CODEOWNERS"));
    await fs.mkdir(path.join(repo, "src"));
    await fs.writeFile(path.join(repo, "src", "cache.ts"), "export const a = 1;\n");
    await git(repo, "add", "src/cache.ts");
    await git(repo, "commit", "-m", "add cache");
    const report = await collectOwnership({ repositoryPath: repo, filePath: "src/cache.ts", startLine: 1, endLine: 1 });
    expect(report.codeOwners).toEqual([]);
  }, 15_000);

  it("rejects a path outside the repository", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-own-"));
    tempDirs.push(root);
    await expect(collectOwnership({ repositoryPath: root, filePath: "../escape.ts", startLine: 1, endLine: 1 })).rejects.toThrow();
  });
});
