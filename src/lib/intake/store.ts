import { promises as fs } from "node:fs";
import path from "node:path";
import { sha256, stableStringify } from "@/lib/hash";
import { StoredIncidentSchema, type IncidentSignal, type IncidentStatus, type StoredIncident } from "./types";
import { DataCipher } from "@/lib/security/data-cipher";
import { incidentIdForDedupeKey, legacyIncidentDedupeKey, tenantIncidentDedupeKey } from "./identity";
import { acquireFileLock } from "@/lib/persistence/file-lock";
import { mapLimit } from "@/lib/concurrency";


const LIST_CONCURRENCY = 32;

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
  list(limit?: number, options?: { includeMerged?: boolean; tenant?: string }): Promise<StoredIncident[]>;
  get(id: string, tenant?: string): Promise<StoredIncident | null>;
  updateStatus(id: string, status: IncidentStatus, actor: string, tenant?: string): Promise<StoredIncident | null>;
  merge(sourceId: string, targetId: string, actor: string, tenant?: string): Promise<StoredIncident | null>;
  prune(retentionDays: number, tenant?: string): Promise<number>;
  pruneTenantArchives(retentionDays: number, tenant?: string): Promise<number>;
  exportTenant(tenant: string): Promise<StoredIncident[]>;
  deleteTenant(tenant: string, actor: string): Promise<TenantDeletionResult>;
  listTenantArchives(tenant: string): Promise<TenantArchiveSummary[]>;
  getTenantArchive(id: string, tenant: string): Promise<unknown | null>;
  restoreTenantArchive(id: string, tenant: string, actor: string): Promise<TenantRestoreResult | null>;
  split?(id: string, eventIds: string[], actor: string, tenant?: string): Promise<StoredIncident | null>;
  updateSeverity?(id: string, severity: StoredIncident["severity"], actor: string, tenant?: string): Promise<StoredIncident | null>;
  updateTags?(id: string, tags: Record<string, string>, remove: string[], actor: string, tenant?: string): Promise<StoredIncident | null>;
  assign?(id: string, assignee: string | null, actor: string, tenant?: string): Promise<StoredIncident | null>;
  acknowledge?(id: string, actor: string, tenant?: string, assignee?: string | null): Promise<StoredIncident | null>;
  escalate?(id: string, target: string, reason: string | null, actor: string, tenant?: string): Promise<StoredIncident | null>;
  addNote?(id: string, body: string, actor: string, tenant?: string): Promise<StoredIncident | null>;
  rotateEncryption?(tenant?: string): Promise<number>;
}

export function transitionIncidentStatus(incident: StoredIncident, status: IncidentStatus, actor: string, at = new Date().toISOString()): StoredIncident {
  const resolved = status === "resolved";
  const reopened = status === "triaged" || status === "investigating";
  return {
    ...incident,
    status,
    resolvedAt: resolved ? at : reopened ? null : incident.resolvedAt,
    resolvedBy: resolved ? actor : reopened ? null : incident.resolvedBy,
    statusHistory: [...incident.statusHistory, { status, at, by: actor }]
  };
}

export function acknowledgeIncident(incident: StoredIncident, actor: string, assignee?: string | null, at = new Date().toISOString()): StoredIncident {
  const nextAssignee = assignee === undefined ? incident.assignee : normalizeAssignee(assignee);
  const assignment = assignee === undefined ? "" : nextAssignee ? `; assigned ${nextAssignee}` : "; unassigned";
  return {
    ...incident,
    status: "investigating",
    acknowledgedAt: incident.acknowledgedAt ?? at,
    acknowledgedBy: incident.acknowledgedBy ?? actor,
    assignee: nextAssignee,
    resolvedAt: null,
    resolvedBy: null,
    statusHistory: [...incident.statusHistory, { status: "investigating", at, by: `${actor} acknowledged${assignment}` }]
  };
}

