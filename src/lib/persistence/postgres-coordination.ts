import { getSqlClient, type SqlClient } from "@/lib/db/postgres";
import { sha256, stableStringify } from "@/lib/hash";
import { runMigrations } from "@/lib/db/migrations";
import { runtimeConfig } from "@/lib/runtime/config";

export const POSTGRES_COORDINATION_SCHEMA = `
CREATE TABLE IF NOT EXISTS repocausal_revoked_sessions (
  token_hash text PRIMARY KEY,
  tenant text NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS repocausal_revoked_sessions_expiry ON repocausal_revoked_sessions (expires_at);
CREATE TABLE IF NOT EXISTS repocausal_rate_limits (
  key text PRIMARY KEY,
  count integer NOT NULL,
  reset_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS repocausal_rate_limits_reset ON repocausal_rate_limits (reset_at);
CREATE TABLE IF NOT EXISTS repocausal_webhook_replays (
  key text PRIMARY KEY,
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS repocausal_webhook_replays_expiry ON repocausal_webhook_replays (expires_at);
CREATE TABLE IF NOT EXISTS repocausal_queue_control (
  scope text PRIMARY KEY,
  paused boolean NOT NULL,
  reason text,
  actor text,
  updated_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS repocausal_evidence_ledger (
  sequence integer PRIMARY KEY,
  at timestamptz NOT NULL,
  kind text NOT NULL,
  actor text NOT NULL,
  tenant text NOT NULL,
  subject text NOT NULL,
  payload_hash text NOT NULL,
  previous_hash text NOT NULL,
  entry_hash text NOT NULL UNIQUE,
  payload jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS repocausal_evidence_ledger_tenant ON repocausal_evidence_ledger (tenant, sequence);
CREATE TABLE IF NOT EXISTS repocausal_causal_memory (
  id text PRIMARY KEY,
  tenant text NOT NULL,
  remembered_at timestamptz NOT NULL,
  document jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS repocausal_causal_memory_tenant ON repocausal_causal_memory (tenant, remembered_at DESC);
CREATE TABLE IF NOT EXISTS repocausal_saml_cache (
  key text PRIMARY KEY,
  value text NOT NULL,
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS repocausal_saml_cache_expiry ON repocausal_saml_cache (expires_at);
CREATE TABLE IF NOT EXISTS repocausal_configuration (
  scope text PRIMARY KEY,
  document jsonb NOT NULL,
  updated_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS repocausal_request_budget (
  slot integer PRIMARY KEY,
  reserved_at timestamptz NOT NULL,
  owner text NOT NULL
);
CREATE TABLE IF NOT EXISTS repocausal_analysis_cache (
  cache_key text PRIMARY KEY,
  created_at timestamptz NOT NULL,
  record jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS repocausal_analysis_cache_created ON repocausal_analysis_cache (created_at DESC);
`;

export const POSTGRES_ARTIFACT_SCHEMA = `
CREATE TABLE IF NOT EXISTS repocausal_artifacts (
  tenant text NOT NULL,
  id text NOT NULL,
  filename text NOT NULL,
  bytes integer NOT NULL,
  kind text NOT NULL,
  media_type text NOT NULL,
  source text NOT NULL,
  quarantined_at timestamptz NOT NULL,
  digest text NOT NULL,
  labels jsonb NOT NULL,
  content bytea NOT NULL,
  PRIMARY KEY (tenant, id)
);
CREATE INDEX IF NOT EXISTS repocausal_artifacts_tenant_time ON repocausal_artifacts (tenant, quarantined_at DESC);
`;

const migrated = new Set<string>();

export interface RateLimitSnapshot { allowed: boolean; remaining: number; resetAt: number; limit: number }
export interface PostgresLedgerEntry {
  sequence: number;
  at: string;
  kind: string;
  actor: string;
  tenant: string;
  subject: string;
  payloadHash: string;
  previousHash: string;
  entryHash: string;
  payload: unknown;
}
export interface PostgresArtifactMetadata {
  tenant: string;
  id: string;
  filename: string;
  bytes: number;
  kind: string;
  mediaType: string;
  source: string;
  quarantinedAt: string;
  digest: string;
  labels: Record<string, string>;
}
export interface PostgresArtifact extends PostgresArtifactMetadata { content: Buffer }

