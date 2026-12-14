import { promises as fs } from "node:fs";
import path from "node:path";
import type { IncidentAnalysis, ModelAnalysis, Usage } from "@/lib/contracts";

export interface CachedAnalysisRecord {
  cacheKey: string;
  createdAt: string;
  model: string;
  promptVersion: string;
  schemaVersion: string;
  responseHash: string;
  latencyMs: number;
  usage: Usage;
  modelAnalysis: ModelAnalysis;
  incident: IncidentAnalysis | null;
}

export class FileAnalysisCache {
  constructor(private readonly root = path.join(process.cwd(), ".repocausal", "cache", "analyses")) {}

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
    if (!/^[a-f0-9]{64}$/.test(key)) throw new Error("Invalid analysis cache key");
    return path.join(this.root, `${key}.json`);
  }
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
