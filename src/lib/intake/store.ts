import { promises as fs } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { sha256, stableStringify } from "@/lib/hash";
import { StoredIncidentSchema, type IncidentSignal, type IncidentSource, type IncidentStatus, type StoredIncident } from "./types";
import { DataCipher } from "@/lib/security/data-cipher";
import { incidentIdForDedupeKey, legacyIncidentDedupeKey, tenantIncidentDedupeKey } from "./identity";
import { acquireFileLock } from "@/lib/persistence/file-lock";
import { mapLimit } from "@/lib/concurrency";
import { storageSettings } from "@/lib/runtime/settings";


const LIST_CONCURRENCY = 32;

export interface IncidentCount {
  tenant: string;
  status: IncidentStatus;
  source: IncidentSource;
  count: number;
}

export interface RetentionDeletionRecord {
  incidentId: string;
  tenant: string | null;
  source: string | null;
  lastSeenAt: string | null;
  deletedAt: string;
  reason: string;
}

interface IncidentIndexEntry {
  id: string;
  tenant: string;
  status: IncidentStatus;
  source: IncidentSource;
  mergedInto: string | null;
  lastSeenAt: string;
  title: string;
  statusHistory: StoredIncident["statusHistory"];
}

export interface AuditIncidentSummary {
  id: string;
  tenant: string;
  title: string;
  source: IncidentSource;
  statusHistory: StoredIncident["statusHistory"];
}

// Per-process metadata cache for the file store, rebuilt from files whenever directory membership changes.
const incidentIndexCaches = new Map<string, Map<string, IncidentIndexEntry>>();

function indexEntry(incident: StoredIncident): IncidentIndexEntry {
  return {
    id: incident.id,
    tenant: incident.tenant,
    status: incident.status,
    source: incident.source,
    mergedInto: incident.mergedInto,
    lastSeenAt: incident.lastSeenAt,
    title: incident.title,
    statusHistory: incident.statusHistory
  };
}

export interface TenantArchiveSummary {
  id: string;
  archivedAt: string;
  documentCount: number;
}

export interface TenantDeletionResult {
  deleted: number;
  archivePath: string | null;
}

export interface TenantRestoreResult {
  restored: number;
  skipped: number;
}

export interface IncidentStore {
  ingest(signal: IncidentSignal, rawPayload: unknown, tenant?: string): Promise<StoredIncident>;
  list(limit?: number, options?: { includeMerged?: boolean; tenant?: string; offset?: number }): Promise<StoredIncident[]>;
  count(options?: { includeMerged?: boolean; tenant?: string }): Promise<number>;
  counts(): Promise<IncidentCount[]>;
  listAuditIncidents(options?: { tenant?: string; limit?: number }): Promise<AuditIncidentSummary[]>;
  get(id: string, tenant?: string): Promise<StoredIncident | null>;
  updateStatus(id: string, status: IncidentStatus, actor: string, tenant?: string): Promise<StoredIncident | null>;
  merge(sourceId: string, targetId: string, actor: string, tenant?: string): Promise<StoredIncident | null>;
  prune(retentionDays: number, tenant?: string): Promise<number>;
  listRetentionDeletions(tenant?: string): Promise<RetentionDeletionRecord[]>;
  pruneTenantArchives(retentionDays: number, tenant?: string): Promise<number>;
  exportTenant(tenant: string): Promise<StoredIncident[]>;
  deleteTenant(tenant: string, actor: string): Promise<TenantDeletionResult>;
  listTenantArchives(tenant: string): Promise<TenantArchiveSummary[]>;
  getTenantArchive(id: string, tenant: string): Promise<unknown | null>;
  restoreTenantArchive(id: string, tenant: string, actor: string): Promise<TenantRestoreResult | null>;
  split(id: string, eventIds: string[], actor: string, tenant?: string): Promise<StoredIncident | null>;
  updateSeverity(id: string, severity: StoredIncident["severity"], actor: string, tenant?: string): Promise<StoredIncident | null>;
  updateTags(id: string, tags: Record<string, string>, remove: string[], actor: string, tenant?: string): Promise<StoredIncident | null>;
  assign(id: string, assignee: string | null, actor: string, tenant?: string): Promise<StoredIncident | null>;
  acknowledge(id: string, actor: string, tenant?: string, assignee?: string | null): Promise<StoredIncident | null>;
  escalate(id: string, target: string, reason: string | null, actor: string, tenant?: string): Promise<StoredIncident | null>;
  addNote(id: string, body: string, actor: string, tenant?: string): Promise<StoredIncident | null>;
  rotateEncryption(tenant?: string): Promise<number>;
}