export class PostgresCoordination {
  constructor(private readonly db: SqlClient, private readonly now: () => number = Date.now) {}

  static async fromEnvironment(): Promise<PostgresCoordination | null> {
    const client = await getSqlClient();
    return client ? new PostgresCoordination(client) : null;
  }

  async migrate(url?: string): Promise<void> {
    const key = url ?? "default";
    if (migrated.has(key)) return;
    await runMigrations(this.db, "repocausal-coordination", [
      { version: "001-initial", statements: POSTGRES_COORDINATION_SCHEMA.split(";").map((item) => item.trim()).filter(Boolean).map((item) => `${item};`) },
      { version: "002-artifacts", statements: POSTGRES_ARTIFACT_SCHEMA.split(";").map((item) => item.trim()).filter(Boolean).map((item) => `${item};`) }
    ]);
    migrated.add(key);
  }

  async revokeSession(tokenHash: string, tenant: string, expiresAt: number): Promise<void> {
    await this.db.query(
      `INSERT INTO repocausal_revoked_sessions (token_hash, tenant, expires_at) VALUES ($1,$2,to_timestamp($3))
       ON CONFLICT (token_hash) DO UPDATE SET tenant=EXCLUDED.tenant, expires_at=GREATEST(repocausal_revoked_sessions.expires_at, EXCLUDED.expires_at)`,
      [tokenHash, tenant, expiresAt]
    );
  }

  async isSessionRevoked(tokenHash: string): Promise<boolean> {
    const result = await this.db.query<{ token_hash: string }>("SELECT token_hash FROM repocausal_revoked_sessions WHERE token_hash=$1 AND expires_at > to_timestamp($2)", [tokenHash, Math.floor(this.now() / 1000)]);
    return result.rows.length > 0;
  }

  async pruneRevokedSessions(): Promise<number> {
    const result = await this.db.query<{ token_hash: string }>("DELETE FROM repocausal_revoked_sessions WHERE expires_at <= to_timestamp($1) RETURNING token_hash", [Math.floor(this.now() / 1000)]);
    return result.rows.length;
  }

  async checkRateLimit(key: string, limit: number, windowMs: number): Promise<RateLimitSnapshot> {
    const now = this.now();
    const nowIso = new Date(now).toISOString();
    const nextReset = new Date(now + windowMs).toISOString();
    const result = await this.db.query<{ count: number; reset_at: string | Date }>(
      `INSERT INTO repocausal_rate_limits (key,count,reset_at) VALUES ($1,1,$3::timestamptz)
       ON CONFLICT (key) DO UPDATE SET
         count=CASE WHEN repocausal_rate_limits.reset_at <= $2::timestamptz THEN 1 ELSE repocausal_rate_limits.count+1 END,
         reset_at=CASE WHEN repocausal_rate_limits.reset_at <= $2::timestamptz THEN $3::timestamptz ELSE repocausal_rate_limits.reset_at END
       RETURNING count, reset_at`,
      [key, nowIso, nextReset]
    );
    const count = Number(result.rows[0]?.count ?? limit + 1);
    const resetAt = new Date(result.rows[0]?.reset_at ?? nextReset).getTime();
    return { allowed: count <= limit, remaining: Math.max(0, limit - count), resetAt, limit };
  }

  async checkAndRememberReplay(key: string, ttlMs: number): Promise<{ duplicate: boolean; expiresAt: string }> {
    const now = this.now();
    const expiresAt = new Date(now + ttlMs).toISOString();
    const inserted = await this.db.query<{ expires_at: string | Date }>(
      `INSERT INTO repocausal_webhook_replays (key,expires_at) VALUES ($1,$2::timestamptz)
       ON CONFLICT (key) DO UPDATE SET expires_at=EXCLUDED.expires_at WHERE repocausal_webhook_replays.expires_at <= $3::timestamptz
       RETURNING expires_at`,
      [key, expiresAt, new Date(now).toISOString()]
    );
    if (inserted.rows[0]) return { duplicate: false, expiresAt: new Date(inserted.rows[0].expires_at).toISOString() };
    const existing = await this.db.query<{ expires_at: string | Date }>("SELECT expires_at FROM repocausal_webhook_replays WHERE key=$1", [key]);
    return { duplicate: true, expiresAt: new Date(existing.rows[0]?.expires_at ?? expiresAt).toISOString() };
  }

