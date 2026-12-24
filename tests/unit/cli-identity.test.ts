import { describe, expect, it } from "vitest";
import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

const execute = promisify(execFile);

describe("Causehound CLI identity", () => {
  it("ships the Huse CLI with direct and compatibility investigation commands", async () => {
    const root = process.cwd();
    const pkg = JSON.parse(await fs.readFile(path.join(root, "package.json"), "utf8")) as { name: string; bin: Record<string, string> };
    expect(pkg.name).toBe("causehound");
    expect(pkg.bin).toEqual({ huse: "./dist/cli.js" });

    const { stdout } = await execute(process.execPath, [path.join(root, "node_modules/tsx/dist/cli.mjs"), "scripts/cli.ts", "--help"], {
      cwd: root,
      timeout: 30_000
    });
    expect(stdout).toContain("Usage: huse [options] [command]");
    expect(stdout).toMatch(/^\s+run \[options\] <incidentId>/m);
    expect(stdout).toMatch(/^\s+worker \[options\]/m);
    expect(stdout).toMatch(/^\s+approve \[options\] <incidentId>/m);
    expect(stdout.replace(/\s+/g, " ")).toContain("huse|commander Run Huse, the Causehound investigation agent");
  }, 30_000);
});
