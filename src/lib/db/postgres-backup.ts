import { createHash } from "node:crypto";
import { createReadStream, promises as fs } from "node:fs";
import path from "node:path";
import { nodeCommandRunner } from "@/lib/execution/runner";
import type { CommandRunner } from "@/lib/execution/types";

export interface PostgresBackupResult {
  path: string;
  metadataPath: string;
  checksumPath: string;
  sha256: string;
  bytes: number;
  createdAt: string;
}

export interface PostgresBackupOptions {
  connectionString: string;
  outputPath: string;
  runner?: CommandRunner;
  timeoutMs?: number;
  now?: () => number;
}

export async function backupPostgres(options: PostgresBackupOptions): Promise<PostgresBackupResult> {
  const connection = postgresConnection(options.connectionString);
  const runner = options.runner ?? nodeCommandRunner;
  const output = path.resolve(options.outputPath);
  const directory = path.dirname(output);
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  try { await fs.access(output); throw new Error(`Backup already exists: ${output}`); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  const temp = `${output}.${process.pid}.${Date.now()}.tmp`;
  try {
    const result = await runner.run("pg_dump", ["--format=custom", "--no-owner", "--no-privileges", "--file", temp], { cwd: directory, env: connection.env, timeoutMs: options.timeoutMs ?? 300_000 });
    if (result.exitCode !== 0) throw new Error(`PostgreSQL backup failed with exit code ${result.exitCode}`);
    const { digest, bytes } = await sha256File(temp);
    if (bytes === 0) throw new Error("PostgreSQL backup produced an empty archive");
    await fs.chmod(temp, 0o600);
    await fs.rename(temp, output);
    const createdAt = new Date(options.now?.() ?? Date.now()).toISOString();
    const metadataPath = `${output}.json`;
    const checksumPath = `${output}.sha256`;
    await fs.writeFile(checksumPath, `${digest}  ${path.basename(output)}\n`, { mode: 0o600 });
    await fs.writeFile(metadataPath, `${JSON.stringify({ schemaVersion: "causehound.postgres-backup.v1", createdAt, file: path.basename(output), bytes, sha256: digest, format: "pg_dump-custom" }, null, 2)}\n`, { mode: 0o600 });
    return { path: output, metadataPath, checksumPath, sha256: digest, bytes, createdAt };
  } catch (error) {
    await fs.rm(temp, { force: true }).catch(() => undefined);
    throw error;
  }
}

export async function verifyPostgresBackup(backupPath: string): Promise<{ path: string; sha256: string; bytes: number }> {
  const target = path.resolve(backupPath);
  const metadataPath = `${target}.json`;
  const checksumPath = `${target}.sha256`;
  const expected = await fs.readFile(metadataPath, "utf8")
    .then((value) => (JSON.parse(value) as { sha256?: string }).sha256)
    .catch(async () => (await fs.readFile(checksumPath, "utf8")).trim().split(/\s+/)[0]);
  if (!expected || !/^[a-f0-9]{64}$/.test(expected)) throw new Error("Backup checksum metadata is missing or invalid");
  const { digest: actual, bytes } = await sha256File(target);
  if (actual !== expected) throw new Error("Backup checksum does not match");
  return { path: target, sha256: actual, bytes };
}

export async function restorePostgres(options: { backupPath: string; connectionString: string; confirmDatabase: string; runner?: CommandRunner; timeoutMs?: number }): Promise<{ restored: true; bytes: number }> {
  const backup = await verifyPostgresBackup(options.backupPath);
  const connection = postgresConnection(options.connectionString);
  if (!connection.database || options.confirmDatabase !== connection.database) throw new Error(`Restore confirmation must exactly match target database: ${connection.database ?? "unknown"}`);
  const runner = options.runner ?? nodeCommandRunner;
  const result = await runner.run("pg_restore", ["--clean", "--if-exists", "--no-owner", "--no-privileges", "--exit-on-error", "--single-transaction", "--dbname", connection.database, backup.path], { cwd: path.dirname(backup.path), env: connection.env, timeoutMs: options.timeoutMs ?? 300_000 });
  if (result.exitCode !== 0) throw new Error(`PostgreSQL restore failed with exit code ${result.exitCode}`);
  return { restored: true, bytes: backup.bytes };
}

async function sha256File(file: string): Promise<{ digest: string; bytes: number }> {
  const hash = createHash("sha256");
  let bytes = 0;
  for await (const chunk of createReadStream(file)) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    bytes += buffer.length;
    hash.update(buffer);
  }
  return { digest: hash.digest("hex"), bytes };
}

function postgresConnection(connectionString: string): { database: string | null; env: Record<string, string | undefined> } {
  const url = new URL(connectionString);
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") throw new Error("PostgreSQL connection URL is invalid");
  const database = decodeURIComponent(url.pathname.replace(/^\//, ""));
  if (!url.hostname || !database) throw new Error("PostgreSQL connection URL requires a host and database");
  const env: Record<string, string | undefined> = {
    PGHOST: url.hostname,
    PGPORT: url.port || "5432",
    PGUSER: decodeURIComponent(url.username),
    PGDATABASE: database,
    PGCONNECT_TIMEOUT: "10"
  };
  if (url.password) env.PGPASSWORD = decodeURIComponent(url.password);
  const sslmode = url.searchParams.get("sslmode");
  if (sslmode) env.PGSSLMODE = sslmode;
  return { database, env };
}
