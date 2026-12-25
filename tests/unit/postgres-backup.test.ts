import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { backupPostgres, restorePostgres } from "@/lib/db/postgres-backup";
import type { CommandResult, CommandRunner } from "@/lib/execution/types";

const tempDirs: string[] = [];
afterEach(async () => { await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))); });

class BackupRunner implements CommandRunner {
  calls: Array<{ executable: string; args: string[]; env?: Record<string, string | undefined> }> = [];
  async run(executable: string, args: string[], options: { cwd: string; env?: Record<string, string | undefined> }): Promise<CommandResult> {
    this.calls.push({ executable, args, env: options.env });
    if (executable === "pg_dump") await fs.writeFile(args[args.indexOf("--file") + 1], "custom-archive");
    return { exitCode: 0, stdout: "", stderr: "", durationMs: 1 };
  }
}

describe("PostgreSQL backup and restore", () => {
  it("writes a private checksummed archive without exposing the connection URL", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-backup-"));
    tempDirs.push(root);
    const runner = new BackupRunner();
    const output = path.join(root, "causehound.dump");
    const result = await backupPostgres({ connectionString: "postgres://admin:super-secret@db.example:5433/causehound?sslmode=require", outputPath: output, runner, now: () => 1_700_000_000_000 });
    expect(result).toMatchObject({ path: output, bytes: 14, createdAt: "2023-11-14T22:13:20.000Z" });
    expect((await fs.stat(output)).mode & 0o777).toBe(0o600);
    expect(JSON.stringify(await fs.readFile(result.metadataPath, "utf8"))).not.toContain("super-secret");
    const call = runner.calls[0];
    expect(call.args).toContain("--format=custom");
    expect(call.args.join(" ")).not.toContain("super-secret");
    expect(call.env).toMatchObject({ PGHOST: "db.example", PGPORT: "5433", PGUSER: "admin", PGDATABASE: "causehound", PGPASSWORD: "super-secret", PGSSLMODE: "require" });
  });

  it("requires the exact target database and rejects a tampered archive", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-backup-"));
    tempDirs.push(root);
    const runner = new BackupRunner();
    const output = path.join(root, "causehound.dump");
    await backupPostgres({ connectionString: "postgres://admin:secret@db.example/causehound", outputPath: output, runner });
    await expect(restorePostgres({ backupPath: output, connectionString: "postgres://admin:secret@db.example/causehound", confirmDatabase: "other", runner })).rejects.toThrow("exactly match");
    expect(runner.calls.filter((call) => call.executable === "pg_restore")).toHaveLength(0);
    const restored = await restorePostgres({ backupPath: output, connectionString: "postgres://admin:secret@db.example/causehound", confirmDatabase: "causehound", runner });
    expect(restored).toMatchObject({ restored: true, bytes: 14 });
    const restore = runner.calls.find((call) => call.executable === "pg_restore")!;
    expect(restore.args).toContain("--exit-on-error");
    expect(restore.args).toContain("--single-transaction");
    expect(restore.args.join(" ")).not.toContain("secret");
    await fs.writeFile(output, "tampered");
    await expect(restorePostgres({ backupPath: output, connectionString: "postgres://admin:secret@db.example/causehound", confirmDatabase: "causehound", runner })).rejects.toThrow("checksum");
  });
});
