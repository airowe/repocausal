import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const execute = promisify(execFile);
const tempDirs: string[] = [];
afterEach(async () => { await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))); });

describe("huse patch export", () => {
  it("writes the proposed unified diff from an incident analysis JSON", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-patch-export-"));
    tempDirs.push(root);
    const out = path.join(root, "fix.patch");
    const result = await execute(process.execPath, ["--import", "tsx", "scripts/cli.ts", "patch", "export", "data/demo/RC-02.json", "--out", out], { cwd: process.cwd(), timeout: 30_000 });
    expect(result.stdout).toContain("Wrote patch");
    const expected = JSON.parse(await fs.readFile("data/demo/RC-02.json", "utf8")).patch.diff;
    expect(await fs.readFile(out, "utf8")).toBe(expected.endsWith("\n") ? expected : `${expected}\n`);
    expect((await fs.stat(out)).mode & 0o777).toBe(0o600);
  }, 30_000);

  it("rejects an incident without a proposed patch", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-patch-export-empty-"));
    tempDirs.push(root);
    const incident = JSON.parse(await fs.readFile("data/demo/RC-02.json", "utf8"));
    incident.patch.diff = "";
    const input = path.join(root, "empty.json");
    await fs.writeFile(input, JSON.stringify(incident));
    await expect(execute(process.execPath, ["--import", "tsx", "scripts/cli.ts", "patch", "export", input, "--out", path.join(root, "fix.patch")], { cwd: process.cwd(), timeout: 30_000 }))
      .rejects.toMatchObject({ stderr: expect.stringContaining("no proposed patch to export") });
  }, 30_000);
});
