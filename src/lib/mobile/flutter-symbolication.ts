import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { nodeCommandRunner } from "@/lib/execution/runner";
import type { CommandRunner } from "@/lib/execution/types";

export interface FlutterSymbolication {
  output: string;
  frames: string[];
  command: string[];
  durationMs: number;
}

export async function symbolicateFlutterStack(input: {
  stack: string;
  symbolsPath: string;
  runner?: CommandRunner;
}): Promise<FlutterSymbolication> {
  if (!input.stack.trim()) throw new Error("Flutter stack is empty");
  const symbols = await fs.realpath(input.symbolsPath);
  const stat = await fs.stat(symbols);
  if (!stat.isFile()) throw new Error("Flutter symbols path is not a regular file");
  const scratch = await fs.mkdtemp(path.join(os.tmpdir(), "repocausal-flutter-"));
  const stackFile = path.join(scratch, "stack.txt");
  await fs.writeFile(stackFile, input.stack, { mode: 0o600 });
  const runner = input.runner ?? nodeCommandRunner;
  const command = ["symbolize", "-i", stackFile, "-d", symbols];
  try {
    const result = await runner.run("flutter", command, { cwd: path.dirname(symbols), timeoutMs: 30_000 });
    if (result.exitCode !== 0) throw new Error(`flutter symbolize failed: ${result.stderr.slice(0, 500)}`);
    const output = result.stdout.trim();
    return { output, frames: output.split("\n").filter(Boolean), command: ["flutter", ...command], durationMs: result.durationMs };
  } finally {
    await fs.rm(scratch, { recursive: true, force: true });
  }
}