import {
  acknowledgeIncident,
  addIncidentNote,
  applySignalToIncident,
  assignIncident,
  buildTriage,
  createIncidentFromSignal,
  escalateIncident,
  mergeIncidents,
  splitIncidentEvents,
  transitionIncidentStatus,
  updateIncidentSeverity,
  updateIncidentTags,
  validateIncidentTags
} from "./incident-operations";

export * from "./incident-operations";

export class IncidentInbox implements IncidentStore {
  private readonly cipher: DataCipher | null;
  constructor(
    private readonly root = storageSettings().inboxDir,
    cipher: DataCipher | null = DataCipher.fromEnvironment()
  ) {
    this.cipher = cipher;
  }

  async ingest(signal: IncidentSignal, rawPayload: unknown, tenant = "default"): Promise<StoredIncident> {
    const incidentsDir = path.join(this.root, "incidents");
    await fs.mkdir(incidentsDir, { recursive: true, mode: 0o700 });
    const rawPayloadHash = sha256(stableStringify(rawPayload));
    const legacyDedupeKey = legacyIncidentDedupeKey(signal);
    const tenantDedupeKey = tenantIncidentDedupeKey(signal, tenant);
    const tenantId = incidentIdForDedupeKey(tenantDedupeKey);
    const scopedExisting = await readIncident(path.join(incidentsDir, `${tenantId}.json`), this.cipher);
    const legacy = scopedExisting ? null : await readIncident(path.join(incidentsDir, `${incidentIdForDedupeKey(legacyDedupeKey)}.json`), this.cipher);
    const compatibleLegacy = legacy?.tenant === tenant ? legacy : null;
    let existingMatch = scopedExisting ?? compatibleLegacy;
    const seen = new Set<string>();
    while (existingMatch?.mergedInto && seen.size < 8 && !seen.has(existingMatch.id)) {
      seen.add(existingMatch.id);
      const target = await readIncident(path.join(incidentsDir, `${existingMatch.mergedInto}.json`), this.cipher);
      if (!target || target.tenant !== tenant) break;
      existingMatch = target;
    }
    const dedupeKey = existingMatch?.dedupeKey ?? tenantDedupeKey;
    const id = existingMatch?.id ?? tenantId;
    const file = path.join(incidentsDir, `${id}.json`);
    const release = await acquireFileLock(`${file}.lock`);
    try {
      const now = new Date().toISOString();
      const existing = await readIncident(file, this.cipher);
      const event = { id: sha256(`${rawPayloadHash}:${now}:${signal.externalId}`).slice(0, 16), at: now, rawPayloadHash, externalId: signal.externalId };
      const triage = buildTriage(signal);
      const stored: StoredIncident = existing
        ? applySignalToIncident(existing, signal, { rawPayloadHash, event, triage, now })
        : createIncidentFromSignal(signal, { id, tenant, dedupeKey, rawPayloadHash, event, triage, now });
      await writePrivateJson(file, StoredIncidentSchema.parse(stored), this.cipher);
      this.updateIndex(stored);
      return stored;
    } finally {
      await release();
    }
  }

  async list(limit = 200, options: { includeMerged?: boolean; tenant?: string; offset?: number } = {}): Promise<StoredIncident[]> {
    const incidentsDir = path.join(this.root, "incidents");
    const names = (await fs.readdir(incidentsDir).catch(() => [] as string[])).filter((item) => /^[a-f0-9]{16}\.json$/.test(item));
    if (names.length === 0) return [];
    const index = await this.loadIndex(incidentsDir, names);
    const offset = Math.max(0, Math.floor(options.offset ?? 0));
    const candidates = [...index.values()]
      .filter((entry) => (options.includeMerged || !entry.mergedInto) && (!options.tenant || entry.tenant === options.tenant))
      .sort((left, right) => right.lastSeenAt.localeCompare(left.lastSeenAt) || left.id.localeCompare(right.id))
      .slice(offset, offset + limit);
    const loaded = await mapLimit(candidates, LIST_CONCURRENCY, (entry) => readIncident(path.join(incidentsDir, `${entry.id}.json`), this.cipher));
    return loaded
      .filter((incident): incident is StoredIncident =>
        incident !== null && (options.includeMerged || !incident.mergedInto) && (!options.tenant || incident.tenant === options.tenant))
      .sort((left, right) => right.lastSeenAt.localeCompare(left.lastSeenAt) || left.id.localeCompare(right.id))
      .slice(0, limit);
  }

