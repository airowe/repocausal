import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { TestEnvironmentManager } from "@/lib/environments/test-environment";
import { createDefaultGateway } from "@/lib/execution/adapters";
import { nodeCommandRunner } from "@/lib/execution/runner";
import type { CommandResult, CommandRunner } from "@/lib/execution/types";

const REPO = "benchmarks/RC-02-cache-invalidation/repo";
const PATCH_FILE = "benchmarks/RC-02-cache-invalidation/fix.patch";

class FakeRunner implements CommandRunner {
  calls: string[] = [];
  constructor(private readonly handler: (command: string) => Partial<CommandResult> = () => ({})) {}
  async run(executable: string, args: string[]): Promise<CommandResult> {
    const command = [executable, ...args].join(" ");
    this.calls.push(command);
    return { exitCode: 0, stdout: "", stderr: "", durationMs: 1, ...this.handler(command) };
  }
}

const tempDirs: string[] = [];
afterEach(async () => { await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))); });
async function environmentRoot() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-safety-"));
  tempDirs.push(root);
  return root;
}

describe("external provider consent", () => {
  it.each([
    ["expo", { workflowFile: "verify.yml" }],
    ["revyl", { testName: "login" }],
    ["github-actions", { workflow: "verify.yml", ref: "main" }]
  ])("refuses to run %s without explicit consent", async (providerId, parameters) => {
    const runner = new FakeRunner();
    await expect(createDefaultGateway(runner).execute({ providerId, repositoryPath: REPO, parameters })).rejects.toThrow(/allow-external/);
    expect(runner.calls.filter((call) => /workflow:run|test run|workflow run/.test(call))).toEqual([]);
  });

  it("never auto-selects an external provider without consent", async () => {
    await expect(createDefaultGateway(new FakeRunner()).execute({ requiredCapabilities: ["mobile-build"], repositoryPath: REPO, parameters: { workflowFile: "verify.yml" } }))
      .rejects.toThrow(/allow-external/);
  });

  it.each([{ patch: "diff" }, { testCommand: "pnpm test" }])("rejects %o for a provider that would ignore it", async (extra) => {
    await expect(createDefaultGateway(new FakeRunner()).execute({ providerId: "github-actions", allowExternal: true, repositoryPath: REPO, parameters: { workflow: "v.yml", ref: "main" }, ...extra }))
      .rejects.toThrow(/does not support/);
  });
});

describe("provider readiness", () => {
  it.each([
    ["circleci", "docker info"],
    ["expo", "eas whoami"],
    ["revyl", "revyl auth status"]
  ])("reports %s unavailable when `%s` fails", async (id, failing) => {
    const runner = new FakeRunner((command) => command.startsWith(failing) ? { exitCode: 1 } : {});
    expect((await createDefaultGateway(runner).providers()).find((item) => item.id === id)?.available).toBe(false);
  });

  it("does not pass application or ambient credentials to provider processes", async () => {
    const names = ["SUBQ_API_KEY", "CAUSEHOUND_MODEL_API_KEY", "CAUSEHOUND_WEBHOOK_SECRET", "CAUSEHOUND_SESSION_SECRET", "CAUSEHOUND_CMK", "CAUSEHOUND_POSTGRES_URL", "GITHUB_APP_PRIVATE_KEY", "SLACK_SIGNING_SECRET", "GITLAB_TOKEN", "AWS_SECRET_ACCESS_KEY", "CUSTOM_PASSWORD"];
    const previous = names.map((name) => process.env[name]);
    names.forEach((name) => { process.env[name] = "sentinel-value"; });
    try {
      const result = await nodeCommandRunner.run("/usr/bin/env", [], { cwd: process.cwd() });
      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain("PATH=");
      expect(result.stdout).not.toContain("sentinel-value");
      const explicit = await nodeCommandRunner.run("/usr/bin/env", [], { cwd: process.cwd(), env: { NODE_ENV: "test", EXPLICIT_PROVIDER_VALUE: "visible-to-provider" } });
      expect(explicit.stdout).toContain("EXPLICIT_PROVIDER_VALUE=visible-to-provider");
    } finally {
      names.forEach((name, index) => { if (previous[index] === undefined) delete process.env[name]; else process.env[name] = previous[index]; });
    }
  });
});

describe("evidence redaction", () => {
  const secret = "hunter2-correct-horse";

  it("passes CircleCI env values to the job but keeps them out of evidence", async () => {
    const runner = new FakeRunner((command) => command.startsWith("circleci local") ? { stdout: `connected with ${secret}`, stderr: `retry ${secret}` } : {});
    const evidence = await createDefaultGateway(runner).execute({ providerId: "circleci", repositoryPath: REPO, parameters: { job: "test", env: { DB_PASS: secret, RETRIES: "1" } } });
    expect(runner.calls).toContain(`circleci local execute test -e DB_PASS=${secret} -e RETRIES=1`);
    expect(evidence.steps[0].command).toEqual(["circleci", "local", "execute", "test", "-e", "DB_PASS=[REDACTED]", "-e", "RETRIES=[REDACTED]"]);
    expect(JSON.stringify(evidence)).not.toContain(secret);
    expect(evidence.steps[0].stdout).toBe("connected with [REDACTED]");
  });

  it("redacts recognizable credentials that a provider prints", async () => {
    const token = `ghp_${"a1".repeat(18)}`;
    const runner = new FakeRunner((command) => command.startsWith("eas workflow:run") ? { stdout: `using ${token}` } : {});
    const evidence = await createDefaultGateway(runner).execute({ providerId: "expo", allowExternal: true, repositoryPath: REPO, parameters: { workflowFile: "v.yml" } });
    expect(evidence.steps[0].stdout).toBe("using [REDACTED]");
  });
});

