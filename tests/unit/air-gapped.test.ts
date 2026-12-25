import { afterEach, describe, expect, it } from "vitest";
import { createDefaultGateway } from "@/lib/execution/adapters";
import { sinksFromEnvironment } from "@/lib/notifications/sinks";
import { isAirGapped } from "@/lib/runtime/policy";
import type { CommandResult, CommandRunner } from "@/lib/execution/types";

class FakeRunner implements CommandRunner {
  async run(): Promise<CommandResult> { return { exitCode: 0, stdout: "{}", stderr: "", durationMs: 1 }; }
}

const previous = process.env.CAUSEHOUND_AIR_GAPPED;
afterEach(() => { if (previous === undefined) delete process.env.CAUSEHOUND_AIR_GAPPED; else process.env.CAUSEHOUND_AIR_GAPPED = previous; });

describe("air-gapped policy", () => {
  it("disables notification sinks", () => {
    process.env.CAUSEHOUND_AIR_GAPPED = "1";
    process.env.CAUSEHOUND_SLACK_WEBHOOK_URL = "https://hooks.example/slack";
    expect(isAirGapped()).toBe(true);
    expect(sinksFromEnvironment()).toEqual([]);
    delete process.env.CAUSEHOUND_SLACK_WEBHOOK_URL;
  });

  it("rejects external providers even when external consent is supplied", async () => {
    process.env.CAUSEHOUND_AIR_GAPPED = "1";
    const evidence = await createDefaultGateway(new FakeRunner()).execute({
      providerId: "revyl",
      repositoryPath: process.cwd(),
      allowExternal: true,
      parameters: { testName: "checkout" }
    });
    expect(evidence.status).toBe("capability-unavailable");
    expect(evidence.steps[0]?.stderr).toContain("air-gapped mode");
  });
});