  async getQueueControl(scope: string): Promise<{ paused: boolean; reason: string | null; actor: string | null; updatedAt: string } | null> {
    const result = await this.db.query<{ paused: boolean; reason: string | null; actor: string | null; updated_at: string | Date }>("SELECT paused, reason, actor, updated_at FROM repocausal_queue_control WHERE scope=$1", [scope]);
    const row = result.rows[0];
    return row ? { paused: row.paused, reason: row.reason, actor: row.actor, updatedAt: new Date(row.updated_at).toISOString() } : null;
  }

  async setQueueControl(scope: string, input: { paused: boolean; reason?: string | null }, actor: string): Promise<{ paused: boolean; reason: string | null; actor: string | null; updatedAt: string }> {
    const reason = input.reason?.slice(0, 500) ?? null;
    const result = await this.db.query<{ paused: boolean; reason: string | null; actor: string | null; updated_at: string | Date }>(
      `INSERT INTO repocausal_queue_control (scope,paused,reason,actor,updated_at) VALUES ($1,$2,$3,$4,now())
       ON CONFLICT (scope) DO UPDATE SET paused=EXCLUDED.paused, reason=EXCLUDED.reason, actor=EXCLUDED.actor, updated_at=EXCLUDED.updated_at
       RETURNING paused, reason, actor, updated_at`,
      [scope, input.paused, reason, actor]
    );
    const row = result.rows[0];
    return { paused: row.paused, reason: row.reason, actor: row.actor, updatedAt: new Date(row.updated_at).toISOString() };
  }

  async deleteQueueControl(scope: string): Promise<boolean> {
    const result = await this.db.query<{ scope: string }>("DELETE FROM repocausal_queue_control WHERE scope=$1 RETURNING scope", [scope]);
    return result.rows.length > 0;
  }

