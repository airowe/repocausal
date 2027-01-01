import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildOnboardReport, formatOnboardReport } from "@/lib/onboarding/sdlc";

async function fixtureRepo(): Promise<string> {
  const root = await mkdtemp(path.join(os.tmpdir(), "causehound-onboard-"));
  await mkdir(path.join(root, "src"));
  await writeFile(path.join(root, "src/index.ts"), "export const value = 1;\n");
  await writeFile(path.join(root, "package.json"), "{\"name\":\"fixture\"}\n");
  return root;
}

describe("SDLC onboarding", () => {
  it("scans a local repository without a model key and prints the next commands", async () => {
    const root = await fixtureRepo();
    const report = await buildOnboardReport({
      cwd: root,
      env: { CAUSEHOUND_ROOT: root },
      repositoryPath: ".",
      bugReport: "value is stale",
      testCommand: "pnpm test"
    });
    expect(report.checks.find((check) => check.id === "model-key")?.status).toBe("recommended");
    expect(report.checks.find((check) => check.id === "repository")?.status).toBe("ready");
    expect(report.receipt?.filesIncluded).toBeGreaterThan(0);
    expect(report.commands.developer[1]).toContain("--authorize");
    expect(report.commands.developer[1]).toContain("--test-command");
    const text = formatOnboardReport(report);
    expect(text).toContain("does not send repository content");
    expect(text).not.toMatch(/sk-|SUBQ_API_KEY=/);
  });

  it("blocks a repository path outside CAUSEHOUND_ROOT", async () => {
    const root = await fixtureRepo();
    const outside = await fixtureRepo();
    const report = await buildOnboardReport({
      cwd: root,
      env: { CAUSEHOUND_ROOT: root, SUBQ_API_KEY: "secret-value-must-not-appear" },
      repositoryPath: outside
    });
    expect(report.checks.find((check) => check.id === "repository")?.status).toBe("blocked");
    expect(report.checks.find((check) => check.id === "model-key")?.status).toBe("ready");
    expect(formatOnboardReport(report)).not.toContain("secret-value-must-not-appear");
    expect(report.receipt).toBeNull();
  });
});
