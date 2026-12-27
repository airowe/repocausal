import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { EnvironmentSetupError, TestEnvironmentManager } from "@/lib/environments/test-environment";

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

  const setupFixture = async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-env-setup-"));
    tempDirs.push(root);
    const source = path.join(root, "source");
    await fs.mkdir(source, { recursive: true });
    await fs.writeFile(path.join(source, "file.txt"), "old\n");
    await fs.writeFile(path.join(source, "package.json"), JSON.stringify({ devDependencies: { runner: "1.0.0" } }));
    return {
      source,
      environments: path.join(root, "environments"),
      patch: "--- a/file.txt\n+++ b/file.txt\n@@ -1 +1 @@\n-old\n+patched\n",
      // Exits 1, like a package manager whose test runner is not installed.
      testCommand: "test -f node_modules/runner || { echo 'runner: not found' >&2; exit 1; }; grep -q patched file.txt"
    };
  };

  it("runs a setup command once in the checkout before the baseline", async () => {
    const { source, environments, patch, testCommand } = await setupFixture();
    const record = await new TestEnvironmentManager(environments).redGreen({
      repositoryPath: source,
      patch,
      testCommand,
      setupCommand: "mkdir node_modules && echo run >> node_modules/runner"
    });
    expect(record.status).toBe("verified");
    expect(record.evidence.map((item) => [item.phase, item.passed])).toEqual([["before", false], ["after", true]]);
    expect(record.setup).toMatchObject({ passed: true, exitCode: 0 });
    expect(await fs.readFile(path.join(record.checkoutPath, "node_modules", "runner"), "utf8")).toBe("run\n");
    await expect(fs.access(path.join(source, "node_modules"))).rejects.toThrow();
    expect(record.hint).toBeUndefined();
  });

  it("stops before the baseline when the setup command fails", async () => {
    const { source, environments, patch, testCommand } = await setupFixture();
    const manager = new TestEnvironmentManager(environments);
    const error = await manager
      .redGreen({ repositoryPath: source, patch, testCommand, setupCommand: "echo 'lockfile is out of date' >&2; exit 3" })
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(EnvironmentSetupError);
    expect((error as Error).message).toBe("Setup command failed (exit 3): lockfile is out of date");
    const record = await manager.get((error as EnvironmentSetupError).environmentId);
    expect(record).toMatchObject({ status: "failed", evidence: [], setup: { passed: false, exitCode: 3 } });
  });

  it("stops everything a setup command started when it runs out of time", async () => {
    const { source, environments, patch, testCommand } = await setupFixture();
    const error = await new TestEnvironmentManager(environments)
      .redGreen({ repositoryPath: source, patch, testCommand, setupCommand: "(sleep 1; touch late) & sleep 30; true", setupTimeoutMs: 200 })
      .catch((caught: unknown) => caught);
    expect((error as Error).message).toBe("Setup command failed (exit 124)");
    await new Promise((resolve) => setTimeout(resolve, 1_200));
    await expect(fs.access(path.join(environments, (error as EnvironmentSetupError).environmentId, "repo", "late"))).rejects.toThrow();
  });

  it("does not wait for a process that left the command's group", async () => {
    const { source, environments, patch, testCommand } = await setupFixture();
    const leaves = "require('node:child_process').spawn('sleep', ['4'], { detached: true, stdio: 'inherit' }).unref(); setTimeout(() => {}, 4000)";
    const started = Date.now();
    await expect(
      new TestEnvironmentManager(environments).redGreen({ repositoryPath: source, patch, testCommand, setupCommand: `node -e "${leaves}"`, setupTimeoutMs: 500 })
    ).rejects.toThrow("Setup command failed (exit 124)");
    expect(Date.now() - started).toBeLessThan(3_000);
  });

  it("accepts a noisy setup command and keeps both ends of its output, without secrets", async () => {
    const { source, environments, patch, testCommand } = await setupFixture();
    const record = await new TestEnvironmentManager(environments).redGreen({
      repositoryPath: source,
      patch,
      testCommand,
      setupCommand: "echo first; echo NPM_TOKEN=abc123; head -c 700000 /dev/zero | tr '\\0' x; echo last; mkdir node_modules; touch node_modules/runner"
    });
    expect(record.status).toBe("verified");
    expect(record.setup?.stdout).toMatch(/^first\nNPM_TOKEN=\[REDACTED\]\nx+\n\[truncated\]\nx+last\n$/);
    expect(record.setup?.stdout.length).toBeLessThan(25_000);
  });

  it("shows a reason that the setup command printed on either stream", async () => {
    const { source, environments, patch, testCommand } = await setupFixture();
    await expect(
      new TestEnvironmentManager(environments).redGreen({ repositoryPath: source, patch, testCommand, setupCommand: "echo ERR_OUTDATED_LOCKFILE; echo 'a warning' >&2; exit 1" })
    ).rejects.toThrow("Setup command failed (exit 1): ERR_OUTDATED_LOCKFILE\na warning");
  });

  it("keeps pnpm inside the checkout when a workspace encloses it", async () => {
    const { source, environments, patch } = await setupFixture();
    const record = await new TestEnvironmentManager(environments).redGreen({
      repositoryPath: source,
      patch,
      testCommand: "grep -q patched file.txt",
      setupCommand: 'test "$(cd "$NPM_CONFIG_WORKSPACE_DIR" && pwd -P)" = "$(pwd -P)"'
    });
    expect(record.status).toBe("verified");
  });

  it("points to the setup command when a project ran without its dependencies", async () => {
    const { source, environments, patch, testCommand } = await setupFixture();
    const record = await new TestEnvironmentManager(environments).redGreen({ repositoryPath: source, patch, testCommand });
    expect(record.status).toBe("failed");
    expect(record.hint).toContain("--setup-command");
  });
});
