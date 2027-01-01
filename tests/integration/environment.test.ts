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

  it("copies the source repository node_modules so a trusted test can resolve them", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-env-src-modules-"));
    tempDirs.push(root);
    const source = path.join(root, "source");
    await fs.mkdir(path.join(source, "node_modules", "dep", "dist"), { recursive: true });
    await fs.writeFile(path.join(source, "node_modules", "dep", "index.js"), "module.exports = 1;\n");
    await fs.writeFile(path.join(source, "node_modules", "dep", "dist", "index.js"), "module.exports = 2;\n");
    await fs.mkdir(path.join(source, "dist"), { recursive: true });
    await fs.writeFile(path.join(source, "dist", "app.js"), "built\n");
    await fs.writeFile(path.join(source, "file.txt"), "old\n");
    const manager = new TestEnvironmentManager(path.join(root, "environments"));
    const record = await manager.redGreen({
      repositoryPath: source,
      patch: "--- a/file.txt\n+++ b/file.txt\n@@ -1 +1 @@\n-old\n+patched\n",
      testCommand: "test -f node_modules/dep/dist/index.js && grep -q patched file.txt"
    });
    expect(record.status).toBe("verified");
    expect(await fs.readFile(path.join(record.checkoutPath, "node_modules", "dep", "index.js"), "utf8")).toContain("module.exports = 1");
    expect(await fs.readFile(path.join(record.checkoutPath, "node_modules", "dep", "dist", "index.js"), "utf8")).toContain("module.exports = 2");
    await expect(fs.access(path.join(record.checkoutPath, "dist", "app.js"))).rejects.toThrow();
  });

  it("does not let a checkout command write through a symlink that leaves the repository", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-env-symlink-"));
    tempDirs.push(root);
    const source = path.join(root, "source");
    const outside = path.join(root, "outside.txt");
    await fs.mkdir(source, { recursive: true });
    await fs.writeFile(path.join(source, "file.txt"), "old\n");
    await fs.writeFile(outside, "original\n");
    await fs.symlink(outside, path.join(source, "linked.txt"));
    const manager = new TestEnvironmentManager(path.join(root, "environments"));
    const record = await manager.redGreen({
      repositoryPath: source,
      patch: "--- a/file.txt\n+++ b/file.txt\n@@ -1 +1 @@\n-old\n+patched\n",
      testCommand: "if [ -e linked.txt ]; then printf mutated > linked.txt; fi; grep -q patched file.txt"
    });
    expect(record.status).toBe("verified");
    expect(await fs.readFile(outside, "utf8")).toBe("original\n");
    await expect(fs.lstat(path.join(record.checkoutPath, "linked.txt"))).rejects.toThrow();
  });

  it("rewrites an in-repository symlink so the checkout does not point back at the source", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-env-internal-link-"));
    tempDirs.push(root);
    const source = path.join(root, "source");
    await fs.mkdir(source, { recursive: true });
    await fs.writeFile(path.join(source, "file.txt"), "old\n");
    await fs.writeFile(path.join(source, "target.txt"), "inside\n");
    await fs.symlink(path.join(source, "target.txt"), path.join(source, "linked.txt"));
    const manager = new TestEnvironmentManager(path.join(root, "environments"));
    const record = await manager.redGreen({
      repositoryPath: source,
      patch: "--- a/file.txt\n+++ b/file.txt\n@@ -1 +1 @@\n-old\n+patched\n",
      testCommand: "printf changed > linked.txt && grep -q patched file.txt"
    });
    expect(record.status).toBe("verified");
    expect(await fs.readFile(path.join(source, "target.txt"), "utf8")).toBe("inside\n");
    expect(await fs.readFile(path.join(record.checkoutPath, "target.txt"), "utf8")).toBe("changed");
  });

  it("stops a running trusted command when the caller aborts", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-env-abort-"));
    tempDirs.push(root);
    const source = path.join(root, "source");
    await fs.mkdir(source, { recursive: true });
    await fs.writeFile(path.join(source, "file.txt"), "old\n");
    const manager = new TestEnvironmentManager(path.join(root, "environments"));
    const controller = new AbortController();
    const started = Date.now();
    const running = manager.baseline({
      repositoryPath: source,
      testCommand: "sleep 30",
      timeoutMs: 20_000,
      signal: controller.signal
    });
    setTimeout(() => controller.abort(), 200);
    await expect(running).rejects.toThrow("Analysis canceled");
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  it("rejects a test patch that changes a non-test file", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-env-test-patch-"));
    tempDirs.push(root);
    const source = path.join(root, "source");
    await fs.mkdir(path.join(source, "src"), { recursive: true });
    await fs.writeFile(path.join(source, "src", "math.ts"), "export const n = 1;\n");
    const manager = new TestEnvironmentManager(path.join(root, "environments"));
    await expect(manager.proveRepair({
      repositoryPath: source,
      testPatch: "--- a/src/math.ts\n+++ b/src/math.ts\n@@ -1 +1 @@\n-export const n = 1;\n+export const n = 2;\n",
      sourcePatch: "--- a/src/math.ts\n+++ b/src/math.ts\n@@ -1 +1 @@\n-export const n = 1;\n+export const n = 3;\n",
      testCommand: "true"
    })).rejects.toThrow("Test patch may touch only test files");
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

  it("applies proposed tests first, then the source repair, and can run a full suite", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-env-prove-"));
    tempDirs.push(root);
    const source = path.join(root, "source");
    await fs.mkdir(source, { recursive: true });
    await fs.writeFile(path.join(source, "file.txt"), "old\n");
    const manager = new TestEnvironmentManager(path.join(root, "environments"));
    const record = await manager.proveRepair({
      repositoryPath: source,
      testPatch: "--- /dev/null\n+++ b/file.test.txt\n@@ -0,0 +1 @@\n+patched\n",
      sourcePatch: "--- a/file.txt\n+++ b/file.txt\n@@ -1 +1 @@\n-old\n+patched\n",
      testCommand: "grep -q patched file.txt && grep -q patched file.test.txt",
      fullTestCommand: "test -f file.test.txt && grep -q patched file.txt"
    });
    expect(record.status).toBe("verified");
    expect(record.evidence.map((item) => item.phase)).toEqual(["before", "after", "full-suite"]);
    expect(record.evidence.map((item) => item.passed)).toEqual([false, true, true]);
  });

  it("records a failing baseline without applying a patch", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-env-baseline-"));
    tempDirs.push(root);
    const source = path.join(root, "source");
    await fs.mkdir(source, { recursive: true });
    await fs.writeFile(path.join(source, "file.txt"), "old\n");
    const manager = new TestEnvironmentManager(path.join(root, "environments"));
    const record = await manager.baseline({
      repositoryPath: source,
      testCommand: "grep -q patched file.txt"
    });
    expect(record.status).toBe("failed");
    expect(record.patchHash).toBeNull();
    expect(record.evidence).toHaveLength(1);
    expect(record.evidence[0]?.phase).toBe("before");
    expect(record.evidence[0]?.passed).toBe(false);
    expect(await fs.readFile(path.join(record.checkoutPath, "file.txt"), "utf8")).toBe("old\n");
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
