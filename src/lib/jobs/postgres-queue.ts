import { randomUUID } from "node:crypto";
import type { SqlClient } from "@/lib/intake/postgres-store";
import { heartbeatLease, JobSchema, type DurableJobQueue, type JobApprovalSummary, type JobQueueSnapshot, type JobQueueSummary, type JobRecord, type WorkerOptions } from "./durable-queue";
import { runMigrations } from "@/lib/db/migrations";

export const POSTGRES_JOB_SCHEMA = `
CREATE TABLE IF NOT EXISTS causehound_jobs (
  id uuid PRIMARY KEY,
  type text NOT NULL,
  tenant text NOT NULL,
  payload jsonb NOT NULL,
  priority integer NOT NULL DEFAULT 0,
  status text NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 3,
  available_at timestamptz NOT NULL,
  lease_until timestamptz,
  locked_by text,
  last_error text,
  result jsonb,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS causehound_jobs_claim ON causehound_jobs (status, available_at, created_at);
CREATE INDEX IF NOT EXISTS causehound_jobs_tenant ON causehound_jobs (tenant, created_at DESC);
`;

interface JobRow {
  id: string; type: string; tenant: string; payload: unknown; priority: number; status: JobRecord["status"];
  attempts: number; max_attempts: number; available_at: string | Date; lease_until: string | Date | null;
  locked_by: string | null; last_error: string | null; result: unknown; created_at: string | Date; updated_at: string | Date;
}

export class PostgresJobQueue implements DurableJobQueue {
  constructor(private readonly db: SqlClient) {}

  async migrate(): Promise<void> {
    await runMigrations(this.db, "causehound-jobs", [
      { version: "001-initial", statements: POSTGRES_JOB_SCHEMA.split(";").map((item) => item.trim()).filter(Boolean).map((item) => `${item};`) },
      { version: "002-stream-index", statements: ["CREATE INDEX IF NOT EXISTS causehound_jobs_tenant_updated ON causehound_jobs (tenant, updated_at DESC);"] },
      { version: "003-approval-index", statements: ["CREATE INDEX IF NOT EXISTS causehound_jobs_awaiting_approval ON causehound_jobs (tenant, updated_at DESC) WHERE status <> 'dead' AND payload->>'stage' = 'awaiting-approval';"] }
    ]);
  }

  async enqueue(input: { type: string; tenant: string; payload: unknown; maxAttempts?: number; availableAt?: string; priority?: number }): Promise<JobRecord> {
    const now = new Date().toISOString();
    const result = await this.db.query<JobRow>(`
      INSERT INTO causehound_jobs (id,type,tenant,payload,priority,status,attempts,max_attempts,available_at,lease_until,locked_by,last_error,result,created_at,updated_at)
      VALUES ($1,$2,$3,$4::jsonb,$5,'queued',0,$6,$7,NULL,NULL,NULL,NULL,$8,$8) RETURNING *`,
      [randomUUID(), input.type, input.tenant, JSON.stringify(input.payload), input.priority ?? 0, input.maxAttempts ?? 3, input.availableAt ?? now, now]);
    return rowToJob(result.rows[0]);
  }

  async list(): Promise<JobRecord[]> {
    const result = await this.db.query<JobRow>("SELECT * FROM causehound_jobs ORDER BY created_at, id");
    return result.rows.map(rowToJob);
  }

  async listByIncident(options: { tenant: string; incidentId: string; statuses?: JobRecord["status"][] }): Promise<JobRecord[]> {
    const statuses = options.statuses?.length ? options.statuses : null;
    const result = await this.db.query<JobRow>(
      `SELECT * FROM causehound_jobs
       WHERE tenant=$1 AND payload->>'incidentId'=$2
         AND ($3::text[] IS NULL OR status = ANY($3::text[]))
       ORDER BY created_at, id`,
      [options.tenant, options.incidentId, statuses]
    );
    return result.rows.map(rowToJob);
  }

  async snapshot(options: { tenant?: string; limit?: number } = {}): Promise<JobQueueSnapshot> {
    const limit = Math.max(1, Math.min(500, options.limit ?? 100));
    const [counts, jobs] = await Promise.all([
      this.db.query<{ status: string; count: number }>("SELECT status, count(*)::int AS count FROM causehound_jobs WHERE ($1::text IS NULL OR tenant=$1) GROUP BY status", [options.tenant ?? null]),
      this.db.query<JobRow>("SELECT * FROM causehound_jobs WHERE ($1::text IS NULL OR tenant=$1) ORDER BY updated_at DESC, id LIMIT $2", [options.tenant ?? null, limit])
    ]);
    return {
      counts: Object.fromEntries(counts.rows.map((row) => [row.status, Number(row.count)])),
      jobs: jobs.rows.map(rowToJob)
    };
  }