describe("GitHub Actions run identity", () => {
  const request = { providerId: "github-actions", allowExternal: true, repositoryPath: REPO, parameters: { workflow: "v.yml", ref: "main", inputs: { note: "@/etc/hosts" } } };

  it("watches the run it triggered, not the newest run, and sends inputs literally", async () => {
    const runner = new FakeRunner((command) => {
      if (command.startsWith("gh workflow run")) return { stdout: "https://github.com/o/r/actions/runs/777\n" };
      if (command.startsWith("gh run list")) return { stdout: JSON.stringify([{ databaseId: 999 }]) };
      return {};
    });
    const evidence = await createDefaultGateway(runner).execute(request);
    expect(evidence.metadata.runId).toBe("777");
    expect(runner.calls).toContain("gh workflow run v.yml --ref main --raw-field note=@/etc/hosts");
  });

  it("fails closed when the triggered run cannot be identified", async () => {
    const runner = new FakeRunner((command) => command.startsWith("gh run list") ? { stdout: JSON.stringify([{ databaseId: 999 }]) } : {});
    const evidence = await createDefaultGateway(runner).execute(request);
    expect(evidence.status).toBe("infrastructure-error");
    expect(runner.calls.some((call) => call.startsWith("gh run watch"))).toBe(false);
  });
});

describe("red/green evidence", () => {
  const oci = (exits: number[], parameters = {}) => {
    let runs = 0;
    const runner = new FakeRunner((command) => / run --rm /.test(command) ? { exitCode: exits[runs++] } : {});
    return { runner, run: async () => createDefaultGateway(runner).execute({ providerId: "oci", repositoryPath: REPO, patch: await fs.readFile(PATCH_FILE, "utf8"), testCommand: "pnpm test", parameters }) };
  };

  it.each([124, 125, 126, 127])("does not count container exit %i as a red test", async (exitCode) => {
    expect((await oci([exitCode, 0]).run()).status).toBe("infrastructure-error");
  });

  it("removes its containers by name", async () => {
    const { runner, run } = oci([1, 0]);
    expect((await run()).status).toBe("verified");
    const started = runner.calls.filter((call) => / run --rm /.test(call)).map((call) => /--name (\S+)/.exec(call)?.[1]);
    expect(started.every(Boolean)).toBe(true);
    for (const name of started) expect(runner.calls).toContain(`docker rm -f ${name}`);
  });

  it.each([
    [{ exitCode: 1, stderr: "permission denied" }, "failed"],
    [{ exitCode: 1, stderr: "Error: No such container: causehound-x" }, "confirmed"],
    [{ exitCode: 0 }, "confirmed"]
  ])("reports container removal %o as cleanup %s", async (removal, cleanup) => {
    const runner = new FakeRunner((command) => command.startsWith("docker rm") ? removal : {});
    const evidence = await createDefaultGateway(runner).execute({ providerId: "oci", repositoryPath: REPO, testCommand: "true" });
    expect(evidence.cleanup).toBe(cleanup);
  });

  it("falls back to podman when docker is down and rejects other runtimes", async () => {
    const runner = new FakeRunner((command) => command.startsWith("docker") ? { exitCode: 1 } : {});
    await createDefaultGateway(runner).execute({ providerId: "oci", repositoryPath: REPO, testCommand: "true" });
    expect(runner.calls.some((call) => call.startsWith("podman run"))).toBe(true);
    await expect(oci([1, 0], { runtime: "/bin/evil" }).run()).rejects.toThrow(/runtime/);
  });

  it("applies the patch when the environment lives inside another Git repository", async () => {
    const parent = path.resolve(".causehound");
    await fs.mkdir(parent, { recursive: true });
    const root = await fs.mkdtemp(path.join(parent, "nested-"));
    tempDirs.push(root);
    const record = await new TestEnvironmentManager(root).redGreen({
      repositoryPath: REPO,
      patch: await fs.readFile(PATCH_FILE, "utf8"),
      testCommand: "grep -q 'userCache.delete' src/services/user-service.ts"
    });
    expect(record.evidence.map((item) => item.exitCode)).toEqual([1, 0]);
    expect(record.status).toBe("verified");
  });

  it("does not verify a local repair when the test command never ran", async () => {
    const manager = new TestEnvironmentManager(await environmentRoot());
    const marker = "command-that-does-not-exist";
    const record = await manager.redGreen({
      repositoryPath: REPO,
      patch: await fs.readFile(PATCH_FILE, "utf8"),
      testCommand: `if [ -f .ran ]; then exit 0; fi; touch .ran; ${marker}`
    });
    expect(record.evidence[0].exitCode).toBe(127);
    expect(record.status).toBe("failed");
  });

  it("records a failed environment when the patch does not apply", async () => {
    const manager = new TestEnvironmentManager(await environmentRoot());
    const patch = "--- a/src/missing.ts\n+++ b/src/missing.ts\n@@ -1 +1 @@\n-old\n+new\n";
    await expect(manager.redGreen({ repositoryPath: REPO, patch, testCommand: "exit 1" })).rejects.toThrow(/Patch does not apply/);
    expect((await manager.list()).map((item) => item.status)).toEqual(["failed"]);
  });
});