  async count(options: { includeMerged?: boolean; tenant?: string } = {}): Promise<number> {
    const incidentsDir = path.join(this.root, "incidents");
    const names = (await fs.readdir(incidentsDir).catch(() => [] as string[])).filter((item) => /^[a-f0-9]{16}\.json$/.test(item));
    if (names.length === 0) return 0;
    const index = await this.loadIndex(incidentsDir, names);
    let total = 0;
    for (const entry of index.values()) {
      if ((options.includeMerged || !entry.mergedInto) && (!options.tenant || entry.tenant === options.tenant)) total += 1;
    }
    return total;
  }

  async counts(): Promise<IncidentCount[]> {
    const incidentsDir = path.join(this.root, "incidents");
    const names = (await fs.readdir(incidentsDir).catch(() => [] as string[])).filter((item) => /^[a-f0-9]{16}\.json$/.test(item));
    if (names.length === 0) return [];
    const index = await this.loadIndex(incidentsDir, names);
    const totals = new Map<string, IncidentCount>();
    for (const entry of index.values()) {
      const key = `${entry.tenant}\0${entry.status}\0${entry.source}`;
      const current = totals.get(key);
      if (current) current.count += 1;
      else totals.set(key, { tenant: entry.tenant, status: entry.status, source: entry.source, count: 1 });
    }
    return [...totals.values()];
  }

  async listAuditIncidents(options: { tenant?: string; limit?: number } = {}): Promise<AuditIncidentSummary[]> {
    const incidentsDir = path.join(this.root, "incidents");
    const names = (await fs.readdir(incidentsDir).catch(() => [] as string[])).filter((item) => /^[a-f0-9]{16}\.json$/.test(item));
    if (names.length === 0) return [];
    const index = await this.loadIndex(incidentsDir, names);
    const limit = Math.max(1, Math.floor(options.limit ?? 10_000));
    return [...index.values()]
      .filter((entry) => !options.tenant || entry.tenant === options.tenant)
      .slice(0, limit)
      .map((entry) => ({
        id: entry.id,
        tenant: entry.tenant,
        title: entry.title,
        source: entry.source,
        statusHistory: entry.statusHistory
      }));
  }

  private cacheKey(): string {
    return path.resolve(this.root);
  }

  private updateIndex(incident: StoredIncident): void {
    incidentIndexCaches.get(this.cacheKey())?.set(incident.id, indexEntry(incident));
  }

  private removeFromIndex(id: string): void {
    incidentIndexCaches.get(this.cacheKey())?.delete(id);
  }

  private async loadIndex(incidentsDir: string, names: string[]): Promise<Map<string, IncidentIndexEntry>> {
    const key = this.cacheKey();
    const existing = incidentIndexCaches.get(key);
    if (existing) {
      const currentIds = new Set(names.map((name) => name.slice(0, -5)));
      for (const id of [...existing.keys()]) {
        if (!currentIds.has(id)) existing.delete(id);
      }
      const missing = [...currentIds].filter((id) => !existing.has(id));
      if (missing.length > 0) {
        const loaded = await mapLimit(missing, LIST_CONCURRENCY, (id) => readIncident(path.join(incidentsDir, `${id}.json`), this.cipher));
        for (const incident of loaded) {
          if (incident) existing.set(incident.id, indexEntry(incident));
        }
      }
      if ([...currentIds].every((id) => existing.has(id))) return existing;
    }
    const loaded = await mapLimit(names, LIST_CONCURRENCY, (name) => readIncident(path.join(incidentsDir, name), this.cipher));
    const built = new Map<string, IncidentIndexEntry>();
    for (const incident of loaded) {
      if (incident) built.set(incident.id, indexEntry(incident));
    }
    incidentIndexCaches.set(key, built);
    return built;
  }

