import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { TestEnvironmentManager } from "@/lib/environments/test-environment";

const tempDirs: string[] = [];
afterEach(async () => { await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))); });

describe("test environments", () => {
  it("creates an isolated checkout, records red/green evidence, and can be destroyed", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "repocausal-env-"));
    tempDirs.push(root);
    const manager = new TestEnvironmentManager(root);
    const patch = await fs.readFile("benchmarks/RC-02-cache-invalidation/fix.patch", "utf8");
    const record = await manager.redGreen({
      repositoryPath: "benchmarks/RC-02-cache-invalidation/repo",
      patch,
      testCommand: 'node node_modules/vitest/vitest.mjs run --config "$REPOCAUSAL_PROJECT_ROOT/vitest.benchmark.config.ts" --root . --reporter=dot',
      timeoutMs: 60_000
    });
    expect(record.status).toBe("verified");
    expect(record.evidence).toHaveLength(2);
    expect(record.evidence[0].phase).toBe("before");
    expect(record.evidence[0].passed).toBe(false);
    expect(record.evidence[1].phase).toBe("after");
    expect(record.evidence[1].passed).toBe(true);
    const metadata = path.join(root, record.id, "metadata.json");
    expect((await fs.stat(metadata)).mode & 0o777).toBe(0o600);
    expect(await manager.destroy(record.id)).toBe(true);
    expect(await manager.list()).toHaveLength(0);
  }, 60_000);
});
