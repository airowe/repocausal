import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { authorizedDebugPath } from "@/lib/mobile/debug-paths";

const tempDirs: string[] = [];
afterEach(async () => { await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))); });

describe("authorized debug paths", () => {
  it("accepts an existing file inside the root and rejects traversal", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "repocausal-debug-path-"));
    tempDirs.push(root);
    await fs.writeFile(path.join(root, "symbols.txt"), "symbols");
    expect(await authorizedDebugPath("symbols.txt", root)).toBe(await fs.realpath(path.join(root, "symbols.txt")));
    await expect(authorizedDebugPath("../outside.txt", root)).rejects.toThrow("outside");
  });
  it("fails closed when no debug root is configured", async () => {
    const previousDebug = process.env.REPOCAUSAL_DEBUG_ROOT;
    const previousRoot = process.env.REPOCAUSAL_ROOT;
    delete process.env.REPOCAUSAL_DEBUG_ROOT;
    delete process.env.REPOCAUSAL_ROOT;
    try {
      await expect(authorizedDebugPath("symbols.txt")).rejects.toThrow("is required");
    } finally {
      if (previousDebug === undefined) delete process.env.REPOCAUSAL_DEBUG_ROOT; else process.env.REPOCAUSAL_DEBUG_ROOT = previousDebug;
      if (previousRoot === undefined) delete process.env.REPOCAUSAL_ROOT; else process.env.REPOCAUSAL_ROOT = previousRoot;
    }
  });
});
