import { randomUUID } from "node:crypto";
import { z } from "zod";
import { sha256, stableStringify } from "@/lib/hash";
import { StoredIncidentSchema, type IncidentSignal, type StoredIncident } from "./types";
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
  validateIncidentTags,
  type AuditIncidentSummary,
  type IncidentCount,
  type IncidentStore,
  type RetentionDeletionRecord,
  type TenantArchiveSummary
} from "./store";
import { DataCipher } from "@/lib/security/data-cipher";
import type { SqlClient } from "@/lib/db/postgres";
import { incidentIdForDedupeKey, legacyIncidentDedupeKey, tenantIncidentDedupeKey } from "./identity";
import { runMigrations } from "@/lib/db/migrations";
export type { SqlClient, SqlResult } from "@/lib/db/postgres";

const EncryptedStoredIncidentSchema = StoredIncidentSchema.extend({
  links: z.array(z.object({ label: z.string(), url: z.string() }))
});

export const POSTGRES_SCHEMA = `
CREATE TABLE IF NOT EXISTS causehound_incidents (
  id text PRIMARY KEY,
  tenant text NOT NULL,
  dedupe_key text NOT NULL UNIQUE,
  source text NOT NULL,
  status text NOT NULL,
  merged_into text,
  last_seen_at timestamptz NOT NULL,
  document jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS causehound_incidents_tenant_seen ON causehound_incidents (tenant, last_seen_at DESC);
CREATE INDEX IF NOT EXISTS causehound_incidents_tenant_status ON causehound_incidents (tenant, status);
CREATE UNIQUE INDEX IF NOT EXISTS causehound_incidents_tenant_dedupe ON causehound_incidents (tenant, dedupe_key);
CREATE TABLE IF NOT EXISTS causehound_audit_deletions (
  incident_id text NOT NULL,
  tenant text NOT NULL,
  source text NOT NULL,
  last_seen_at timestamptz NOT NULL,
  deleted_at timestamptz NOT NULL,
  reason text NOT NULL
);
CREATE TABLE IF NOT EXISTS causehound_tenant_archives (
  id text PRIMARY KEY,
  tenant text NOT NULL,
  archived_at timestamptz NOT NULL,
  actor text NOT NULL,
  document_count integer NOT NULL,
  payload jsonb NOT NULL
);
CREATE TABLE IF NOT EXISTS causehound_audit_tenant_deletions (
  tenant text NOT NULL,
  actor text NOT NULL,
  deleted integer NOT NULL,
  archive_id text NOT NULL,
  deleted_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS causehound_audit_tenant_restorations (
  tenant text NOT NULL,
  actor text NOT NULL,
  restored integer NOT NULL,
  skipped integer NOT NULL,
  archive_id text NOT NULL,
  restored_at timestamptz NOT NULL
);
`;

export class PostgresIncidentStore implements IncidentStore {
  constructor(
    private readonly db: SqlClient,
    private readonly cipher: DataCipher | null = DataCipher.fromEnvironment()
  ) {}

  async migrate(): Promise<void> {
    await runMigrations(this.db, "causehound-incidents", [{ version: "001-initial", statements: sqlStatements(POSTGRES_SCHEMA) }]);
  }

