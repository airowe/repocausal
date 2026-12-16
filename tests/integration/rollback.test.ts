import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { simulateRollback } from "@/lib/rollback/simulate-rollback";

const execute = promisify(execFile);
const tempDirs: string[] = [];
afterEach(async () => { await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))); });

describe("rollback simulation", () => {
  it("reverts a failing commit in isolation and verifies the test turns green", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "repocausal-rollback-test-"));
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
});
