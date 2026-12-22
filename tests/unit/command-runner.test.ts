import { describe, expect, it } from "vitest";
import { nodeCommandRunner } from "@/lib/execution/runner";

describe("node command runner", () => {
  it("captures stdout, stderr and a successful exit", async () => {
    const result = await nodeCommandRunner.run(process.execPath, ["-e", "process.stdout.write('out'); process.stderr.write('err');"], { cwd: process.cwd() });
    expect(result).toMatchObject({ exitCode: 0, stdout: "out", stderr: "err" });
  });

  it("returns the timeout exit code when a child is killed", async () => {
    const result = await nodeCommandRunner.run(process.execPath, ["-e", "setTimeout(() => {}, 1000)"], { cwd: process.cwd(), timeoutMs: 50 });
    expect(result.exitCode).toBe(124);
  });

  it("returns a spawn failure without throwing", async () => {
    const result = await nodeCommandRunner.run("causehound-command-that-does-not-exist", [], { cwd: process.cwd() });
    expect(result.exitCode).toBe(127);
    expect(result.stderr.length).toBeGreaterThan(0);
  });
});
