import { promises as fs } from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { IncidentAnalysis } from "@/lib/contracts";
import { redactSecrets } from "@/lib/ingestion/redact";
import { textSimilarity } from "@/lib/benchmark/scoring";
import { sha256 } from "@/lib/hash";
import { PostgresCoordination } from "@/lib/persistence/postgres-coordination";
import { authSettings, storageSettings } from "@/lib/runtime/settings";
import { acquireFileLock } from "@/lib/persistence/file-lock";

const EntrySchema = z.object({
  id: z.string(),
  tenant: z.string(),
  rememberedAt: z.string(),
  caseId: z.string().nullable(),
  title: z.string(),
  rootCausePath: z.string(),
  summary: z.string(),
  bugReport: z.string().optional().default(""),
  evidencePaths: z.array(z.string()),
  vector: z.record(z.string(), z.number())
});
const FileSchema = z.object({ version: z.literal(1), entries: z.array(EntrySchema) });
export type CausalMemoryEntry = z.infer<typeof EntrySchema>;
export type CausalMemoryMatch = CausalMemoryEntry & { score: number };
const MAX_ENTRIES_PER_TENANT = 2_000;

export class CausalMemory {
  private readonly file: string;
  private readonly preferPostgres: boolean;

  constructor(file?: string) {
    const settings = storageSettings();
    this.file = file ?? settings.memoryFile;
    this.preferPostgres = Boolean(settings.postgresUrl) && !file && !settings.memoryFileOverride;
  }

  async remember(analysis: IncidentAnalysis, tenant = authSettings().tenant): Promise<CausalMemoryEntry> {
    const id = sha256([tenant, analysis.caseId ?? analysis.id, analysis.provenance.responseHash, analysis.rootCause.filePath].join(":")).slice(0, 24);
    const entry: CausalMemoryEntry = {
      id,
      tenant,
      rememberedAt: new Date().toISOString(),
      caseId: analysis.caseId ? redactSecrets(analysis.caseId).content : null,
      title: redactSecrets(analysis.title).content,
      rootCausePath: redactSecrets(analysis.rootCause.filePath).content,
      summary: redactSecrets(analysis.summary).content,
      bugReport: redactSecrets(analysis.bugReport).content,
      evidencePaths: [...new Set(analysis.evidence.map((item) => redactSecrets(item.filePath).content))],
      vector: vector(redactSecrets([analysis.title, analysis.summary, analysis.rootCause.title, analysis.rootCause.explanation, analysis.bugReport, ...analysis.evidence.map((item) => item.claim)].join(" ")).content)
    };
    const postgres = await this.postgres();
    if (postgres) {
      await postgres.putCausalMemory({ id, tenant, rememberedAt: entry.rememberedAt, document: entry });
      return entry;
    }
    const release = await this.lock();
    try {
      const data = await this.load();
      const merged = new Map(data.entries.map((item) => [item.id, item]));
      merged.set(entry.id, entry);
      const byTenant = new Map<string, CausalMemoryEntry[]>();
      for (const item of merged.values()) {
        const list = byTenant.get(item.tenant) ?? [];
        list.push(item);
        byTenant.set(item.tenant, list);
      }
      data.entries = [...byTenant.values()].flatMap((items) =>
        items
          .sort((left, right) => right.rememberedAt.localeCompare(left.rememberedAt) || left.id.localeCompare(right.id))
          .slice(0, MAX_ENTRIES_PER_TENANT)
      );
      await this.save(data);
    } finally {
      await release();
    }
    return entry;
  }

  async search(input: { tenant: string; query: string; limit?: number }): Promise<CausalMemoryMatch[]> {
    return (await this.tenantEntries(input.tenant))
      .map((entry) => ({ ...entry, score: textSimilarity(input.query, storedIncidentText(entry)) }))
      .filter((entry) => entry.score > 0)
      .sort((left, right) => right.score - left.score || right.rememberedAt.localeCompare(left.rememberedAt))
      .slice(0, Math.max(1, Math.min(50, input.limit ?? 8)));
  }

  async list(tenant: string): Promise<CausalMemoryEntry[]> {
    return (await this.tenantEntries(tenant)).sort((left, right) => right.rememberedAt.localeCompare(left.rememberedAt));
  }

  async deleteTenant(tenant: string): Promise<number> {
    const postgres = await this.postgres();
    if (postgres) return postgres.deleteCausalMemory(tenant);
    const release = await this.lock();
    try {
      const data = await this.load();
      const remaining = data.entries.filter((entry) => entry.tenant !== tenant);
      const removed = data.entries.length - remaining.length;
      if (removed > 0) await this.save({ ...data, entries: remaining });
      return removed;
    } finally {
      await release();
    }
  }

  private async load(): Promise<z.infer<typeof FileSchema>> {
    try {
      return FileSchema.parse(JSON.parse(await fs.readFile(this.file, "utf8")));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return { version: 1, entries: [] };
      throw error;
    }
  }

  private async save(data: z.infer<typeof FileSchema>): Promise<void> {
    await fs.mkdir(path.dirname(this.file), { recursive: true, mode: 0o700 });
    const temp = `${this.file}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(temp, `${JSON.stringify(FileSchema.parse(data), null, 2)}\n`, { mode: 0o600 });
    await fs.rename(temp, this.file);
  }

  private async tenantEntries(tenant: string): Promise<CausalMemoryEntry[]> {
    const postgres = await this.postgres();
    if (postgres) return (await postgres.listCausalMemory(tenant)).map((row) => EntrySchema.parse(row.document));
    return (await this.load()).entries.filter((entry) => entry.tenant === tenant);
  }

  private async postgres(): Promise<PostgresCoordination | null> {
    if (!this.preferPostgres) return null;
    const coordination = await PostgresCoordination.fromEnvironment();
    if (coordination) await coordination.migrate(storageSettings().postgresUrl!);
    return coordination;
  }

  private async lock(): Promise<() => Promise<void>> {
    const target = `${this.file}.lock`;
    return acquireFileLock(target);
  }
}

export function storedIncidentText(entry: Pick<CausalMemoryEntry, "title" | "summary" | "bugReport" | "rootCausePath">): string {
  return [entry.title, entry.summary, entry.bugReport ?? "", entry.rootCausePath].join(" ");
}

function vector(text: string): Record<string, number> {
  const stop = new Set(["the", "and", "that", "this", "with", "from", "when", "then", "into", "have", "for", "but", "not", "are", "was", "were", "its", "our", "their"]);
  const values: Record<string, number> = {};
  for (const token of text.toLowerCase().match(/[a-z][a-z0-9_.-]{2,}/g) ?? []) {
    if (!stop.has(token)) values[token] = (values[token] ?? 0) + 1;
  }
  return values;
}
