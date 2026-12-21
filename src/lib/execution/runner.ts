import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { CommandResult, CommandRunner } from "./types";

const execute = promisify(execFile);
const SAFE_VARIABLES = new Set([
  "PATH", "HOME", "TMPDIR", "TMP", "TEMP", "SHELL", "USER", "LOGNAME", "LANG", "LANGUAGE",
  "TERM", "COLORTERM", "TZ", "CI", "NODE_ENV", "FORCE_COLOR", "NO_COLOR",
  "DOCKER_HOST", "DOCKER_CONTEXT", "CONTAINER_HOST",
  "SYSTEMROOT", "COMSPEC", "PATHEXT", "WINDIR"
]);

function providerEnvironment(extra?: Record<string, string | undefined>): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = { NODE_ENV: process.env.NODE_ENV ?? "development" };
  for (const [name, value] of Object.entries(process.env)) {
    if (value !== undefined && (SAFE_VARIABLES.has(name) || name.startsWith("LC_"))) env[name] = value;
  }
  return { ...env, ...extra };
}

export const nodeCommandRunner: CommandRunner = {
  async run(executable, args, options): Promise<CommandResult> {
    const started = Date.now();
    try {
      const result = await execute(executable, args, {
        cwd: options.cwd,
        env: providerEnvironment(options.env) as NodeJS.ProcessEnv,
        timeout: options.timeoutMs ?? 120_000,
        maxBuffer: options.maxBuffer ?? 1_000_000,
        encoding: "utf8"
      });
      return { exitCode: 0, stdout: result.stdout, stderr: result.stderr, durationMs: Date.now() - started };
    } catch (error) {
      const failure = error as { code?: number | string; stdout?: string; stderr?: string; killed?: boolean };
      return {
        exitCode: typeof failure.code === "number" ? failure.code : failure.killed ? 124 : 127,
        stdout: failure.stdout ?? "",
        stderr: failure.stderr || (error instanceof Error ? error.message : "command failed"),
        durationMs: Date.now() - started
      };
    }
  }
};
