import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { FileRateLimiter } from "@/lib/http/rate-limit";

const tempDirs: string[] = [];
afterEach(async () => { await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))); });

describe("file rate limiter", () => {
  it("enforces a window atomically and resets after expiry", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "repocausal-rate-"));
    tempDirs.push(root);
    let now = 1_000;
    const limiter = new FileRateLimiter(root, () => now);
    expect(await limiter.check("webhook:ip", 2, 100)).toMatchObject({ allowed: true, remaining: 1 });
    expect(await limiter.check("webhook:ip", 2, 100)).toMatchObject({ allowed: true, remaining: 0 });
    expect(await limiter.check("webhook:ip", 2, 100)).toMatchObject({ allowed: false, remaining: 0 });
    now += 101;
    expect(await limiter.check("webhook:ip", 2, 100)).toMatchObject({ allowed: true, remaining: 1 });
    expect((await fs.stat(path.join(root, (await fs.readdir(root)).find((name) => name.endsWith('.json'))!))).mode & 0o777).toBe(0o600);
  });
});
