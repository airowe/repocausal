import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { scanSingleFile } from "@/lib/ingestion/scan-repository";

const tempDirs: string[] = [];
afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function tempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-scan-file-"));
  tempDirs.push(dir);
  return dir;
}

describe("single-file scanning", () => {
  it("scans one regular file, categorizes it and redacts credentials", async () => {
    const dir = await tempDir();
    const target = path.join(dir, "config.ts");
    await fs.writeFile(target, 'export const apiKey = "sk-1234567890abcdefghijklmnop";\n');
    const scan = await scanSingleFile(target);
    expect(scan.name).toBe("config.ts");
    expect(scan.root).toBe(dir);
    expect(scan.files).toHaveLength(1);
    expect(scan.files[0]).toMatchObject({
      path: "config.ts",
      category: "source",
      redactions: 2
    });
    expect(scan.files[0].content).toContain("[REDACTED]");
    expect(scan.files[0].content).not.toContain("sk-1234567890abcdefghijklmnop");
    expect(scan.files[0].sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(scan.excluded).toEqual([]);
  });

  it("refuses missing paths, directories, symlinks, secret paths, binary and generated files", async () => {
    const dir = await tempDir();
    await expect(scanSingleFile(path.join(dir, "missing.ts"))).rejects.toThrow("does not exist");
    await expect(scanSingleFile(dir)).rejects.toThrow("not a regular file");

    const real = path.join(dir, "real.ts");
    await fs.writeFile(real, "export const value = 1;\n");
    const link = path.join(dir, "link.ts");
    await fs.symlink(real, link);
    await expect(scanSingleFile(link)).rejects.toThrow("symbolic link");

    const secret = path.join(dir, ".env");
    await fs.writeFile(secret, "TOKEN=1\n");
    await expect(scanSingleFile(secret)).rejects.toThrow("secret-bearing path");

    const binary = path.join(dir, "binary.ts");
    await fs.writeFile(binary, Buffer.from([0, 1, 2, 3, 4]));
    await expect(scanSingleFile(binary)).rejects.toThrow("binary or not valid UTF-8");

    const generated = path.join(dir, "generated.ts");
    await fs.writeFile(generated, "// @generated\n// do not edit\nexport const value = 1;\n");
    await expect(scanSingleFile(generated)).rejects.toThrow("generated file");

    const large = path.join(dir, "large.ts");
    await fs.writeFile(large, Buffer.alloc(1_500_001, 65));
    await expect(scanSingleFile(large)).rejects.toThrow("too large");
  });
});
