import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { TestEnvironmentManager } from "@/lib/environments/test-environment";

const tempDirs: string[] = [];
afterEach(async () => { await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))); });

describe("test environments", () => {
  it("creates an isolated checkout, records red/green evidence, and can be destroyed", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-env-"));
    tempDirs.push(root);
    const manager = new TestEnvironmentManager(root);
    const patch = await fs.readFile("benchmarks/RC-02-cache-invalidation/fix.patch", "utf8");
    const record = await manager.redGreen({
      repositoryPath: "benchmarks/RC-02-cache-invalidation/repo",
      patch,
      testCommand: 'node "$CAUSEHOUND_PROJECT_ROOT/node_modules/vitest/vitest.mjs" run --config "$CAUSEHOUND_PROJECT_ROOT/vitest.benchmark.config.ts" --root . --reporter=dot',
      timeoutMs: 60_000
    });
    expect(record.status).toBe("verified");
    expect(record.evidence).toHaveLength(2);
    expect(record.evidence[0].phase).toBe("before");
    expect(record.evidence[0].passed).toBe(false);
    expect(record.evidence[1].phase).toBe("after");
    expect(record.evidence[1].passed).toBe(true);
    const metadata = path.join(root, record.id, "metadata.json");
    expect((await fs.stat(metadata)).mode & 0o777).toBe(0o600);
    expect(await manager.destroy(record.id)).toBe(true);
    expect(await manager.list()).toHaveLength(0);
  }, 60_000);

  it("does not link host node_modules into the isolated checkout", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-env-node-modules-"));
    tempDirs.push(root);
    const source = path.join(root, "source");
    await fs.mkdir(source, { recursive: true });
    await fs.writeFile(path.join(source, "file.txt"), "ok\n");
    const manager = new TestEnvironmentManager(path.join(root, "environments"));
    const record = await manager.redGreen({
      repositoryPath: source,
      patch: "--- a/file.txt\n+++ b/file.txt\n@@ -1 +1 @@\n-ok\n+patched\n",
      testCommand: "grep -q patched file.txt"
    });
    await expect(fs.lstat(path.join(record.checkoutPath, "node_modules"))).rejects.toThrow();
    expect(record.status).toBe("verified");
  });

  it("does not treat a crashed before command as a failing regression", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-env-crash-"));
    tempDirs.push(root);
    const source = path.join(root, "source");
    await fs.mkdir(source, { recursive: true });
    await fs.writeFile(path.join(source, "file.txt"), "old\n");
    const manager = new TestEnvironmentManager(path.join(root, "environments"));
    const record = await manager.redGreen({
      repositoryPath: source,
      patch: "--- a/file.txt\n+++ b/file.txt\n@@ -1 +1 @@\n-old\n+patched\n",
      testCommand: "if grep -q patched file.txt; then exit 0; else exit 139; fi"
    });
    expect(record.evidence[0].exitCode).toBe(139);
    expect(record.status).toBe("failed");
  });

  it("does not copy git metadata into the isolated checkout", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-env-no-git-"));
    tempDirs.push(root);
    const source = path.join(root, "source");
    await fs.mkdir(path.join(source, ".git"), { recursive: true });
    await fs.writeFile(path.join(source, ".git", "config"), "sentinel\n");
    await fs.writeFile(path.join(source, "file.txt"), "old\n");
    const patch = "--- a/file.txt\n+++ b/file.txt\n@@ -1 +1 @@\n-old\n+patched\n";
    const manager = new TestEnvironmentManager(path.join(root, "environments"));
    const record = await manager.redGreen({
      repositoryPath: source,
      patch,
      testCommand: "if grep -q patched file.txt; then test ! -e .git; else exit 1; fi"
    });
    expect(record.status).toBe("verified");
    expect(record.evidence.map((item) => item.passed)).toEqual([false, true]);
    await expect(fs.access(path.join(record.checkoutPath, ".git"))).rejects.toThrow();
  });

  it("copies a repository when the environment directory sits inside the source tree", async () => {
    const source = await fs.mkdtemp(path.join(process.cwd(), ".causehound-env-nested-"));
    tempDirs.push(source);
    await fs.writeFile(path.join(source, "file.txt"), "old\n");
    const manager = new TestEnvironmentManager(path.join(source, ".causehound", "environments"));
    const record = await manager.redGreen({
      repositoryPath: source,
      patch: "--- a/file.txt\n+++ b/file.txt\n@@ -1 +1 @@\n-old\n+patched\n",
      testCommand: "if grep -q patched file.txt; then exit 0; else exit 1; fi"
    });
    expect(record.status).toBe("verified");
  });
});
