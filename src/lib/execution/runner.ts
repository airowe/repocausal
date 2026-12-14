import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { CommandResult, CommandRunner } from "./types";

const execute = promisify(execFile);
const PRIVATE_VARIABLES = ["SUBQ_API_KEY", "REPOCAUSAL_WEBHOOK_SECRET"];

function providerEnvironment(extra?: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const name of PRIVATE_VARIABLES) delete env[name];
  return { ...env, ...extra };
}

export const nodeCommandRunner: CommandRunner = {
  async run(executable, args, options): Promise<CommandResult> {
    const started = Date.now();
    try {
      const result = await execute(executable, args, {
        cwd: options.cwd,
        env: providerEnvironment(options.env),
        timeout: options.timeoutMs ?? 120_000,
        maxBuffer: 1_000_000,
        encoding: "utf8"
      });
      return { exitCode: 0, stdout: result.stdout, stderr: result.stderr, durationMs: Date.now() - started };
    } catch (error) {
      const failure = error as { code?: number | string; stdout?: string; stderr?: string; killed?: boolean };
      return {
        exitCode: typeof failure.code === "number" ? failure.code : failure.killed ? 124 : 127,
        stdout: failure.stdout ?? "",
        stderr: failure.stderr ?? (error instanceof Error ? error.message : "command failed"),
        durationMs: Date.now() - started
      };
    }
  }
};