  async get(id: string, tenant?: string): Promise<StoredIncident | null> {
    if (!/^[a-f0-9]{16}$/.test(id)) return null;
    const incident = await readIncident(path.join(this.root, "incidents", `${id}.json`), this.cipher);
    return incident && (!tenant || incident.tenant === tenant) ? incident : null;
  }

  async updateStatus(id: string, status: IncidentStatus, actor: string, tenant?: string): Promise<StoredIncident | null> {
    if (!/^[a-f0-9]{16}$/.test(id)) return null;
    const file = path.join(this.root, "incidents", `${id}.json`);
    const release = await acquireFileLock(`${file}.lock`);
    try {
      const incident = await readIncident(file, this.cipher);
      if (!incident || (tenant && incident.tenant !== tenant)) return null;
      const next = transitionIncidentStatus(incident, status, actor);
      await writePrivateJson(file, StoredIncidentSchema.parse(next), this.cipher);
      this.updateIndex(next);
      return next;
    } finally {
      await release();
    }
  }

  async merge(sourceId: string, targetId: string, actor: string, tenant?: string): Promise<StoredIncident | null> {
    if (sourceId === targetId || !/^[a-f0-9]{16}$/.test(sourceId) || !/^[a-f0-9]{16}$/.test(targetId)) return null;
    const files = [path.join(this.root, "incidents", `${sourceId}.json`), path.join(this.root, "incidents", `${targetId}.json`)].sort();
    const releases: Array<() => Promise<void>> = [];
    try {
      for (const file of files) releases.push(await acquireFileLock(`${file}.lock`));
      const source = await readIncident(files.find((file) => file.includes(sourceId))!, this.cipher);
      const target = await readIncident(files.find((file) => file.includes(targetId))!, this.cipher);
      if (!source || !target || source.mergedInto || (tenant && (source.tenant !== tenant || target.tenant !== tenant))) return null;
      const { target: nextTarget, source: nextSource } = mergeIncidents(target, source, actor);
      await writePrivateJson(files.find((file) => file.includes(targetId))!, StoredIncidentSchema.parse(nextTarget), this.cipher);
      await writePrivateJson(files.find((file) => file.includes(sourceId))!, StoredIncidentSchema.parse(nextSource), this.cipher);
      this.updateIndex(nextTarget);
      this.updateIndex(nextSource);
      return nextTarget;
    } finally {
      for (const release of releases.reverse()) await release();
    }
  }

  async split(id: string, eventIds: string[], actor: string, tenant?: string): Promise<StoredIncident | null> {
    if (!/^[a-f0-9]{16}$/.test(id) || eventIds.length === 0) return null;
    const file = path.join(this.root, "incidents", `${id}.json`);
    const release = await acquireFileLock(`${file}.lock`);
    try {
      const source = await readIncident(file, this.cipher);
      if (!source || (tenant && source.tenant !== tenant)) return null;
      const result = splitIncidentEvents(source, eventIds, actor);
      if (!result) return null;
      const targetFile = path.join(this.root, "incidents", `${result.detached.id}.json`);
      if (await readIncident(targetFile, this.cipher)) return null;
      await writePrivateJson(file, StoredIncidentSchema.parse(result.source), this.cipher);
      await writePrivateJson(targetFile, StoredIncidentSchema.parse(result.detached), this.cipher);
      this.updateIndex(result.source);
      this.updateIndex(result.detached);
      return result.detached;
    } finally {
      await release();
    }
  }

  async updateSeverity(id: string, severity: StoredIncident["severity"], actor: string, tenant?: string): Promise<StoredIncident | null> {
    return this.mutateIncident(id, tenant, (incident) => updateIncidentSeverity(incident, severity, actor));
  }

  async updateTags(id: string, tags: Record<string, string>, remove: string[], actor: string, tenant?: string): Promise<StoredIncident | null> {
    validateIncidentTags(tags);
    return this.mutateIncident(id, tenant, (incident) => updateIncidentTags(incident, tags, remove, actor));
  }

  async assign(id: string, assignee: string | null, actor: string, tenant?: string): Promise<StoredIncident | null> {
    return this.mutateIncident(id, tenant, (incident) => assignIncident(incident, assignee, actor));
  }

  async acknowledge(id: string, actor: string, tenant?: string, assignee?: string | null): Promise<StoredIncident | null> {
    return this.mutateIncident(id, tenant, (incident) => acknowledgeIncident(incident, actor, assignee));
  }

