import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { symbolicateFlutterStack } from "@/lib/mobile/flutter-symbolication";
import type { CommandResult, CommandRunner } from "@/lib/execution/types";

const tempDirs: string[] = [];
afterEach(async () => { await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))); });

class FakeRunner implements CommandRunner {
  calls: string[][] = [];
  constructor(private readonly result: Partial<CommandResult>) {}
  async run(_executable: string, args: string[]): Promise<CommandResult> {
    this.calls.push(args);
    return { exitCode: this.result.exitCode ?? 0, stdout: this.result.stdout ?? "", stderr: this.result.stderr ?? "", durationMs: 7 };
  }
}

describe("Flutter symbolication", () => {
  it("uses a private stack file and returns symbolized frames", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "repocausal-flutter-test-"));
    tempDirs.push(root);
    const symbols = path.join(root, "app.android-arm64.symbols");
    await fs.writeFile(symbols, "symbols");
    const runner = new FakeRunner({ stdout: "#0 Checkout.build (package:app/checkout.dart:42:7)\n#1 main (package:app/main.dart:8:3)\n" });
    const result = await symbolicateFlutterStack({ stack: "#0 0x0001 0x0002\n#1 0x0003 0x0004\n", symbolsPath: symbols, runner });
    expect(result.frames).toHaveLength(2);
    expect(result.frames[0]).toContain("checkout.dart:42");
    expect(runner.calls[0]).toEqual(["symbolize", "-i", expect.any(String), "-d", await fs.realpath(symbols)]);
  });

  it("rejects an empty stack and a failed flutter process", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "repocausal-flutter-test-"));
    tempDirs.push(root);
    const symbols = path.join(root, "symbols");
    await fs.writeFile(symbols, "symbols");
    await expect(symbolicateFlutterStack({ stack: "", symbolsPath: symbols })).rejects.toThrow("empty");
    await expect(symbolicateFlutterStack({ stack: "#0 0x1", symbolsPath: symbols, runner: new FakeRunner({ exitCode: 1, stderr: "bad symbols" }) })).rejects.toThrow("flutter symbolize failed");
  });
});
