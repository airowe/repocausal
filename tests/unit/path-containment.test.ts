import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { isPathInside, resolveContainedPath } from "@/lib/security/path-containment";

const tempDirs: string[] = [];
afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe("path containment", () => {
  it("recognizes lexical containment without rejecting dot-prefixed names", () => {
    expect(isPathInside("/repo", "/repo")).toBe(true);
    expect(isPathInside("/repo", "/repo/src/a.ts")).toBe(true);
    expect(isPathInside("/repo", "/repo/..hidden")).toBe(true);
    expect(isPathInside("/repo", "/repo/..")).toBe(false);
    expect(isPathInside("/repo", "/repo2/a.ts")).toBe(false);
    expect(isPathInside("/repo", "/etc/passwd")).toBe(false);
    expect(isPathInside("/repo", "/repo/../outside")).toBe(false);
  });

  it("resolves existing paths inside the root and rejects traversal and symlink escapes", async () => {
    const base = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-containment-"));
    tempDirs.push(base);
    const root = path.join(base, "repo");
    const outside = path.join(base, "outside.txt");
    await fs.mkdir(path.join(root, "src"), { recursive: true });
    await fs.writeFile(path.join(root, "src", "file.ts"), "export const value = 1;\n");
    await fs.writeFile(outside, "secret\n");
    await fs.symlink(path.join(root, "src", "file.ts"), path.join(root, "inside-link.ts"));
    await fs.symlink(outside, path.join(root, "outside-link.txt"));

    expect(await resolveContainedPath(root, "src/file.ts")).toBe(await fs.realpath(path.join(root, "src", "file.ts")));
    expect(await resolveContainedPath(root, "inside-link.ts")).toBe(await fs.realpath(path.join(root, "src", "file.ts")));
    await expect(resolveContainedPath(root, "../outside.txt")).rejects.toThrow("Path is outside CAUSEHOUND_ROOT");
    await expect(resolveContainedPath(root, outside)).rejects.toThrow("Path is outside CAUSEHOUND_ROOT");
    await expect(resolveContainedPath(root, "outside-link.txt")).rejects.toThrow("Path is outside CAUSEHOUND_ROOT");
    await expect(resolveContainedPath(root, "outside-link.txt", "Debug artifact path")).rejects.toThrow("Debug artifact path is outside CAUSEHOUND_ROOT");
  });
});