  async escalate(id: string, target: string, reason: string | null, actor: string, tenant?: string): Promise<StoredIncident | null> {
    return this.mutateIncident(id, tenant, (incident) => escalateIncident(incident, target, reason, actor));
  }

  async addNote(id: string, body: string, actor: string, tenant?: string): Promise<StoredIncident | null> {
    if (!body.trim() || body.trim().length > 8_000) throw new Error("Note must be between 1 and 8000 characters");
    return this.mutateIncident(id, tenant, (incident) => addIncidentNote(incident, body, actor));
  }

  private async mutateIncident(id: string, tenant: string | undefined, change: (incident: StoredIncident) => StoredIncident): Promise<StoredIncident | null> {
    if (!/^[a-f0-9]{16}$/.test(id)) return null;
    const file = path.join(this.root, "incidents", `${id}.json`);
    const release = await acquireFileLock(`${file}.lock`);
    try {
      const incident = await readIncident(file, this.cipher);
      if (!incident || (tenant && incident.tenant !== tenant)) return null;
      const next = change(incident);
      await writePrivateJson(file, StoredIncidentSchema.parse(next), this.cipher);
      this.updateIndex(next);
      return next;
    } finally {
      await release();
    }
  }

  async pruneTenantArchives(retentionDays: number, tenant?: string): Promise<number> {
    if (!Number.isFinite(retentionDays) || retentionDays < 1) throw new Error("Retention must be at least one day");
    const dir = path.join(this.root, "tenant-archives");
    const cutoff = Date.now() - retentionDays * 86_400_000;
    let removed = 0;
    for (const name of await fs.readdir(dir).catch(() => [] as string[])) {
      if (!name.endsWith(".json")) continue;
      try {
        const bundle = await this.readArchive(path.join(dir, name));
        if (tenant && bundle.tenant !== tenant) continue;
        if (Date.parse(bundle.exportedAt ?? "") >= cutoff) continue;
        await fs.rm(path.join(dir, name), { force: true });
        const audit = path.join(this.root, "audit", "archive-deletions.jsonl");
        await fs.mkdir(path.dirname(audit), { recursive: true, mode: 0o700 });
        await fs.appendFile(audit, `${JSON.stringify({ archive: name, tenant: bundle.tenant ?? null, exportedAt: bundle.exportedAt ?? null, deletedAt: new Date().toISOString(), reason: `retention:${retentionDays}d` })}
`, { mode: 0o600 });
        removed += 1;
      } catch { /* skip malformed archive */ }
    }
    return removed;
  }

  async exportTenant(tenant: string): Promise<StoredIncident[]> {
    return this.listAll({ includeMerged: true, tenant });
  }

