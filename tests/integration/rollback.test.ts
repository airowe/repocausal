import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { simulateRollback } from "@/lib/rollback/simulate-rollback";
import type { CommandResult, CommandRunner } from "@/lib/execution/types";

const execute = promisify(execFile);
const tempDirs: string[] = [];
afterEach(async () => { await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))); });

describe("rollback simulation", () => {
  it("reverts a failing commit in isolation and verifies the test turns green", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-rollback-test-"));
    tempDirs.push(root);
    const repo = path.join(root, "repo");
    await execute("git", ["init", repo]);
    await execute("git", ["-C", repo, "config", "user.name", "Test"]);
    await execute("git", ["-C", repo, "config", "user.email", "test@example.com"]);
    await fs.writeFile(path.join(repo, "value.js"), "module.exports = 1;\n");
    await fs.writeFile(path.join(repo, "test.js"), "const value = require('./value');\nif (value !== 1) process.exit(1);\n");
    await execute("git", ["-C", repo, "add", "."]);
    await execute("git", ["-C", repo, "commit", "-m", "good"]);
    await fs.writeFile(path.join(repo, "value.js"), "module.exports = 2;\n");
    await execute("git", ["-C", repo, "commit", "-am", "regression"]);
    const bad = (await execute("git", ["-C", repo, "rev-parse", "HEAD"])).stdout.trim();
    const result = await simulateRollback({ repositoryPath: repo, commit: bad, testCommand: "node test.js", environmentRoot: path.join(root, "environments") });
    expect(result.status).toBe("verified");
    expect(result.verification.evidence.map((item) => item.passed)).toEqual([false, true]);
    expect(result.revertPatch).toContain("module.exports = 1");
    expect(result.risk).toBe("low");
  }, 30_000);

  it("rejects invalid input before invoking commands", async () => {
    const calls: string[] = [];
    const runner: CommandRunner = { async run(executable, args): Promise<CommandResult> { calls.push([executable, ...args].join(" ")); return { exitCode: 0, stdout: "", stderr: "", durationMs: 1 }; } };
    await expect(simulateRollback({ repositoryPath: ".", commit: "not-a-sha", testCommand: "true", runner })).rejects.toThrow("Invalid commit SHA");
    await expect(simulateRollback({ repositoryPath: ".", commit: "abcdef1", testCommand: "  ", runner })).rejects.toThrow("trusted test command");
    expect(calls).toEqual([]);
  });

  it("reports a conflicted merge revert with high risk and no invented patch", async () => {
    const runner: CommandRunner = {
      async run(_executable, args): Promise<CommandResult> {
        const command = args.join(" ");
        if (command.startsWith("rev-parse")) return ok(`${"a".repeat(40)}\n`);
        if (command.includes("--format=%s")) return ok("Merge checkout change\n");
        if (command.includes("--format=%P")) return ok(`${"b".repeat(40)} ${"c".repeat(40)}\n`);
        if (command.includes("--name-only")) return ok("src/a.ts\nsrc/b.ts\n");
        if (command.startsWith("revert --no-commit")) return { exitCode: 1, stdout: "", stderr: "conflict", durationMs: 2 };
        if (command.startsWith("revert --abort")) return ok("");
        return ok("");
      }
    };
    const result = await simulateRollback({ repositoryPath: ".", commit: "abcdef1", testCommand: "pnpm test", runner });
    expect(result).toMatchObject({ status: "conflicted", risk: "high", filesChanged: 2, revertPatch: "", summary: "Merge checkout change" });
    expect(result.reasons).toEqual(["revert did not apply cleanly", "merge commit"]);
    expect(result.verification).toMatchObject({ status: "failed", testCommand: "pnpm test", evidence: [] });
  });

  it("fails when a clean revert produces no patch", async () => {
    const runner: CommandRunner = {
      async run(_executable, args): Promise<CommandResult> {
        const command = args.join(" ");
        if (command.startsWith("rev-parse")) return ok(`${"a".repeat(40)}\n`);
        if (command.includes("--format=%s")) return ok("Change\n");
        if (command.includes("--format=%P")) return ok(`${"b".repeat(40)}\n`);
        if (command.includes("--name-only")) return ok("src/a.ts\n");
        return ok("");
      }
    };
    await expect(simulateRollback({ repositoryPath: ".", commit: "abcdef1", testCommand: "true", runner })).rejects.toThrow("empty patch");
  });

  it("marks a revert whose regression still fails after rollback", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-rollback-failed-"));
    tempDirs.push(root);
    const repo = path.join(root, "repo");
    await execute("git", ["init", repo]);
    await execute("git", ["-C", repo, "config", "user.name", "Test"]);
    await execute("git", ["-C", repo, "config", "user.email", "test@example.com"]);
    await fs.writeFile(path.join(repo, "value.js"), "module.exports = 1;\n");
    await execute("git", ["-C", repo, "add", "."]);
    await execute("git", ["-C", repo, "commit", "-m", "good"]);
    await fs.writeFile(path.join(repo, "value.js"), "module.exports = 2;\n");
    await execute("git", ["-C", repo, "commit", "-am", "regression"]);
    const bad = (await execute("git", ["-C", repo, "rev-parse", "HEAD"])).stdout.trim();
    const result = await simulateRollback({ repositoryPath: repo, commit: bad, testCommand: "exit 1", environmentRoot: path.join(root, "environments") });
    expect(result).toMatchObject({ status: "failed", risk: "medium" });
    expect(result.reasons).toContain("red/green verification did not pass");
    expect(result.verification.evidence.map((item) => item.passed)).toEqual([false, false]);
  }, 30_000);
});

function ok(stdout: string): CommandResult {
  return { exitCode: 0, stdout, stderr: "", durationMs: 1 };
}
