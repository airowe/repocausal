import { promises as fs } from "node:fs";
import path from "node:path";
import type { DirectoryReport, IncidentAnalysis, ModelAnalysis, ModelDirectoryReport, Usage } from "@/lib/contracts";
import { PostgresCoordination } from "./postgres-coordination";
import { runtimeConfig } from "@/lib/runtime/config";

export interface CachedAnalysisRecord {
  cacheKey: string;
  createdAt: string;
  tenant?: string;
  model: string;
  promptVersion: string;
  schemaVersion: string;
  responseHash: string;
  modelAnalysisHash?: string;
  modelDirectoryReportHash?: string;
  latencyMs: number;
  usage: Usage;
  modelAnalysis?: ModelAnalysis;
  incident?: IncidentAnalysis | null;
  modelDirectoryReport?: ModelDirectoryReport;
  directoryReport?: DirectoryReport | null;
}

export interface AnalysisCache {
  get(key: string): Promise<CachedAnalysisRecord | null>;
  set(record: CachedAnalysisRecord): Promise<void>;
  list(): Promise<CachedAnalysisRecord[]>;
  exportTenant(tenant: string): Promise<CachedAnalysisRecord[]>;
  deleteTenant(tenant: string): Promise<number>;
}

export function analysisBelongsToTenant(record: Pick<CachedAnalysisRecord, "tenant">, tenant: string): boolean {
  const owner = record.tenant?.trim();
  return owner ? owner === tenant : tenant === "default";
}

export class FileAnalysisCache implements AnalysisCache {
  constructor(private readonly root = path.join(process.cwd(), ".causehound", "cache", "analyses")) {}

  async get(key: string): Promise<CachedAnalysisRecord | null> {
    try {
      const content = await fs.readFile(this.pathFor(key), "utf8");
      const parsed = JSON.parse(content) as CachedAnalysisRecord;
      return parsed.cacheKey === key ? parsed : null;
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  }

  async set(record: CachedAnalysisRecord): Promise<void> {
    await fs.mkdir(this.root, { recursive: true });
    const target = this.pathFor(record.cacheKey);
    const temp = `${target}.${process.pid}.tmp`;
    await fs.writeFile(temp, `${JSON.stringify(record, null, 2)}\n`, { mode: 0o600 });
    await fs.rename(temp, target);
  }

  async exportTenant(tenant: string): Promise<CachedAnalysisRecord[]> {
    return (await this.list()).filter((record) => record.tenant === tenant);
  }

  async deleteTenant(tenant: string): Promise<number> {
    const records = await this.exportTenant(tenant);
    for (const record of records) await fs.rm(this.pathFor(record.cacheKey), { force: true });
    return records.length;
  }

  async list(): Promise<CachedAnalysisRecord[]> {
    try {
      const entries = await fs.readdir(this.root);
      const records: CachedAnalysisRecord[] = [];
      for (const entry of entries.filter((name) => name.endsWith(".json"))) {
        const content = await fs.readFile(path.join(this.root, entry), "utf8");
        records.push(JSON.parse(content) as CachedAnalysisRecord);
      }
      return records.sort((left, right) => right.createdAt.localeCompare(left.createdAt));
    } catch (error) {
      if (isNotFound(error)) return [];
      throw error;
    }
  }

  private pathFor(key: string): string {
    assertCacheKey(key);
    return path.join(this.root, `${key}.json`);
  }
}

export class PostgresAnalysisCache implements AnalysisCache {
  constructor(private readonly coordination: PostgresCoordination) {}

  async get(key: string): Promise<CachedAnalysisRecord | null> {
    assertCacheKey(key);
    const record = await this.coordination.getAnalysisCache(key) as CachedAnalysisRecord | null;
    return record?.cacheKey === key ? record : null;
  }

  async set(record: CachedAnalysisRecord): Promise<void> {
    assertCacheKey(record.cacheKey);
    await this.coordination.putAnalysisCache(record.cacheKey, record.createdAt, record);
  }

  async list(): Promise<CachedAnalysisRecord[]> {
    return (await this.coordination.listAnalysisCache() as CachedAnalysisRecord[]).sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  }

  async exportTenant(tenant: string): Promise<CachedAnalysisRecord[]> {
    return await this.coordination.exportAnalysisCacheTenant(tenant) as CachedAnalysisRecord[];
  }

  async deleteTenant(tenant: string): Promise<number> {
    return this.coordination.deleteAnalysisCacheTenant(tenant);
  }
}

export async function getAnalysisCache(): Promise<AnalysisCache> {
  const config = runtimeConfig();
  if (!config.postgresUrl || config.analysisCacheDir) return new FileAnalysisCache(config.analysisCacheDir ?? undefined);
  const coordination = await PostgresCoordination.fromEnvironment();
  if (!coordination) return new FileAnalysisCache();
  await coordination.migrate(config.postgresUrl);
  return new PostgresAnalysisCache(coordination);
}

export async function writeJsonFile(target: string, value: unknown): Promise<void> {
  await fs.mkdir(path.dirname(target), { recursive: true });
  const temp = `${target}.${process.pid}.tmp`;
  await fs.writeFile(temp, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  await fs.rename(temp, target);
}

export async function readJsonFile<T>(target: string): Promise<T> {
  return JSON.parse(await fs.readFile(target, "utf8")) as T;
}

function isNotFound(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && "code" in error && (error as { code?: string }).code === "ENOENT");
}

function assertCacheKey(key: string): void {
  if (!/^[a-f0-9]{64}$/.test(key)) throw new Error("Invalid analysis cache key");
}
