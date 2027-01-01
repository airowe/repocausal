import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";

const execute = promisify(execFile);

describe("huse CLI help", () => {
  it("describes the core investigation commands", async () => {
    const { stdout } = await execute(process.execPath, ["--import", "tsx", "scripts/cli.ts", "--help"], {
      cwd: process.cwd(),
      timeout: 30_000
    });
    const help = stdout.replace(/\s+/g, " ");
    expect(help).toContain("Scan a repository and print its deterministic context receipt");
    expect(help).toContain("Analyze a repository and write or print an incident analysis");
    expect(help).toContain("Apply a patch in a disposable checkout and verify reviewed benchmark snapshots");
    expect(help).toContain("Resolve blame owners, CODEOWNERS matches and rollback candidates");
    expect(help).toContain("Check local readiness and print the next SDLC commands for a developer, team or company");
    expect(help).toContain("Run scan, analysis, review, optional patch export and optional trusted red/green verification");
    expect(help).toContain("Extract and inspect proposed repair diffs");
  }, 30_000);

  it("describes the Huse run, worker and approve commands", async () => {
    const { stdout } = await execute(process.execPath, ["--import", "tsx", "scripts/cli.ts", "huse", "--help"], {
      cwd: process.cwd(),
      timeout: 30_000
    });
    const help = stdout.replace(/\s+/g, " ");
    expect(help).toContain("Start and advance a Huse investigation for an incident");
    expect(help).toContain("Run the durable Huse worker loop");
    expect(help).toContain("Approve a Huse job waiting at the publication gate");
  }, 30_000);
});
