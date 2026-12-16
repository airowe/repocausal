import { promises as fs } from "node:fs";
import path from "node:path";
import { nodeCommandRunner } from "@/lib/execution/runner";
import type { CommandRunner } from "@/lib/execution/types";

export interface AppleSymbol {
  address: string;
  symbol: string;
  file: string | null;
  line: number | null;
}

export async function symbolicateAppleAddresses(input: {
  binaryPath: string;
  architecture: string;
  loadAddress: string;
  addresses: string[];
  runner?: CommandRunner;
}): Promise<AppleSymbol[]> {
  if (!/^(arm64|arm64e|x86_64)$/.test(input.architecture)) throw new Error("Unsupported Apple architecture");
  if (!/^0x[0-9a-f]+$/i.test(input.loadAddress)) throw new Error("Load address must be hexadecimal");
  if (input.addresses.length === 0 || input.addresses.some((address) => !/^0x[0-9a-f]+$/i.test(address))) throw new Error("Every address must be hexadecimal");
  const binary = await fs.realpath(input.binaryPath);
  const stat = await fs.stat(binary);
  if (!stat.isFile()) throw new Error("Symbol binary is not a regular file");
  const runner = input.runner ?? nodeCommandRunner;
  const result = await runner.run("atos", ["-o", binary, "-arch", input.architecture, "-l", input.loadAddress, ...input.addresses], { cwd: path.dirname(binary), timeoutMs: 30_000 });
  if (result.exitCode !== 0) throw new Error(`atos failed: ${result.stderr.slice(0, 500)}`);
  const lines = result.stdout.trim().split("\n");
  return input.addresses.map((address, index) => parseAtosLine(address, lines[index] ?? ""));
}

export function parseAtosLine(address: string, line: string): AppleSymbol {
  const source = /\(([^()]+):(\d+)\)\s*$/.exec(line);
  const moduleMatch = /\s+\(in [^)]+\)/.exec(line);
  const symbol = line
    .replace(source?.[0] ?? "", "")
    .replace(moduleMatch?.[0] ?? "", "")
    .replace(/\s+\+\s+\d+\s*$/, "")
    .trim();
  return {
    address,
    symbol: symbol || "<unknown>",
    file: source?.[1] ?? null,
    line: source?.[2] ? Number(source[2]) : null
  };
}
