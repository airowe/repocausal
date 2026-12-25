import { describe, expect, it } from "vitest";
import { PostgresJobQueue, POSTGRES_JOB_SCHEMA } from "@/lib/jobs/postgres-queue";
import type { SqlClient } from "@/lib/intake/postgres-store";

class FakeSql implements SqlClient {
  calls: Array<{ text: string; values?: unknown[] }> = [];
  constructor(private readonly responder: (text: string) => unknown[] = () => []) {}
  async query<T = Record<string, unknown>>(text: string, values?: unknown[]) {
    this.calls.push({ text, values });
    return { rows: this.responder(text) as T[], rowCount: null };
  }
}

const now = new Date().toISOString();
const row = { id: "12345678-1234-1234-1234-123456789abc", type: "commander", tenant: "acme", payload: { stage: "received" }, status: "running", attempts: 1, max_attempts: 3, available_at: now, lease_until: now, locked_by: "worker", last_error: null, result: null, created_at: now, updated_at: now };

describe("PostgreSQL job queue", () => {
  it("declares the schema and enqueues with a generated UUID", async () => {
    const sql = new FakeSql((text) => text.includes("INSERT INTO causehound_jobs") ? [{ ...row, status: "queued", attempts: 0 }] : []);
    const job = await new PostgresJobQueue(sql).enqueue({ type: "commander", tenant: "acme", payload: { stage: "received" } });
    expect(job.status).toBe("queued");
    expect(POSTGRES_JOB_SCHEMA).toContain("CREATE TABLE IF NOT EXISTS causehound_jobs");
    expect(sql.calls[0].values?.[2]).toBe("acme");
  });

  it("claims with SKIP LOCKED and records a successful handler result", async () => {
    const sql = new FakeSql((text) => text.includes("WITH candidate") ? [row] : text.includes("status='succeeded'") ? [{ ...row, status: "succeeded", result: { ok: true } }] : []);
    const queue = new PostgresJobQueue(sql);
    const claimed = await queue.claim({ workerId: "worker", leaseMs: 1000 });
    expect(claimed?.id).toBe(row.id);
    expect(sql.calls.some((call) => call.text.includes("FOR UPDATE SKIP LOCKED"))).toBe(true);
    expect(sql.calls.some((call) => call.text.includes("ORDER BY priority + LEAST(20"))).toBe(true);
    expect(sql.calls[0].text).toContain("maximum attempts exhausted");
    const run = await queue.runOnce(async () => ({ ok: true }), { workerId: "worker" });
    expect(run.outcome).toBe("succeeded");
    expect(run.result).toEqual({ ok: true });
  });

  it("prunes terminal jobs by age", async () => {
    const sql = new FakeSql((text) => text.includes("DELETE FROM causehound_jobs") ? [{ id: row.id }] : []);
    expect(await new PostgresJobQueue(sql).pruneCompleted(30)).toBe(1);
    expect(sql.calls[0].text).toContain("status IN ('succeeded','dead')");
    expect(sql.calls[0].values).toEqual([30]);
  });

  it("builds a tenant-scoped snapshot with SQL counts and a bounded recent list", async () => {
    const sql = new FakeSql((text) => text.includes("GROUP BY status") ? [{ status: "queued", count: 3 }, { status: "running", count: 1 }] : text.includes("ORDER BY updated_at DESC") ? [row] : []);
    const snapshot = await new PostgresJobQueue(sql).snapshot({ tenant: "acme", limit: 25 });
    expect(snapshot.counts).toEqual({ queued: 3, running: 1 });
    expect(snapshot.jobs).toHaveLength(1);
    expect(sql.calls[0].values).toEqual(["acme"]);
    expect(sql.calls[1].values).toEqual(["acme", 25]);
  });

  it("keeps retry and dead-letter policy in SQL", async () => {
    const sql = new FakeSql(() => [{ ...row, status: "dead", last_error: "boom" }]);
    const failed = await new PostgresJobQueue(sql).fail(row.id, "worker", "boom");
    expect(failed?.status).toBe("dead");
    expect(sql.calls[0].text).toContain("CASE WHEN attempts >= max_attempts THEN 'dead'");
    expect(sql.calls[0].values).toEqual([row.id, "worker", "boom"]);
  });
});