  async summary(): Promise<JobQueueSummary> {
    const [counts, active, approvals] = await Promise.all([
      this.db.query<{ tenant: string; status: string; count: number }>("SELECT tenant, status, count(*)::int AS count FROM causehound_jobs GROUP BY tenant, status"),
      this.db.query<{ tenant: string; oldest: string | Date }>("SELECT tenant, min(created_at) AS oldest FROM causehound_jobs WHERE status IN ('queued','running') GROUP BY tenant"),
      this.db.query<{ tenant: string; count: number; oldest: string | Date }>("SELECT tenant, count(*)::int AS count, min(created_at) AS oldest FROM causehound_jobs WHERE status <> 'dead' AND payload->>'stage' = 'awaiting-approval' GROUP BY tenant")
    ]);
    const countsByTenant: Record<string, Record<string, number>> = {};
    for (const row of counts.rows) {
      const tenantCounts = countsByTenant[row.tenant] ?? {};
      tenantCounts[row.status] = Number(row.count);
      countsByTenant[row.tenant] = tenantCounts;
    }
    return {
      countsByTenant,
      oldestActiveByTenant: Object.fromEntries(active.rows.map((row) => [row.tenant, iso(row.oldest)])),
      approvalsByTenant: Object.fromEntries(approvals.rows.map((row) => [row.tenant, { count: Number(row.count), oldestAt: iso(row.oldest) }]))
    };
  }

  async listApprovals(options: { tenant?: string; limit?: number } = {}): Promise<JobApprovalSummary[]> {
    const limit = Math.max(1, Math.min(500, Math.floor(options.limit ?? 200)));
    const result = await this.db.query<{ id: string; tenant: string; incident_id: string; updated_at: string | Date }>(
      `SELECT id, tenant, payload->>'incidentId' AS incident_id, updated_at
       FROM causehound_jobs
       WHERE ($1::text IS NULL OR tenant=$1)
         AND status <> 'dead'
         AND payload->>'stage' = 'awaiting-approval'
         AND COALESCE(payload->>'incidentId', '') <> ''
       ORDER BY updated_at DESC, id
       LIMIT $2`,
      [options.tenant ?? null, limit]
    );
    return result.rows.map((row) => ({ jobId: row.id, tenant: row.tenant, incidentId: row.incident_id, updatedAt: iso(row.updated_at) }));
  }

  async get(id: string): Promise<JobRecord | null> {
    if (!/^[a-f0-9-]{36}$/.test(id)) return null;
    const result = await this.db.query<JobRow>("SELECT * FROM causehound_jobs WHERE id=$1", [id]);
    return result.rows[0] ? rowToJob(result.rows[0]) : null;
  }

  async claim(options: WorkerOptions = {}): Promise<JobRecord | null> {
    const workerId = options.workerId ?? `worker-${process.pid}`;
    const leaseMs = options.leaseMs ?? 60_000;
    await this.db.query(
      "UPDATE causehound_jobs SET status='dead', last_error=COALESCE(last_error, 'maximum attempts exhausted'), locked_by=NULL, lease_until=NULL, updated_at=now() WHERE status IN ('queued','running') AND attempts >= max_attempts AND (status='queued' OR lease_until IS NULL OR lease_until < now()) AND ($1::text IS NULL OR tenant=$1)",
      [options.tenant ?? null]
    );
    const result = await this.db.query<JobRow>(`
      WITH candidate AS (
        SELECT id FROM causehound_jobs
        WHERE status IN ('queued','running') AND available_at <= now()
          AND ($3::text IS NULL OR tenant=$3)
          AND (status='queued' OR lease_until IS NULL OR lease_until < now())
          AND attempts < max_attempts
        ORDER BY priority + LEAST(20, GREATEST(0, EXTRACT(EPOCH FROM (now() - created_at)) / 3600)) DESC, created_at, id
        FOR UPDATE SKIP LOCKED LIMIT 1
      )
      UPDATE causehound_jobs AS job SET
        status='running', attempts=job.attempts+1, locked_by=$1,
        lease_until=now()+($2 * interval '1 millisecond'), updated_at=now()
      FROM candidate WHERE job.id=candidate.id RETURNING job.*`, [workerId, leaseMs, options.tenant ?? null]);
    return result.rows[0] ? rowToJob(result.rows[0]) : null;
  }