  async ingest(signal: IncidentSignal, rawPayload: unknown, tenant = "default"): Promise<StoredIncident> {
    const now = new Date().toISOString();
    const legacyDedupeKey = legacyIncidentDedupeKey(signal);
    const tenantDedupeKey = tenantIncidentDedupeKey(signal, tenant);
    const tenantId = incidentIdForDedupeKey(tenantDedupeKey);
    const rawPayloadHash = sha256(stableStringify(rawPayload));
    const event = { id: sha256(`${rawPayloadHash}:${now}:${signal.externalId}`).slice(0, 16), at: now, rawPayloadHash, externalId: signal.externalId };
    const triage = buildTriage(signal);
    return this.withTransaction(async (db) => {
      await db.query("SELECT pg_advisory_xact_lock($1::bigint)", [advisoryKey(`incident:${tenant}:${tenantDedupeKey}`)]);
      const existing = await db.query<{ id: string; dedupe_key: string; document: StoredIncident }>(
        `SELECT id, dedupe_key, document FROM causehound_incidents
         WHERE tenant=$1 AND (dedupe_key=$2 OR dedupe_key=$3 OR id=$4)
         ORDER BY CASE WHEN dedupe_key=$3 THEN 0 WHEN id=$4 THEN 1 ELSE 2 END LIMIT 1 FOR UPDATE`,
        [tenant, legacyDedupeKey, tenantDedupeKey, tenantId]
      );
      const row = existing.rows[0];
      if (row) {
        let current = this.readStored(row.document);
        const seen = new Set<string>([current.id]);
        while (current.mergedInto && seen.size < 8 && !seen.has(current.mergedInto)) {
          seen.add(current.mergedInto);
          const target = await db.query<{ document: StoredIncident }>(
            "SELECT document FROM causehound_incidents WHERE id=$1 AND tenant=$2 FOR UPDATE",
            [current.mergedInto, tenant]
          );
          if (!target.rows[0]) break;
          current = this.readStored(target.rows[0].document);
        }
        const next = applySignalToIncident(current, signal, { rawPayloadHash, event, triage, now });
        const updated = await db.query<{ document: StoredIncident }>(
          "UPDATE causehound_incidents SET source=$3, status=$4, merged_into=$5, last_seen_at=$6, document=$7::jsonb WHERE id=$1 AND tenant=$2 RETURNING document",
          [current.id, tenant, next.source, next.status, next.mergedInto, now, JSON.stringify(this.encode(next))]
        );
        return this.readStored(updated.rows[0].document);
      }
      const document = createIncidentFromSignal(signal, { id: tenantId, tenant, dedupeKey: tenantDedupeKey, rawPayloadHash, event, triage, now });
      const inserted = await db.query<{ document: StoredIncident }>(
        `INSERT INTO causehound_incidents (id, tenant, dedupe_key, source, status, merged_into, last_seen_at, document)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb) RETURNING document`,
        [document.id, tenant, document.dedupeKey, document.source, document.status, document.mergedInto, now, JSON.stringify(this.encode(document))]
      );
      return this.readStored(inserted.rows[0].document);
    });
  }

  async list(limit = 200, options: { includeMerged?: boolean; tenant?: string; offset?: number } = {}): Promise<StoredIncident[]> {
    const result = await this.db.query<{ document: StoredIncident }>(
      "SELECT document FROM causehound_incidents WHERE ($1::text IS NULL OR tenant=$1) AND ($2::boolean OR merged_into IS NULL) ORDER BY last_seen_at DESC LIMIT $3 OFFSET $4",
      [options.tenant ?? null, Boolean(options.includeMerged), limit, Math.max(0, Math.floor(options.offset ?? 0))]
    );
    return result.rows.map((row) => this.readStored(row.document));
  }

  async count(options: { includeMerged?: boolean; tenant?: string } = {}): Promise<number> {
    const result = await this.db.query<{ count: number }>(
      "SELECT count(*)::int AS count FROM causehound_incidents WHERE ($1::text IS NULL OR tenant=$1) AND ($2::boolean OR merged_into IS NULL)",
      [options.tenant ?? null, Boolean(options.includeMerged)]
    );
    return Number(result.rows[0]?.count ?? 0);
  }

  async counts(): Promise<IncidentCount[]> {
    const result = await this.db.query<{ tenant: string; status: string; source: string; count: number }>(
      "SELECT tenant, status, source, count(*)::int AS count FROM causehound_incidents GROUP BY tenant, status, source ORDER BY tenant, status, source"
    );
    return result.rows.map((row) => ({
      tenant: row.tenant,
      status: row.status as IncidentCount["status"],
      source: row.source as IncidentCount["source"],
      count: Number(row.count)
    }));
  }

  async listAuditIncidents(options: { tenant?: string; limit?: number } = {}): Promise<AuditIncidentSummary[]> {
    const limit = Math.max(1, Math.floor(options.limit ?? 10_000));
    const result = await this.db.query<{ document: StoredIncident }>(
      "SELECT document FROM causehound_incidents WHERE ($1::text IS NULL OR tenant=$1) ORDER BY last_seen_at DESC LIMIT $2",
      [options.tenant ?? null, limit]
    );
    return result.rows.map((row) => {
      const incident = this.readStored(row.document);
      return { id: incident.id, tenant: incident.tenant, title: incident.title, source: incident.source, statusHistory: incident.statusHistory };
    });
  }