  async deleteTenant(tenant: string, actor: string): Promise<{ deleted: number; archivePath: string | null }> {
    const incidents = await this.exportTenant(tenant);
    if (incidents.length === 0) return { deleted: 0, archivePath: null };
    const archiveDir = path.join(this.root, "tenant-archives");
    await fs.mkdir(archiveDir, { recursive: true, mode: 0o700 });
    const archivePath = path.join(archiveDir, `${tenant.replace(/[^a-zA-Z0-9._-]/g, "_")}-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
    await this.writeArchive(archivePath, { tenant, exportedAt: new Date().toISOString(), incidents });
    for (const incident of incidents) {
      await fs.rm(path.join(this.root, "incidents", `${incident.id}.json`), { force: true });
      this.removeFromIndex(incident.id);
    }
    const auditFile = path.join(this.root, "audit", "tenant-deletions.jsonl");
    await fs.mkdir(path.dirname(auditFile), { recursive: true, mode: 0o700 });
    await fs.appendFile(auditFile, `${JSON.stringify({ tenant, actor, deleted: incidents.length, archivePath, deletedAt: new Date().toISOString() })}\n`, { mode: 0o600 });
    return { deleted: incidents.length, archivePath };
  }

  async rotateEncryption(tenant?: string): Promise<number> {
    if (!this.cipher) throw new Error("Customer-managed key is not configured");
    const incidents = await this.listAll({ includeMerged: true, tenant });
    let rotated = 0;
    for (const incident of incidents) {
      const file = path.join(this.root, "incidents", `${incident.id}.json`);
      const release = await acquireFileLock(`${file}.lock`);
      try {
        const current = await readIncident(file, this.cipher);
        if (!current || (tenant && current.tenant !== tenant)) continue;
        await writePrivateJson(file, StoredIncidentSchema.parse(current), this.cipher);
        rotated += 1;
      } finally {
        await release();
      }
    }
    const archiveDir = path.join(this.root, "tenant-archives");
    for (const name of await fs.readdir(archiveDir).catch(() => [] as string[])) {
      if (!name.endsWith(".json")) continue;
      const target = path.join(archiveDir, name);
      const release = await acquireFileLock(`${target}.lock`);
      try {
        const bundle = await this.readArchive(target);
        if (tenant && bundle.tenant !== tenant) continue;
        if (!bundle.tenant || !bundle.exportedAt || !Array.isArray(bundle.incidents)) continue;
        await this.writeArchive(target, { tenant: bundle.tenant, exportedAt: bundle.exportedAt, incidents: bundle.incidents.map((incident) => StoredIncidentSchema.parse(incident)) });
        rotated += 1;
      } finally {
        await release();
      }
    }
    return rotated;
  }

  private async listAll(options: { includeMerged?: boolean; tenant?: string }): Promise<StoredIncident[]> {
    const total = await this.count(options);
    return total ? this.list(total, options) : [];
  }

  async listTenantArchives(tenant: string): Promise<TenantArchiveSummary[]> {
    const dir = path.join(this.root, "tenant-archives");
    const prefix = `${tenant.replace(/[^a-zA-Z0-9._-]/g, "_")}-`;
    const names = await fs.readdir(dir).catch(() => [] as string[]);
    const archives: TenantArchiveSummary[] = [];
    for (const name of names.filter((item) => item.startsWith(prefix) && item.endsWith(".json"))) {
      try {
        const bundle = await this.readArchive(path.join(dir, name));
        if (bundle.tenant === tenant) archives.push({ id: name, archivedAt: bundle.exportedAt ?? "", documentCount: bundle.incidents?.length ?? 0 });
      } catch { /* skip malformed archive */ }
    }
    return archives.sort((left, right) => right.archivedAt.localeCompare(left.archivedAt));
  }

  async getTenantArchive(id: string, tenant: string): Promise<unknown | null> {
    if (!/^[A-Za-z0-9._-]+\.json$/.test(id)) return null;
    try {
      const bundle = await this.readArchive(path.join(this.root, "tenant-archives", id));
      return bundle.tenant === tenant ? bundle : null;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }

  async restoreTenantArchive(id: string, tenant: string, actor: string): Promise<{ restored: number; skipped: number } | null> {
    const bundle = await this.getTenantArchive(id, tenant) as { tenant?: string; incidents?: unknown[] } | null;
    if (!bundle || bundle.tenant !== tenant || !Array.isArray(bundle.incidents)) return null;
    let restored = 0;
    let skipped = 0;
    for (const value of bundle.incidents) {
      const incident = StoredIncidentSchema.parse(value);
      if (incident.tenant !== tenant) { skipped += 1; continue; }
      const file = path.join(this.root, "incidents", `${incident.id}.json`);
      if (await readIncident(file, this.cipher)) { skipped += 1; continue; }
      await writePrivateJson(file, incident, this.cipher);
      this.updateIndex(incident);
      restored += 1;
    }
    const audit = path.join(this.root, "audit", "tenant-restorations.jsonl");
    await fs.mkdir(path.dirname(audit), { recursive: true, mode: 0o700 });
    await fs.appendFile(audit, `${JSON.stringify({ tenant, actor, archive: id, restored, skipped, restoredAt: new Date().toISOString() })}
`, { mode: 0o600 });
    return { restored, skipped };
  }

  async prune(retentionDays: number, tenant?: string): Promise<number> {
    if (!Number.isFinite(retentionDays) || retentionDays < 1) throw new Error("Retention must be at least one day");
    const incidentsDir = path.join(this.root, "incidents");
    const auditFile = path.join(this.root, "audit", "deletions.jsonl");
    const cutoff = Date.now() - retentionDays * 86_400_000;
    const names = (await fs.readdir(incidentsDir).catch(() => [] as string[])).filter((name) => /^[a-f0-9]{16}\.json$/.test(name));
    const scanned = await mapLimit(names, LIST_CONCURRENCY, async (name) => {
      const file = path.join(incidentsDir, name);
      const incident = await readIncident(file, this.cipher);
      return incident && (!tenant || incident.tenant === tenant) && Date.parse(incident.lastSeenAt) < cutoff ? { file, incident } : null;
    });
    let removed = 0;
    for (const candidate of scanned) {
      if (!candidate) continue;
      const release = await acquireFileLock(`${candidate.file}.lock`);
      try {
        const incident = await readIncident(candidate.file, this.cipher);
        if (!incident || (tenant && incident.tenant !== tenant) || Date.parse(incident.lastSeenAt) >= cutoff) continue;
        await fs.mkdir(path.dirname(auditFile), { recursive: true, mode: 0o700 });
        await fs.appendFile(auditFile, `${JSON.stringify({
          id: incident.id,
          tenant: incident.tenant,
          source: incident.source,
          lastSeenAt: incident.lastSeenAt,
          deletedAt: new Date().toISOString(),
          reason: `retention:${retentionDays}d`
        })}
`, { mode: 0o600 });
        await fs.rm(candidate.file, { force: true });
        this.removeFromIndex(incident.id);
        removed += 1;
      } finally {
        await release();
      }
    }
    return removed;
  }

  async listRetentionDeletions(tenant?: string): Promise<RetentionDeletionRecord[]> {
    const file = path.join(this.root, "audit", "deletions.jsonl");
    let content = "";
    try {
      content = await fs.readFile(file, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
    const records: RetentionDeletionRecord[] = [];
    for (const line of content.split("\n").filter(Boolean)) {
      try {
        const parsed = JSON.parse(line) as { id?: unknown; tenant?: unknown; source?: unknown; lastSeenAt?: unknown; deletedAt?: unknown; reason?: unknown };
        if (typeof parsed.id !== "string" || typeof parsed.deletedAt !== "string") continue;
        const record: RetentionDeletionRecord = {
          incidentId: parsed.id,
          tenant: typeof parsed.tenant === "string" && parsed.tenant ? parsed.tenant : null,
          source: typeof parsed.source === "string" ? parsed.source : null,
          lastSeenAt: typeof parsed.lastSeenAt === "string" ? parsed.lastSeenAt : null,
          deletedAt: parsed.deletedAt,
          reason: typeof parsed.reason === "string" ? parsed.reason : "retention"
        };
        if (!tenant || record.tenant === tenant) records.push(record);
      } catch {
        // Ignore malformed audit lines rather than treating them as trusted data.
      }
    }
    return records.sort((left, right) => right.deletedAt.localeCompare(left.deletedAt));
  }

  private async writeArchive(target: string, bundle: { tenant: string; exportedAt: string; incidents: StoredIncident[] }): Promise<void> {
    const serialized = JSON.stringify(bundle, null, 2);
    const content = this.cipher ? this.cipher.encrypt(serialized, path.basename(target)) : serialized;
    await fs.writeFile(target, `${content}\n`, { mode: 0o600 });
  }

  private async readArchive(target: string): Promise<{ tenant?: string; exportedAt?: string; incidents?: StoredIncident[] }> {
    const serialized = (await fs.readFile(target, "utf8")).trim();
    if (!DataCipher.isEncrypted(serialized)) return JSON.parse(serialized);
    if (!this.cipher) throw new Error("Encrypted tenant archive requires CAUSEHOUND_CMK");
    return JSON.parse(this.cipher.decrypt(serialized, path.basename(target)));
  }
}

async function readIncident(file: string, cipher: DataCipher | null): Promise<StoredIncident | null> {
  try {
    const serialized = await fs.readFile(file, "utf8");
    const plaintext = DataCipher.isEncrypted(serialized)
      ? cipher
        ? cipher.decrypt(serialized, path.basename(file))
        : (() => { throw new Error("Encrypted incident requires CAUSEHOUND_CMK"); })()
      : serialized;
    return StoredIncidentSchema.parse(JSON.parse(plaintext));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

async function writePrivateJson(file: string, value: unknown, cipher: DataCipher | null): Promise<void> {
  const temp = `${file}.${process.pid}.${randomUUID()}.tmp`;
  const serialized = JSON.stringify(value, null, 2);
  const content = cipher ? cipher.encrypt(serialized, path.basename(file)) : serialized;
  await fs.writeFile(temp, `${content}\n`, { mode: 0o600 });
  await fs.rename(temp, file);
}