  async cancel(id: string, reason = "cancelled by operator"): Promise<JobRecord | null> {
    const result = await this.db.query<JobRow>("UPDATE causehound_jobs SET status='dead', last_error=left($2,4000), locked_by=NULL, lease_until=NULL, updated_at=now() WHERE id=$1 AND status IN ('queued','running') RETURNING *", [id, reason]);
    return result.rows[0] ? rowToJob(result.rows[0]) : null;
  }

  async exportTenant(tenant: string): Promise<JobRecord[]> {
    const result = await this.db.query<JobRow>("SELECT * FROM causehound_jobs WHERE tenant=$1 ORDER BY created_at, id", [tenant]);
    return result.rows.map(rowToJob);
  }

  async deleteTenant(tenant: string): Promise<number> {
    const result = await this.db.query<{ id: string }>("DELETE FROM causehound_jobs WHERE tenant=$1 RETURNING id", [tenant]);
    return result.rows.length;
  }

  async pruneCompleted(retentionDays: number): Promise<number> {
    if (!Number.isFinite(retentionDays) || retentionDays < 1) throw new Error("Retention must be at least one day");
    const result = await this.db.query("DELETE FROM causehound_jobs WHERE status IN ('succeeded','dead') AND updated_at < now() - ($1 * interval '1 day') AND NOT (status='succeeded' AND payload->>'stage' = 'awaiting-approval') RETURNING id", [retentionDays]);
    return result.rows.length;
  }

  async heartbeat(id: string, workerId: string, leaseMs = 60_000): Promise<JobRecord | null> {
    const result = await this.db.query<JobRow>("UPDATE causehound_jobs SET lease_until=now()+($3 * interval '1 millisecond'), updated_at=now() WHERE id=$1 AND locked_by=$2 AND status='running' RETURNING *", [id, workerId, leaseMs]);
    return result.rows[0] ? rowToJob(result.rows[0]) : null;
  }

  async succeed(id: string, workerId: string, result: unknown = null): Promise<JobRecord | null> {
    const updated = await this.db.query<JobRow>("UPDATE causehound_jobs SET status='succeeded', result=$3::jsonb, locked_by=NULL, lease_until=NULL, updated_at=now() WHERE id=$1 AND locked_by=$2 AND status='running' RETURNING *", [id, workerId, JSON.stringify(result)]);
    return updated.rows[0] ? rowToJob(updated.rows[0]) : null;
  }

  async fail(id: string, workerId: string, error: string): Promise<JobRecord | null> {
    const result = await this.db.query<JobRow>(`
      UPDATE causehound_jobs SET
        status=CASE WHEN attempts >= max_attempts THEN 'dead' ELSE 'queued' END,
        available_at=CASE WHEN attempts >= max_attempts THEN available_at ELSE now()+(least(60000, power(2,greatest(0,attempts-1))*1000) * interval '1 millisecond') END,
        locked_by=NULL, lease_until=NULL, last_error=left($3,4000), updated_at=now()
      WHERE id=$1 AND locked_by=$2 AND status='running' RETURNING *`, [id, workerId, error]);
    return result.rows[0] ? rowToJob(result.rows[0]) : null;
  }

  async runOnce<T>(handler: (job: JobRecord) => Promise<T>, options: WorkerOptions = {}): Promise<{ job: JobRecord; outcome: "succeeded" | "failed" | "empty"; result?: T; error?: string }> {
    const job = await this.claim(options);
    if (!job) return { job: null as never, outcome: "empty" };
    const stopHeartbeat = heartbeatLease(this, job, options.leaseMs ?? 60_000);
    try {
      const result = await handler(job);
      const completed = await this.succeed(job.id, job.lockedBy!, result);
      return completed
        ? { job: completed, outcome: "succeeded", result }
        : { job, outcome: "failed", error: "Job lease was lost before completion" };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const failed = await this.fail(job.id, job.lockedBy!, message);
      return { job: failed ?? job, outcome: "failed", error: message };
    } finally {
      await stopHeartbeat();
    }
  }
}

function rowToJob(row: JobRow): JobRecord {
  return JobSchema.parse({
    id: row.id, type: row.type, tenant: row.tenant, payload: row.payload, priority: row.priority, status: row.status,
    attempts: row.attempts, maxAttempts: row.max_attempts, availableAt: iso(row.available_at),
    leaseUntil: row.lease_until ? iso(row.lease_until) : null, lockedBy: row.locked_by, lastError: row.last_error,
    result: row.result, createdAt: iso(row.created_at), updatedAt: iso(row.updated_at)
  });
}

function iso(value: string | Date): string {
  return value instanceof Date ? value.toISOString() : value;
}