  async get(id: string, tenant?: string): Promise<StoredIncident | null> {
    if (!/^[a-f0-9]{16}$/.test(id)) return null;
    const result = await this.db.query<{ document: StoredIncident }>("SELECT document FROM causehound_incidents WHERE id=$1 AND ($2::text IS NULL OR tenant=$2)", [id, tenant ?? null]);
    return result.rows[0] ? this.readStored(result.rows[0].document) : null;
  }

  async updateStatus(id: string, status: StoredIncident["status"], actor: string, tenant?: string): Promise<StoredIncident | null> {
    return this.mutateIncident(id, tenant, (incident) => transitionIncidentStatus(incident, status, actor));
  }

  async acknowledge(id: string, actor: string, tenant?: string, assignee?: string | null): Promise<StoredIncident | null> {
    return this.mutateIncident(id, tenant, (incident) => acknowledgeIncident(incident, actor, assignee));
  }

  async escalate(id: string, target: string, reason: string | null, actor: string, tenant?: string): Promise<StoredIncident | null> {
    return this.mutateIncident(id, tenant, (incident) => escalateIncident(incident, target, reason, actor));
  }

  async merge(sourceId: string, targetId: string, actor: string, tenant?: string): Promise<StoredIncident | null> {
    if (sourceId === targetId || !/^[a-f0-9]{16}$/.test(sourceId) || !/^[a-f0-9]{16}$/.test(targetId)) return null;
    return this.withTransaction(async (db) => {
      const selected = await db.query<{ document: StoredIncident }>(
        "SELECT document FROM causehound_incidents WHERE id IN ($1,$2) AND ($3::text IS NULL OR tenant=$3) FOR UPDATE",
        [sourceId, targetId, tenant ?? null]
      );
      if (selected.rows.length !== 2) return null;
      const decoded = selected.rows.map((row) => this.readStored(row.document));
      const source = decoded.find((incident) => incident.id === sourceId);
      const target = decoded.find((incident) => incident.id === targetId);
      if (!source || !target || source.mergedInto) return null;
      const merged = mergeIncidents(target, source, actor);
      await db.query(
        "UPDATE causehound_incidents SET status=$3, merged_into=$4, last_seen_at=$5, document=$2::jsonb WHERE id=$1 AND tenant=$6",
        [merged.target.id, JSON.stringify(this.encode(merged.target)), merged.target.status, merged.target.mergedInto, merged.target.lastSeenAt, merged.target.tenant]
      );
      await db.query(
        "UPDATE causehound_incidents SET status='ignored', merged_into=$3, last_seen_at=$4, document=$2::jsonb WHERE id=$1 AND tenant=$5",
        [merged.source.id, JSON.stringify(this.encode(merged.source)), merged.target.id, merged.source.lastSeenAt, merged.source.tenant]
      );
      return merged.target;
    });
  }

