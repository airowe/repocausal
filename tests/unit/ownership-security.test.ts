import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { collectOwnership } from "@/lib/ownership/ownership";

const tempDirs: string[] = [];
afterEach(async () => { await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))); });

describe("ownership command isolation", () => {
  it("does not pass application secrets to Git and disables textconv for blame", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-ownership-security-"));
    tempDirs.push(root);
    const repo = path.join(root, "repo");
    const bin = path.join(root, "bin");
    const capture = path.join(root, "env.txt");
    const calls = path.join(root, "calls.txt");
    await fs.mkdir(repo);
    await fs.mkdir(bin);
    await fs.writeFile(path.join(repo, "file.ts"), "export const value = 1;\n");
    await fs.writeFile(path.join(bin, "git"), `#!/bin/sh
printf '%s\\n' "$*" >> '${calls}'
env > '${capture}'
repo=""
while [ "$#" -gt 0 ]; do
  case "$1" in
    -c) shift 2 ;;
    -C) repo="$2"; shift 2 ;;
    rev-parse) printf '%s\\n' "$repo"; exit 0 ;;
    blame) exit 0 ;;
    *) shift ;;
  esac
done
exit 0
`, { mode: 0o755 });
    const previousPath = process.env.PATH;
    const previousKey = process.env.SUBQ_API_KEY;
    process.env.PATH = `${bin}:${previousPath ?? ""}`;
    process.env.SUBQ_API_KEY = "sentinel-secret";
    try {
      const result = await collectOwnership({ repositoryPath: repo, filePath: "file.ts", startLine: 1, endLine: 1 });
      expect(result.commits).toEqual([]);
      const captured = await fs.readFile(capture, "utf8");
      expect(captured).not.toContain("SUBQ_API_KEY=");
      expect(captured).not.toContain("sentinel-secret");
      expect(await fs.readFile(calls, "utf8")).toContain("blame --no-textconv --line-porcelain");
    } finally {
      if (previousPath === undefined) delete process.env.PATH; else process.env.PATH = previousPath;
      if (previousKey === undefined) delete process.env.SUBQ_API_KEY; else process.env.SUBQ_API_KEY = previousKey;
    }
  });
});