export function escalateIncident(incident: StoredIncident, target: string, reason: string | null, actor: string, at = new Date().toISOString()): StoredIncident {
  const cleanTarget = target.trim();
  if (!cleanTarget || cleanTarget.length > 320 || /[\r\n]/.test(cleanTarget)) throw new Error("Invalid escalation target");
  const cleanReason = reason?.trim().slice(0, 1_000) || null;
  const escalation = {
    id: sha256(`${incident.id}:${at}:${cleanTarget}:${incident.escalations.length}`).slice(0, 16),
    at,
    by: actor,
    target: cleanTarget,
    reason: cleanReason
  };
  return {
    ...incident,
    status: "investigating",
    assignee: cleanTarget,
    resolvedAt: null,
    resolvedBy: null,
    escalations: [...incident.escalations, escalation].slice(-100),
    statusHistory: [...incident.statusHistory, { status: "investigating", at, by: `${actor} escalated to ${cleanTarget}${cleanReason ? `: ${cleanReason}` : ""}` }]
  };
}

export class IncidentInbox implements IncidentStore {
  private readonly cipher: DataCipher | null;
  constructor(
    private readonly root = process.env.CAUSEHOUND_INBOX_DIR ?? path.join(process.cwd(), ".causehound", "inbox"),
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
    const dedupeKey = scopedExisting?.dedupeKey ?? compatibleLegacy?.dedupeKey ?? tenantDedupeKey;
    const id = scopedExisting?.id ?? compatibleLegacy?.id ?? tenantId;
    const file = path.join(incidentsDir, `${id}.json`);
    const release = await acquireFileLock(`${file}.lock`);
    try {
      const now = new Date().toISOString();
      const existing = await readIncident(file, this.cipher);
      const event = { id: sha256(`${rawPayloadHash}:${now}:${signal.externalId}`).slice(0, 16), at: now, rawPayloadHash, externalId: signal.externalId };
      const triage = buildTriage(signal);
      const stored: StoredIncident = existing
        ? {
            ...existing,
            title: signal.title,
            description: signal.description || existing.description,
            severity: higherSeverity(existing.severity, signal.severity),
            service: signal.service ?? existing.service,
            repositoryHint: signal.repositoryHint ?? existing.repositoryHint,
            environment: signal.environment ?? existing.environment,
            release: signal.release ?? existing.release,
            platform: signal.platform !== "unknown" ? signal.platform : existing.platform,
            fingerprint: signal.fingerprint ?? existing.fingerprint,
            stackTrace: signal.stackTrace ?? existing.stackTrace,
            tags: { ...existing.tags, ...signal.tags },
            links: dedupeLinks([...existing.links, ...signal.links]),
            occurredAt: signal.occurredAt ?? existing.occurredAt,
            lastSeenAt: now,
            occurrences: existing.occurrences + 1,
            events: [...existing.events, event].slice(-100),
            rawPayloadHash,
            triage,
            statusHistory: existing.statusHistory,
            mergedInto: existing.mergedInto,
            assignee: existing.assignee,
            acknowledgedAt: existing.acknowledgedAt,
            acknowledgedBy: existing.acknowledgedBy,
            escalations: existing.escalations,
            resolvedAt: existing.resolvedAt,
            resolvedBy: existing.resolvedBy,
            notes: existing.notes
          }
        : {
            ...signal,
            id,
            tenant,
            dedupeKey,
            rawPayloadHash,
            receivedAt: now,
            firstSeenAt: now,
            lastSeenAt: now,
            occurrences: 1,
            events: [event],
            status: "new",
            mergedInto: null,
            assignee: null,
            acknowledgedAt: null,
            acknowledgedBy: null,
            escalations: [],
            resolvedAt: null,
            resolvedBy: null,
            notes: [],
            statusHistory: [{ status: "new", at: now, by: "webhook" }],
            triage
          };
      await writePrivateJson(file, StoredIncidentSchema.parse(stored), this.cipher);
      return stored;
    } finally {
      await release();
    }
  }