  async split(id: string, eventIds: string[], actor: string, tenant?: string): Promise<StoredIncident | null> {
    if (!/^[a-f0-9]{16}$/.test(id) || eventIds.length === 0) return null;
    return this.withTransaction(async (db) => {
      const selected = await db.query<{ document: StoredIncident }>(
        "SELECT document FROM causehound_incidents WHERE id=$1 AND ($2::text IS NULL OR tenant=$2) FOR UPDATE",
        [id, tenant ?? null]
      );
      if (!selected.rows[0]) return null;
      const source = this.readStored(selected.rows[0].document);
      const result = splitIncidentEvents(source, eventIds, actor);
      if (!result) return null;
      const target = await db.query<{ id: string }>("SELECT id FROM causehound_incidents WHERE id=$1", [result.detached.id]);
      if (target.rows[0]) return null;
      await db.query(
        "UPDATE causehound_incidents SET status=$3, last_seen_at=$4, document=$2::jsonb WHERE id=$1 AND tenant=$5",
        [source.id, JSON.stringify(this.encode(result.source)), result.source.status, result.source.lastSeenAt, source.tenant]
      );
      const inserted = await db.query<{ id: string }>(
        "INSERT INTO causehound_incidents (id,tenant,dedupe_key,source,status,merged_into,last_seen_at,document) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb) ON CONFLICT DO NOTHING RETURNING id",
        [result.detached.id, result.detached.tenant, result.detached.dedupeKey, result.detached.source, result.detached.status, result.detached.mergedInto, result.detached.lastSeenAt, JSON.stringify(this.encode(result.detached))]
      );
      if (!inserted.rows[0]) throw new Error("Split target already exists");
      return result.detached;
    });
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

  async addNote(id: string, body: string, actor: string, tenant?: string): Promise<StoredIncident | null> {
    if (!body.trim() || body.trim().length > 8_000) throw new Error("Note must be between 1 and 8000 characters");
    return this.mutateIncident(id, tenant, (incident) => addIncidentNote(incident, body, actor));
  }

  async rotateEncryption(tenant?: string): Promise<number> {
    if (!this.cipher) throw new Error("Customer-managed key is not configured");
    return this.withTransaction(async (db) => {
      const rows = await db.query<{ document: StoredIncident }>(
        "SELECT document FROM causehound_incidents WHERE ($1::text IS NULL OR tenant=$1) ORDER BY last_seen_at DESC FOR UPDATE",
        [tenant ?? null]
      );
      let count = 0;
      for (const row of rows.rows) {
        const incident = this.readStored(row.document);
        await db.query(
          "UPDATE causehound_incidents SET document=$3::jsonb WHERE id=$1 AND tenant=$2",
          [incident.id, incident.tenant, JSON.stringify(this.encode(incident))]
        );
        count += 1;
      }
      const archives = await db.query<{ id: string; tenant: string; payload: unknown }>(
        "SELECT id, tenant, payload FROM causehound_tenant_archives WHERE ($1::text IS NULL OR tenant=$1) FOR UPDATE",
        [tenant ?? null]
      );
      for (const archive of archives.rows) {
        if (!Array.isArray(archive.payload)) continue;
        const payload = archive.payload.map((value) => this.encode(this.readStored(value)));
        await db.query("UPDATE causehound_tenant_archives SET payload=$3::jsonb WHERE id=$1 AND tenant=$2", [archive.id, archive.tenant, JSON.stringify(payload)]);
        count += 1;
      }
      return count;
    });
  }

  private encode(document: StoredIncident): StoredIncident {
    if (!this.cipher) return document;
    return mapSensitive(document, (path, value) => this.cipher!.encrypt(value, `${document.tenant}:${document.id}:${path}`));
  }

  private decode(document: StoredIncident): StoredIncident {
    if (!this.cipher) return document;
    return mapSensitive(document, (path, value) => DataCipher.isEncrypted(value) ? this.cipher!.decrypt(value, `${document.tenant}:${document.id}:${path}`) : value);
  }

  private readStored(value: unknown): StoredIncident {
    if (!this.cipher) return this.decode(StoredIncidentSchema.parse(value));
    return StoredIncidentSchema.parse(this.decode(EncryptedStoredIncidentSchema.parse(value) as StoredIncident));
  }

  async exportTenant(tenant: string): Promise<StoredIncident[]> {
    const result = await this.db.query<{ document: StoredIncident }>("SELECT document FROM causehound_incidents WHERE tenant=$1 ORDER BY last_seen_at DESC", [tenant]);
    return result.rows.map((row) => this.readStored(row.document));
  }

  async deleteTenant(tenant: string, actor: string): Promise<{ deleted: number; archivePath: string | null }> {
    return this.withTransaction(async (db) => {
      const selected = await db.query<{ document: StoredIncident }>("SELECT document FROM causehound_incidents WHERE tenant=$1 ORDER BY last_seen_at DESC FOR UPDATE", [tenant]);
      if (selected.rows.length === 0) return { deleted: 0, archivePath: null };
      const archiveId = randomUUID();
      await db.query(
        "INSERT INTO causehound_tenant_archives (id,tenant,archived_at,actor,document_count,payload) VALUES ($1,$2,now(),$3,$4,$5::jsonb)",
        [archiveId, tenant, actor, selected.rows.length, JSON.stringify(selected.rows.map((row) => row.document))]
      );
      await db.query("DELETE FROM causehound_incidents WHERE tenant=$1", [tenant]);
      await db.query(
        "INSERT INTO causehound_audit_tenant_deletions (tenant,actor,deleted,archive_id,deleted_at) VALUES ($1,$2,$3,$4,now())",
        [tenant, actor, selected.rows.length, archiveId]
      );
      return { deleted: selected.rows.length, archivePath: `postgres:causehound_tenant_archives/${archiveId}` };
    });
  }

  async listTenantArchives(tenant: string): Promise<TenantArchiveSummary[]> {
    const result = await this.db.query<{ id: string; archived_at: string; document_count: number }>("SELECT id,archived_at,document_count FROM causehound_tenant_archives WHERE tenant=$1 ORDER BY archived_at DESC", [tenant]);
    return result.rows.map((row) => ({ id: row.id, archivedAt: row.archived_at, documentCount: row.document_count }));
  }

  async getTenantArchive(id: string, tenant: string): Promise<unknown | null> {
    const result = await this.db.query<{ payload: unknown }>("SELECT payload FROM causehound_tenant_archives WHERE id=$1 AND tenant=$2", [id, tenant]);
    const payload = result.rows[0]?.payload;
    if (!Array.isArray(payload)) return payload ?? null;
    return payload.map((value) => this.readStored(value));
  }

  async restoreTenantArchive(id: string, tenant: string, actor: string): Promise<{ restored: number; skipped: number } | null> {
    return this.withTransaction(async (db) => {
      const archive = await db.query<{ payload: StoredIncident[] }>("SELECT payload FROM causehound_tenant_archives WHERE id=$1 AND tenant=$2", [id, tenant]);
      if (!archive.rows[0]) return null;
      let restored = 0;
      let skipped = 0;
      for (const value of archive.rows[0].payload) {
        const incident = this.readStored(value);
        if (incident.tenant !== tenant) { skipped += 1; continue; }
        const inserted = await db.query<{ id: string }>(
          "INSERT INTO causehound_incidents (id,tenant,dedupe_key,source,status,merged_into,last_seen_at,document) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb) ON CONFLICT DO NOTHING RETURNING id",
          [incident.id, incident.tenant, incident.dedupeKey, incident.source, incident.status, incident.mergedInto, incident.lastSeenAt, JSON.stringify(this.encode(incident))]
        );
        if (inserted.rows[0]) restored += 1; else skipped += 1;
      }
      await db.query("INSERT INTO causehound_audit_tenant_restorations (tenant,actor,restored,skipped,archive_id,restored_at) VALUES ($1,$2,$3,$4,$5,now())", [tenant, actor, restored, skipped, id]);
      return { restored, skipped };
    });
  }

  async listRetentionDeletions(tenant?: string): Promise<RetentionDeletionRecord[]> {
    const result = await this.db.query<{
      incidentId: string; tenant: string; source: string; lastSeenAt: string | Date; deletedAt: string | Date; reason: string;
    }>(
      `SELECT incident_id AS "incidentId", tenant, source, last_seen_at AS "lastSeenAt", deleted_at AS "deletedAt", reason
       FROM causehound_audit_deletions
       WHERE ($1::text IS NULL OR tenant=$1)
       ORDER BY deleted_at DESC`,
      [tenant ?? null]
    );
    return result.rows.map((row) => ({
      incidentId: row.incidentId,
      tenant: row.tenant,
      source: row.source,
      lastSeenAt: row.lastSeenAt ? new Date(row.lastSeenAt).toISOString() : null,
      deletedAt: new Date(row.deletedAt).toISOString(),
      reason: row.reason
    }));
  }

  async pruneTenantArchives(retentionDays: number, tenant?: string): Promise<number> {
    if (!Number.isFinite(retentionDays) || retentionDays < 1) throw new Error("Retention must be at least one day");
    const result = await this.db.query<{ id: string }>("DELETE FROM causehound_tenant_archives WHERE archived_at < now() - ($1 * interval '1 day') AND ($2::text IS NULL OR tenant=$2) RETURNING id", [retentionDays, tenant ?? null]);
    return result.rows.length;
  }

  async prune(retentionDays: number, tenant?: string): Promise<number> {
    if (retentionDays < 1) throw new Error("Retention must be at least one day");
    const result = await this.db.query(`
      WITH deleted AS (
        DELETE FROM causehound_incidents WHERE last_seen_at < now() - ($1 || ' days')::interval AND ($3::text IS NULL OR tenant=$3) RETURNING *
      ), audited AS (
        INSERT INTO causehound_audit_deletions (incident_id, tenant, source, last_seen_at, deleted_at, reason)
        SELECT id, tenant, source, last_seen_at, now(), $2 FROM deleted
      ) SELECT count(*)::int AS count FROM deleted`, [retentionDays, `retention:${retentionDays}d`, tenant ?? null]);
    return Number(result.rows[0]?.count ?? 0);
  }

  private async mutateIncident(id: string, tenant: string | undefined, change: (incident: StoredIncident) => StoredIncident): Promise<StoredIncident | null> {
    if (!/^[a-f0-9]{16}$/.test(id)) return null;
    return this.withTransaction(async (db) => {
      const selected = await db.query<{ document: StoredIncident }>("SELECT document FROM causehound_incidents WHERE id=$1 AND ($2::text IS NULL OR tenant=$2) FOR UPDATE", [id, tenant ?? null]);
      if (!selected.rows[0]) return null;
      const current = this.readStored(selected.rows[0].document);
      const next = change(current);
      const updated = await db.query<{ document: StoredIncident }>("UPDATE causehound_incidents SET status=$3, document=$2::jsonb WHERE id=$1 AND tenant=$4 RETURNING document", [current.id, JSON.stringify(this.encode(next)), next.status, current.tenant]);
      return updated.rows[0] ? this.readStored(updated.rows[0].document) : null;
    });
  }

  private async withTransaction<T>(operation: (db: SqlClient) => Promise<T>): Promise<T> {
    if (this.db.transaction) return this.db.transaction(operation);
    await this.db.query("BEGIN");
    try {
      const result = await operation(this.db);
      await this.db.query("COMMIT");
      return result;
    } catch (error) {
      await this.db.query("ROLLBACK");
      throw error;
    }
  }
}

function sqlStatements(schema: string): string[] {
  return schema.split(";").map((item) => item.trim()).filter(Boolean).map((item) => `${item};`);
}

function mapSensitive(document: StoredIncident, transform: (path: string, value: string) => string): StoredIncident {
  const out = structuredClone(document);
  const apply = (key: "title" | "description" | "service" | "repositoryHint" | "environment" | "release" | "fingerprint" | "stackTrace", value: string | null) => {
    if (value !== null) out[key] = transform(key, value);
  };
  apply("title", out.title);
  apply("description", out.description);
  apply("service", out.service);
  apply("repositoryHint", out.repositoryHint);
  apply("environment", out.environment);
  apply("release", out.release);
  apply("fingerprint", out.fingerprint);
  apply("stackTrace", out.stackTrace);
  if (out.assignee) out.assignee = transform("assignee", out.assignee);
  if (out.acknowledgedBy) out.acknowledgedBy = transform("acknowledgedBy", out.acknowledgedBy);
  if (out.resolvedBy) out.resolvedBy = transform("resolvedBy", out.resolvedBy);
  out.notes = out.notes.map((note, index) => ({ ...note, by: transform(`notes.${index}.by`, note.by), body: transform(`notes.${index}.body`, note.body) }));
  out.escalations = out.escalations.map((item, index) => ({
    ...item,
    by: transform(`escalations.${index}.by`, item.by),
    target: transform(`escalations.${index}.target`, item.target),
    reason: item.reason === null ? null : transform(`escalations.${index}.reason`, item.reason)
  }));
  out.statusHistory = out.statusHistory.map((item, index) => ({ ...item, by: transform(`statusHistory.${index}.by`, item.by) }));
  out.tags = Object.fromEntries(Object.entries(out.tags).map(([key, value]) => [key, transform(`tags.${key}`, value)]));
  out.links = out.links.map((link, index) => ({ label: transform(`links.${index}.label`, link.label), url: transform(`links.${index}.url`, link.url) }));
  out.triage = { ...out.triage, suggestedQuery: transform("triage.suggestedQuery", out.triage.suggestedQuery) };
  return out;
}

function advisoryKey(value: string): string {
  return BigInt(`0x${sha256(value).slice(0, 15)}`).toString();
}