  async appendEvidence(input: { kind: string; actor: string; tenant: string; subject: string; payload: unknown }): Promise<PostgresLedgerEntry> {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const previous = await this.db.query<{ sequence: number; entry_hash: string }>("SELECT sequence, entry_hash FROM repocausal_evidence_ledger ORDER BY sequence DESC LIMIT 1");
      const payloadHash = sha256(stableStringify(input.payload));
      const base = {
        sequence: (previous.rows[0]?.sequence ?? 0) + 1,
        at: new Date(this.now()).toISOString(),
        kind: input.kind,
        actor: input.actor,
        tenant: input.tenant,
        subject: input.subject,
        payloadHash,
        previousHash: previous.rows[0]?.entry_hash ?? "GENESIS",
        payload: input.payload
      };
      const entry: PostgresLedgerEntry = { ...base, entryHash: sha256(stableStringify(base)) };
      try {
        await this.db.query(
          `INSERT INTO repocausal_evidence_ledger (sequence,at,kind,actor,tenant,subject,payload_hash,previous_hash,entry_hash,payload)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb)`,
          [entry.sequence, entry.at, entry.kind, entry.actor, entry.tenant, entry.subject, entry.payloadHash, entry.previousHash, entry.entryHash, JSON.stringify(entry.payload)]
        );
        return entry;
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
      }
    }
    throw new Error("Evidence ledger contention retry limit reached");
  }

  async readEvidence(): Promise<PostgresLedgerEntry[]> {
    const result = await this.db.query<{ sequence: number; at: string | Date; kind: string; actor: string; tenant: string; subject: string; payload_hash: string; previous_hash: string; entry_hash: string; payload: unknown }>("SELECT * FROM repocausal_evidence_ledger ORDER BY sequence");
    return result.rows.map((row) => ({ sequence: row.sequence, at: new Date(row.at).toISOString(), kind: row.kind, actor: row.actor, tenant: row.tenant, subject: row.subject, payloadHash: row.payload_hash, previousHash: row.previous_hash, entryHash: row.entry_hash, payload: row.payload }));
  }

  async putCausalMemory(input: { id: string; tenant: string; rememberedAt: string; document: unknown }): Promise<void> {
    await this.db.query(
      `INSERT INTO repocausal_causal_memory (id,tenant,remembered_at,document) VALUES ($1,$2,$3::timestamptz,$4::jsonb)
       ON CONFLICT (id) DO UPDATE SET tenant=EXCLUDED.tenant, remembered_at=EXCLUDED.remembered_at, document=EXCLUDED.document`,
      [input.id, input.tenant, input.rememberedAt, JSON.stringify(input.document)]
    );
    await this.db.query(
      `DELETE FROM repocausal_causal_memory WHERE tenant=$1 AND id NOT IN (
         SELECT id FROM repocausal_causal_memory WHERE tenant=$1 ORDER BY remembered_at DESC LIMIT 2000
       )`,
      [input.tenant]
    );
  }

  async listCausalMemory(tenant: string): Promise<Array<{ id: string; tenant: string; rememberedAt: string; document: unknown }>> {
    const result = await this.db.query<{ id: string; tenant: string; remembered_at: string | Date; document: unknown }>("SELECT id,tenant,remembered_at,document FROM repocausal_causal_memory WHERE tenant=$1 ORDER BY remembered_at DESC", [tenant]);
    return result.rows.map((row) => ({ id: row.id, tenant: row.tenant, rememberedAt: new Date(row.remembered_at).toISOString(), document: row.document }));
  }

  async deleteCausalMemory(tenant: string): Promise<number> {
    const result = await this.db.query<{ id: string }>("DELETE FROM repocausal_causal_memory WHERE tenant=$1 RETURNING id", [tenant]);
    return result.rows.length;
  }

  async saveSamlCache(key: string, value: string, expiresAtMs: number): Promise<boolean> {
    const result = await this.db.query<{ key: string }>(
      `INSERT INTO repocausal_saml_cache (key,value,created_at,expires_at) VALUES ($1,$2,to_timestamp($3),to_timestamp($4))
       ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, created_at=EXCLUDED.created_at, expires_at=EXCLUDED.expires_at
       WHERE repocausal_saml_cache.expires_at <= to_timestamp($3) RETURNING key`,
      [key, value, Math.floor(this.now() / 1000), Math.floor(expiresAtMs / 1000)]
    );
    return result.rows.length > 0;
  }

  async getSamlCache(key: string): Promise<string | null> {
    const result = await this.db.query<{ value: string }>("SELECT value FROM repocausal_saml_cache WHERE key=$1 AND expires_at > to_timestamp($2)", [key, Math.floor(this.now() / 1000)]);
    return result.rows[0]?.value ?? null;
  }

  async removeSamlCache(key: string): Promise<void> {
    await this.db.query("DELETE FROM repocausal_saml_cache WHERE key=$1", [key]);
  }

  async consumeSamlCache(key: string): Promise<string | null> {
    const result = await this.db.query<{ value: string; expires_at: string | Date }>("DELETE FROM repocausal_saml_cache WHERE key=$1 RETURNING value, expires_at", [key]);
    const row = result.rows[0];
    return row && new Date(row.expires_at).getTime() > this.now() ? row.value : null;
  }

  async pruneExpired(): Promise<{ revokedSessions: number; rateLimits: number; webhookReplays: number; samlCache: number }> {
    const now = Math.floor(this.now() / 1000);
    const [revoked, rates, replays, saml] = await Promise.all([
      this.db.query<{ token_hash: string }>("DELETE FROM repocausal_revoked_sessions WHERE expires_at <= to_timestamp($1) RETURNING token_hash", [now]),
      this.db.query<{ key: string }>("DELETE FROM repocausal_rate_limits WHERE reset_at <= to_timestamp($1) RETURNING key", [now]),
      this.db.query<{ key: string }>("DELETE FROM repocausal_webhook_replays WHERE expires_at <= to_timestamp($1) RETURNING key", [now]),
      this.db.query<{ key: string }>("DELETE FROM repocausal_saml_cache WHERE expires_at <= to_timestamp($1) RETURNING key", [now])
    ]);
    return { revokedSessions: revoked.rows.length, rateLimits: rates.rows.length, webhookReplays: replays.rows.length, samlCache: saml.rows.length };
  }

  async getConfiguration(scope: string): Promise<unknown | null> {
    const result = await this.db.query<{ document: unknown }>("SELECT document FROM repocausal_configuration WHERE scope=$1", [scope]);
    return result.rows[0]?.document ?? null;
  }

  async updateConfiguration<T>(scope: string, initial: T, update: (current: T) => T): Promise<T> {
    return this.transaction(async (client) => {
      await client.query("INSERT INTO repocausal_configuration (scope,document,updated_at) VALUES ($1,$2::jsonb,now()) ON CONFLICT (scope) DO NOTHING", [scope, JSON.stringify(initial)]);
      const result = await client.query<{ document: T }>("SELECT document FROM repocausal_configuration WHERE scope=$1 FOR UPDATE", [scope]);
      const next = update(result.rows[0].document);
      await client.query("UPDATE repocausal_configuration SET document=$2::jsonb, updated_at=now() WHERE scope=$1", [scope, JSON.stringify(next)]);
      return next;
    });
  }

  async reserveRequest(ceiling: number, usedSeed: number): Promise<number> {
    if (!Number.isInteger(ceiling) || ceiling < 1) throw new Error("Request ceiling must be a positive integer");
    return this.transaction(async (client) => {
      await client.query("SELECT pg_advisory_xact_lock($1::bigint)", [BigInt(`0x${sha256("request-budget").slice(0, 15)}`).toString()]);
      const count = await client.query<{ count: number }>("SELECT count(*)::int AS count FROM repocausal_request_budget");
      if (Number(count.rows[0]?.count ?? 0) === 0 && usedSeed > 0) {
        await client.query("INSERT INTO repocausal_request_budget (slot,reserved_at,owner) SELECT value, now(), 'ledger-seed' FROM generate_series(1,$1) AS value ON CONFLICT DO NOTHING", [Math.min(ceiling, usedSeed)]);
      }
      const free = await client.query<{ slot: number }>(
        `SELECT candidate.slot FROM generate_series(1,$1) AS candidate(slot)
         WHERE NOT EXISTS (SELECT 1 FROM repocausal_request_budget AS reserved WHERE reserved.slot=candidate.slot)
         ORDER BY candidate.slot LIMIT 1`,
        [ceiling]
      );
      const slot = free.rows[0]?.slot;
      if (!slot) throw new Error(`Configured limit of ${ceiling} Savant attempts reached`);
      await client.query("INSERT INTO repocausal_request_budget (slot,reserved_at,owner) VALUES ($1,now(),$2)", [slot, `${process.pid}@${runtimeConfig().hostname}`]);
      return slot;
    });
  }

  async getAnalysisCache(key: string): Promise<unknown | null> {
    const result = await this.db.query<{ record: unknown }>("SELECT record FROM repocausal_analysis_cache WHERE cache_key=$1", [key]);
    return result.rows[0]?.record ?? null;
  }

  async putAnalysisCache(key: string, createdAt: string, record: unknown): Promise<void> {
    await this.db.query(
      `INSERT INTO repocausal_analysis_cache (cache_key,created_at,record) VALUES ($1,$2::timestamptz,$3::jsonb)
       ON CONFLICT (cache_key) DO UPDATE SET created_at=EXCLUDED.created_at, record=EXCLUDED.record`,
      [key, createdAt, JSON.stringify(record)]
    );
  }

  async listAnalysisCache(): Promise<unknown[]> {
    const result = await this.db.query<{ record: unknown }>("SELECT record FROM repocausal_analysis_cache ORDER BY created_at DESC");
    return result.rows.map((row) => row.record);
  }

  async putArtifact(input: PostgresArtifactMetadata & { content: Buffer }): Promise<PostgresArtifactMetadata> {
    await this.db.query(
      `INSERT INTO repocausal_artifacts (tenant,id,filename,bytes,kind,media_type,source,quarantined_at,digest,labels,content)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8::timestamptz,$9,$10::jsonb,$11) ON CONFLICT (tenant,id) DO NOTHING`,
      [input.tenant, input.id, input.filename, input.bytes, input.kind, input.mediaType, input.source, input.quarantinedAt, input.digest, JSON.stringify(input.labels), input.content]
    );
    return (await this.getArtifact(input.tenant, input.id)) ?? input;
  }

  async getArtifact(tenant: string, id: string, includeContent = false): Promise<PostgresArtifact | PostgresArtifactMetadata | null> {
    const result = await this.db.query<ArtifactRow>(`SELECT ${includeContent ? artifactColumnsWithContent : artifactColumns} FROM repocausal_artifacts WHERE tenant=$1 AND id=$2`, [tenant, id]);
    return result.rows[0] ? artifactFromRow(result.rows[0], includeContent) : null;
  }

  async listArtifacts(tenant: string): Promise<PostgresArtifactMetadata[]> {
    const result = await this.db.query<ArtifactRow>(`SELECT ${artifactColumns} FROM repocausal_artifacts WHERE tenant=$1 ORDER BY quarantined_at DESC, id`, [tenant]);
    return result.rows.map((row) => artifactFromRow(row, false) as PostgresArtifactMetadata);
  }

  async exportArtifacts(tenant: string): Promise<PostgresArtifact[]> {
    const result = await this.db.query<ArtifactRow>(`SELECT ${artifactColumnsWithContent} FROM repocausal_artifacts WHERE tenant=$1 ORDER BY quarantined_at DESC, id`, [tenant]);
    return result.rows.map((row) => artifactFromRow(row, true) as PostgresArtifact);
  }

  async deleteArtifacts(tenant: string): Promise<number> {
    const result = await this.db.query<{ id: string }>("DELETE FROM repocausal_artifacts WHERE tenant=$1 RETURNING id", [tenant]);
    return result.rows.length;
  }

  async pruneArtifacts(cutoffMs: number, tenant?: string): Promise<number> {
    const result = await this.db.query<{ id: string }>(
      "DELETE FROM repocausal_artifacts WHERE quarantined_at < to_timestamp($1) AND ($2::text IS NULL OR tenant=$2) RETURNING id",
      [Math.floor(cutoffMs / 1000), tenant ?? null]
    );
    return result.rows.length;
  }

  private async transaction<T>(operation: (client: SqlClient) => Promise<T>): Promise<T> {
    if (this.db.transaction) return this.db.transaction(operation);
    await this.db.query("BEGIN");
    try {
      const result = await operation(this.db);
      await this.db.query("COMMIT");
      return result;
    } catch (error) {
      await this.db.query("ROLLBACK").catch(() => undefined);
      throw error;
    }
  }
}

function isUniqueViolation(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && "code" in error && (error as { code?: string }).code === "23505");
}

const artifactColumns = "tenant,id,filename,bytes,kind,media_type,source,quarantined_at,digest,labels";
const artifactColumnsWithContent = `${artifactColumns}, content`;
interface ArtifactRow { tenant: string; id: string; filename: string; bytes: number; kind: string; media_type: string; source: string; quarantined_at: string | Date; digest: string; labels: Record<string, string>; content?: Buffer | Uint8Array }

function artifactFromRow(row: ArtifactRow, includeContent: boolean): PostgresArtifact | PostgresArtifactMetadata {
  const metadata: PostgresArtifactMetadata = {
    tenant: row.tenant,
    id: row.id,
    filename: row.filename,
    bytes: Number(row.bytes),
    kind: row.kind,
    mediaType: row.media_type,
    source: row.source,
    quarantinedAt: new Date(row.quarantined_at).toISOString(),
    digest: row.digest,
    labels: row.labels
  };
  return includeContent ? { ...metadata, content: Buffer.from(row.content ?? []) } : metadata;
}
