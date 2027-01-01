import { execFile } from "node:child_process";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";

const execute = promisify(execFile);
const root = process.cwd();

async function cli(args: string[], env: NodeJS.ProcessEnv = process.env) {
  return execute(process.execPath, ["--import", "tsx", "scripts/cli.ts", ...args], {
    cwd: root,
    env: { ...env, CAUSEHOUND_ROOT: root },
    timeout: 30_000
  });
}

describe("huse onboard", () => {
  it("prints a local scan and the SDLC next steps", async () => {
    const { stdout } = await cli(["onboard", "--repo", "benchmarks/RC-02-cache-invalidation/repo"]);
    expect(stdout).toContain("Causehound SDLC onboarding");
    expect(stdout).toContain("[ready] Repository");
    expect(stdout).toContain("pnpm cli investigate");
    expect(stdout).toContain("examples/github/causehound-investigate.yml");
    expect(stdout).not.toContain("SUBQ_API_KEY=");
  }, 30_000);

  it("writes the sample workflow and refuses to overwrite it", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "causehound-workflow-"));
    const destination = path.join(directory, "causehound-investigate.yml");
    await cli(["onboard", "--repo", "benchmarks/RC-02-cache-invalidation/repo", "--write-workflow", destination]);
    const written = await readFile(destination, "utf8");
    expect(written).toContain("workflow_dispatch");
    expect(written).toContain("never publishes");
    await expect(cli(["onboard", "--write-workflow", destination])).rejects.toThrow(/already exists/);
    await writeFile(destination, "stale\n");
    await cli(["onboard", "--repo", "benchmarks/RC-02-cache-invalidation/repo", "--write-workflow", destination, "--force"]);
    expect(await readFile(destination, "utf8")).toContain("Causehound investigate");
  }, 30_000);
});
