import { describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { createDefaultGateway } from "@/lib/execution/adapters";
import { expectExecutionEvidence, expectProviderDescriptor } from "../contracts/provider-contract";
import type { CommandResult, CommandRunner } from "@/lib/execution/types";

class FakeRunner implements CommandRunner {
  calls: Array<{ executable: string; args: string[] }> = [];
  constructor(private readonly handler: (executable: string, args: string[], call: number) => Partial<CommandResult> = () => ({})) {}
  async run(executable: string, args: string[]): Promise<CommandResult> {
    this.calls.push({ executable, args });
    const value = this.handler(executable, args, this.calls.length);
    return { exitCode: value.exitCode ?? 0, stdout: value.stdout ?? "", stderr: value.stderr ?? "", durationMs: value.durationMs ?? 5 };
  }
}

describe("execution gateway", () => {
  it("lists grounded providers and fail-closed device clouds", async () => {
    const runner = new FakeRunner((executable) => executable === "docker" || executable === "podman" ? { exitCode: 1 } : {});
    const providers = await createDefaultGateway(runner).providers();
    for (const provider of providers) expectProviderDescriptor(provider);
    expect(providers.find((item) => item.id === "local")?.available).toBe(true);
    expect(providers.find((item) => item.id === "revyl")?.available).toBe(true);
    expect(providers.find((item) => item.id === "expo")?.available).toBe(true);
    expect(providers.find((item) => item.id === "circleci")?.available).toBe(false);
    expect(providers.find((item) => item.id === "oci")?.available).toBe(false);
    expect(providers.find((item) => item.id === "shipyard")?.available).toBe(false);
    expect(providers.find((item) => item.id === "e2e-testing-army")?.available).toBe(false);
  });

  it("routes a mobile capability to Revyl and records its typed CLI command", async () => {
    const runner = new FakeRunner((executable) => executable === "revyl" ? { stdout: '{"run":"ok"}' } : {});
    const evidence = await createDefaultGateway(runner).execute({
      repositoryPath: process.cwd(),
      allowExternal: true,
      requiredCapabilities: ["ios-simulator"],
      parameters: { testName: "checkout-crash", build: true, deviceModel: "iPhone 16", osVersion: "iOS 18.5" }
    });
    expectExecutionEvidence(evidence, "revyl");
    expect(evidence.status).toBe("completed");
    expect(runner.calls.at(-1)?.args).toEqual(["test", "run", "checkout-crash", "--json", "--build", "--device-model", "iPhone 16", "--os-version", "iOS 18.5"]);
  });

  it("collects and quarantines Revyl run evidence when requested", async () => {
    const runner = new FakeRunner((executable, args) => {
      if (executable !== "revyl") return {};
      if (args[0] === "test") return { stdout: '{"task_id":"task-123"}' };
      if (args[0] === "run" && args[1] === "logs") return { stdout: '{"logs":"device log"}' };
      if (args[0] === "run" && args[1] === "summary") return { stdout: '{"summary":"passed"}' };
      return {};
    });
    const quarantineDir = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-revyl-"));
    try {
      const evidence = await createDefaultGateway(runner).execute({
        providerId: "revyl",
        repositoryPath: process.cwd(),
        allowExternal: true,
        parameters: { testName: "checkout-crash", collectRunEvidence: true, quarantineDir }
      });
      expectExecutionEvidence(evidence, "revyl");
      expect(evidence.metadata.taskId).toBe("task-123");
      expect(evidence.steps.filter((step) => step.phase === "artifact")).toHaveLength(2);
      expect(evidence.artifacts).toHaveLength(2);
      expect(await fs.readdir(quarantineDir)).toHaveLength(2);
    } finally {
      await fs.rm(quarantineDir, { recursive: true, force: true });
    }
  });

  it("uses a secure OCI command and verifies red to green", async () => {
    const patch = await fs.readFile("benchmarks/RC-02-cache-invalidation/fix.patch", "utf8");
    let dockerRuns = 0;
    const runner = new FakeRunner((executable, args) => {
      if (executable === "docker" && args[0] === "info") return { exitCode: 0 };
      if (executable === "docker" && args[0] === "run") {
        dockerRuns += 1;
        return { exitCode: dockerRuns === 1 ? 1 : 0, stdout: dockerRuns === 1 ? "red" : "green" };
      }
      if (executable === "git" && args[0] === "apply") return { exitCode: 0 };
      return {};
    });
    const evidence = await createDefaultGateway(runner).execute({
      providerId: "oci",
      repositoryPath: "benchmarks/RC-02-cache-invalidation/repo",
      patch,
      testCommand: "pnpm test",
      parameters: { image: "node:24-bookworm-slim" }
    });
    expectExecutionEvidence(evidence, "oci");
    expect(evidence.status).toBe("verified");
    expect(evidence.cleanup).toBe("confirmed");
    const dockerCall = runner.calls.find((call) => call.executable === "docker" && call.args[0] === "run");
    expect(dockerCall?.args).toContain("--network=none");
    expect(dockerCall?.args).toContain("--cap-drop=ALL");
    expect(dockerCall?.args).toContain("--security-opt=no-new-privileges");
    expect(dockerCall?.args).toContain("--memory=2g");
  });

  it("triggers and observes a GitHub Actions workflow", async () => {
    const runner = new FakeRunner((executable, args) => {
      if (executable === "gh" && args[0] === "auth") return { exitCode: 0 };
      if (executable === "gh" && args[0] === "workflow") return { stdout: "https://github.com/example/repo/actions/runs/123" };
      if (executable === "gh" && args[0] === "run" && args[1] === "view" && args.includes("--json")) return { stdout: JSON.stringify({ artifacts: [{ name: "test-report", archive_download_url: "https://example.com/artifact.zip", digest: "sha256:abc" }] }) };
      if (executable === "gh" && args[0] === "run" && args[1] === "view") return { stdout: "test log" };
      return {};
    });
    const evidence = await createDefaultGateway(runner).execute({
      providerId: "github-actions",
      allowExternal: true,
      repositoryPath: process.cwd(),
      parameters: { workflow: "verify.yml", ref: "main", inputs: { case: "RC-02" } }
    });
    expectExecutionEvidence(evidence, "github-actions");
    expect(evidence.status).toBe("completed");
    expect(evidence.metadata.runId).toBe("123");
    expect(evidence.artifacts).toContainEqual({ name: "test-report", path: null, url: "https://example.com/artifact.zip", digest: "sha256:abc" });
    expect(runner.calls.some((call) => call.args.join(" ") === "workflow run verify.yml --ref main --raw-field case=RC-02")).toBe(true);
    expect(runner.calls.some((call) => call.args.join(" ") === "run watch 123 --exit-status")).toBe(true);
  });

  it("builds Expo workflow arguments without a shell", async () => {
    const runner = new FakeRunner((executable) => executable === "eas" ? { stdout: "{}" } : {});
    const evidence = await createDefaultGateway(runner).execute({
      providerId: "expo",
      allowExternal: true,
      repositoryPath: process.cwd(),
      parameters: { workflowFile: ".eas/workflows/verify.yml", ref: "main", inputs: { case: "RC-02" } }
    });
    expectExecutionEvidence(evidence, "expo");
    expect(evidence.status).toBe("completed");
    expect(runner.calls.at(-1)?.args).toEqual(["workflow:run", ".eas/workflows/verify.yml", "--non-interactive", "--wait", "--json", "--ref", "main", "-F", "case=RC-02"]);
  });

  it("hands an Expo simulator build to the local emulator without a shell", async () => {
    const runner = new FakeRunner((executable) => executable === "eas" ? { stdout: "launched" } : {});
    const evidence = await createDefaultGateway(runner).execute({
      providerId: "expo-simulator",
      repositoryPath: process.cwd(),
      parameters: { platform: "ios", buildId: "build-123", simulator: "iPhone 16", profile: "preview" }
    });
    expectExecutionEvidence(evidence, "expo-simulator");
    expect(evidence.status).toBe("completed");
    expect(runner.calls.at(-1)?.args).toEqual(["build:run", "-p", "ios", "--id", "build-123", "--simulator", "iPhone 16", "--profile", "preview"]);
  });

  it("returns capability-unavailable instead of pretending Shipyard ran", async () => {
    const evidence = await createDefaultGateway(new FakeRunner()).execute({ providerId: "shipyard", repositoryPath: process.cwd() });
    expectExecutionEvidence(evidence, "shipyard");
    expect(evidence.status).toBe("capability-unavailable");
    expect(evidence.steps[0].stderr).toContain("No Shipyard CLI");
  });
});

describe("provider allowlists", () => {
  it("rejects an explicitly disallowed provider and restricts capability routing", async () => {
    const runner = new FakeRunner();
    const gateway = createDefaultGateway(runner);
    await expect(gateway.execute({ providerId: "revyl", allowedProviderIds: ["local"], repositoryPath: process.cwd(), allowExternal: true, parameters: { testName: "x" } })).rejects.toThrow("not allowed");
    const routed = await gateway.execute({ allowedProviderIds: ["revyl"], requiredCapabilities: ["ios-simulator"], repositoryPath: process.cwd(), allowExternal: true, parameters: { testName: "x" } });
    expect(routed.provider.id).toBe("revyl");
  });
});