  async list(limit = 200, options: { includeMerged?: boolean; tenant?: string } = {}): Promise<StoredIncident[]> {
    const incidentsDir = path.join(this.root, "incidents");
    const names = (await fs.readdir(incidentsDir).catch(() => [] as string[])).filter((item) => /^[a-f0-9]{16}\.json$/.test(item));
    const loaded = await mapLimit(names, LIST_CONCURRENCY, (name) => readIncident(path.join(incidentsDir, name), this.cipher));
    const incidents = loaded.filter((incident): incident is StoredIncident =>
      incident !== null && (options.includeMerged || !incident.mergedInto) && (!options.tenant || incident.tenant === options.tenant));
    return incidents.sort((left, right) => right.lastSeenAt.localeCompare(left.lastSeenAt)).slice(0, limit);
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
      const now = new Date().toISOString();
      const nextTarget: StoredIncident = {
        ...target,
        occurrences: target.occurrences + source.occurrences,
        events: [...target.events, ...source.events].slice(-100),
        tags: { ...target.tags, ...source.tags },
        links: dedupeLinks([...target.links, ...source.links]),
        escalations: [...target.escalations, ...source.escalations].slice(-100),
        statusHistory: [...target.statusHistory, { status: target.status, at: now, by: `${actor} merged ${source.id}` }]
      };
      const nextSource: StoredIncident = {
        ...source,
        mergedInto: target.id,
        status: "ignored",
        statusHistory: [...source.statusHistory, { status: "ignored", at: now, by: `${actor} merged into ${target.id}` }]
      };
      await writePrivateJson(files.find((file) => file.includes(targetId))!, StoredIncidentSchema.parse(nextTarget), this.cipher);
      await writePrivateJson(files.find((file) => file.includes(sourceId))!, StoredIncidentSchema.parse(nextSource), this.cipher);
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
      const selectedIds = new Set(eventIds);
      const selected = source.events.filter((event) => selectedIds.has(event.id));
      if (selected.length !== selectedIds.size) return null;
      const remaining = source.events.filter((event) => !selectedIds.has(event.id));
      const newId = sha256([source.id, ...[...selectedIds].sort()].join(":")).slice(0, 16);
      const targetFile = path.join(this.root, "incidents", `${newId}.json`);
      if (await readIncident(targetFile, this.cipher)) return null;
      const now = new Date().toISOString();
      const nextSource: StoredIncident = {
        ...source,
        occurrences: Math.max(0, source.occurrences - selected.length),
        events: remaining,
        status: remaining.length === 0 ? "ignored" : source.status,
        statusHistory: [...source.statusHistory, { status: remaining.length === 0 ? "ignored" : source.status, at: now, by: `${actor} split ${selected.length} event(s)` }]
      };
      const detached: StoredIncident = {
        ...source,
        id: newId,
        dedupeKey: sha256(`${source.dedupeKey}:${[...selectedIds].sort().join(":")}`),
        occurrences: selected.length,
        events: selected,
        firstSeenAt: selected[0].at,
        lastSeenAt: selected.at(-1)!.at,
        status: "new",
        mergedInto: null,
        statusHistory: [{ status: "new", at: now, by: `${actor} split from ${source.id}` }]
      };
      await writePrivateJson(file, StoredIncidentSchema.parse(nextSource), this.cipher);
      await writePrivateJson(targetFile, StoredIncidentSchema.parse(detached), this.cipher);
      return detached;
    } finally {
      await release();
    }
  }

  async updateSeverity(id: string, severity: StoredIncident["severity"], actor: string, tenant?: string): Promise<StoredIncident | null> {
    return this.mutateIncident(id, tenant, (incident) => ({ ...incident, severity, statusHistory: [...incident.statusHistory, { status: incident.status, at: new Date().toISOString(), by: `${actor} set severity ${severity}` }] }));
  }

  async updateTags(id: string, tags: Record<string, string>, remove: string[], actor: string, tenant?: string): Promise<StoredIncident | null> {
    for (const [key, value] of Object.entries(tags)) {
      if (!key.trim() || key.length > 100 || value.length > 500 || /[\r\n]/.test(key + value)) throw new Error("Invalid tag");
    }
    return this.mutateIncident(id, tenant, (incident) => {
      const next = Object.fromEntries(Object.entries(incident.tags).filter(([key]) => !remove.includes(key)));
      for (const [key, value] of Object.entries(tags)) next[key.trim()] = value.trim();
      return { ...incident, tags: next, statusHistory: [...incident.statusHistory, { status: incident.status, at: new Date().toISOString(), by: `${actor} updated tags` }] };
    });
  }

  async assign(id: string, assignee: string | null, actor: string, tenant?: string): Promise<StoredIncident | null> {
    const normalized = normalizeAssignee(assignee);
    return this.mutateIncident(id, tenant, (incident) => ({ ...incident, assignee: normalized, statusHistory: [...incident.statusHistory, { status: incident.status, at: new Date().toISOString(), by: `${actor} assigned ${normalized ?? "unassigned"}` }] }));
  }

  async acknowledge(id: string, actor: string, tenant?: string, assignee?: string | null): Promise<StoredIncident | null> {
    return this.mutateIncident(id, tenant, (incident) => acknowledgeIncident(incident, actor, assignee));
  }

  async escalate(id: string, target: string, reason: string | null, actor: string, tenant?: string): Promise<StoredIncident | null> {
    return this.mutateIncident(id, tenant, (incident) => escalateIncident(incident, target, reason, actor));
  }

  async addNote(id: string, body: string, actor: string, tenant?: string): Promise<StoredIncident | null> {
    const text = body.trim();
    if (!text || text.length > 8_000) throw new Error("Note must be between 1 and 8000 characters");
    return this.mutateIncident(id, tenant, (incident) => ({ ...incident, notes: [...incident.notes, { id: sha256(`${incident.id}:${Date.now()}:${text}`).slice(0, 16), at: new Date().toISOString(), by: actor, body: text }].slice(-200) }));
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
        const bundle = JSON.parse(await fs.readFile(path.join(dir, name), "utf8")) as { tenant?: string; exportedAt?: string };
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
    return this.list(10_000, { includeMerged: true, tenant });
  }

  async deleteTenant(tenant: string, actor: string): Promise<{ deleted: number; archivePath: string | null }> {
    const incidents = await this.exportTenant(tenant);
    if (incidents.length === 0) return { deleted: 0, archivePath: null };
    const archiveDir = path.join(this.root, "tenant-archives");
    await fs.mkdir(archiveDir, { recursive: true, mode: 0o700 });
    const archivePath = path.join(archiveDir, `${tenant.replace(/[^a-zA-Z0-9._-]/g, "_")}-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
    await fs.writeFile(archivePath, `${JSON.stringify({ tenant, exportedAt: new Date().toISOString(), incidents }, null, 2)}\n`, { mode: 0o600 });
    for (const incident of incidents) await fs.rm(path.join(this.root, "incidents", `${incident.id}.json`), { force: true });
    const auditFile = path.join(this.root, "audit", "tenant-deletions.jsonl");
    await fs.mkdir(path.dirname(auditFile), { recursive: true, mode: 0o700 });
    await fs.appendFile(auditFile, `${JSON.stringify({ tenant, actor, deleted: incidents.length, archivePath, deletedAt: new Date().toISOString() })}\n`, { mode: 0o600 });
    return { deleted: incidents.length, archivePath };
  }

  async rotateEncryption(tenant?: string): Promise<number> {
    if (!this.cipher) throw new Error("Customer-managed key is not configured");
    const incidents = await this.list(10_000, { includeMerged: true, tenant });
    for (const incident of incidents) {
      await writePrivateJson(path.join(this.root, "incidents", `${incident.id}.json`), incident, this.cipher);
    }
    return incidents.length;
  }

  async listTenantArchives(tenant: string): Promise<TenantArchiveSummary[]> {
    const dir = path.join(this.root, "tenant-archives");
    const prefix = `${tenant.replace(/[^a-zA-Z0-9._-]/g, "_")}-`;
    const names = await fs.readdir(dir).catch(() => [] as string[]);
    const archives: TenantArchiveSummary[] = [];
    for (const name of names.filter((item) => item.startsWith(prefix) && item.endsWith(".json"))) {
      try {
        const bundle = JSON.parse(await fs.readFile(path.join(dir, name), "utf8")) as { tenant?: string; exportedAt?: string; incidents?: unknown[] };
        if (bundle.tenant === tenant) archives.push({ id: name, archivedAt: bundle.exportedAt ?? "", documentCount: bundle.incidents?.length ?? 0 });
      } catch { /* skip malformed archive */ }
    }
    return archives.sort((left, right) => right.archivedAt.localeCompare(left.archivedAt));
  }

  async getTenantArchive(id: string, tenant: string): Promise<unknown | null> {
    if (!/^[A-Za-z0-9._-]+\.json$/.test(id)) return null;
    try {
      const bundle = JSON.parse(await fs.readFile(path.join(this.root, "tenant-archives", id), "utf8")) as { tenant?: string };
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
    let removed = 0;
    for (const name of await fs.readdir(incidentsDir).catch(() => [] as string[])) {
      if (!/^[a-f0-9]{16}\.json$/.test(name)) continue;
      const file = path.join(incidentsDir, name);
      const incident = await readIncident(file, this.cipher);
      if (!incident || (tenant && incident.tenant !== tenant) || Date.parse(incident.lastSeenAt) >= cutoff) continue;
      await fs.mkdir(path.dirname(auditFile), { recursive: true, mode: 0o700 });
      await fs.appendFile(auditFile, `${JSON.stringify({ id: incident.id, source: incident.source, lastSeenAt: incident.lastSeenAt, deletedAt: new Date().toISOString(), reason: `retention:${retentionDays}d` })}
`, { mode: 0o600 });
      await fs.rm(file, { force: true });
      removed += 1;
    }
    return removed;
  }
}

export function buildTriage(signal: IncidentSignal): StoredIncident["triage"] {
  const likelyMobile = ["crashlytics", "bugsnag"].includes(signal.source) || ["ios", "android", "react-native", "flutter"].includes(signal.platform);
  const hasStackTrace = Boolean(signal.stackTrace?.trim());
  const signalKinds = [
    hasStackTrace ? "crash" : null,
    likelyMobile ? "mobile" : null,
    ["datadog", "pagerduty"].includes(signal.source) ? "alert" : null,
    signal.source === "github" ? "issue" : null,
    signal.source === "opentelemetry" ? "telemetry" : null
  ].filter((item): item is string => Boolean(item));
  const suggestedQuery = [
    signal.title,
    signal.description,
    signal.stackTrace,
    signal.repositoryHint ? `Repository hint: ${signal.repositoryHint}` : null,
    signal.service ? `Service: ${signal.service}` : null,
    signal.platform !== "unknown" ? `Platform: ${signal.platform}` : null
  ].filter(Boolean).join("\n\n").slice(0, 12_000);
  return {
    likelyMobile,
    hasStackTrace,
    requiresHumanReview: ["critical", "high"].includes(signal.severity) || !signal.repositoryHint || !hasStackTrace,
    signalKinds: signalKinds.length ? signalKinds : ["report"],
    suggestedQuery,
    dedupeConfidence: signal.fingerprint || signal.externalId !== "unknown" ? "high" : signal.service ? "medium" : "low"
  };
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
  const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
  const serialized = JSON.stringify(value, null, 2);
  const content = cipher ? cipher.encrypt(serialized, path.basename(file)) : serialized;
  await fs.writeFile(temp, `${content}\n`, { mode: 0o600 });
  await fs.rename(temp, file);
}

function dedupeLinks(links: StoredIncident["links"]): StoredIncident["links"] {
  const seen = new Set<string>();
  return links.filter((link) => {
    if (seen.has(link.url)) return false;
    seen.add(link.url);
    return true;
  }).slice(0, 10);
}

function higherSeverity(left: StoredIncident["severity"], right: StoredIncident["severity"]): StoredIncident["severity"] {
  const rank = { info: 0, low: 1, medium: 2, high: 3, critical: 4 } as const;
  return rank[right] > rank[left] ? right : left;
}

function normalizeAssignee(assignee: string | null | undefined): string | null {
  if (assignee && (assignee.length > 320 || /[\r\n]/.test(assignee))) throw new Error("Invalid assignee");
  return assignee?.trim() || null;
}
