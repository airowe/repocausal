import { describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { PostgresJobQueue } from "@/lib/jobs/postgres-queue";
import type { SqlClient } from "@/lib/intake/postgres-store";

describe("embedded PostgreSQL Huse queue", () => {
  it("leases, completes, dead-letters and prunes real SQL rows", async () => {
    const db = new PGlite();
    const client: SqlClient = {
      query: async (text, values) => {
        const result = await db.query(text, values);
        return { rows: result.rows as never, rowCount: result.affectedRows ?? null };
      }
    };
    const queue = new PostgresJobQueue(client);
    const tenant = `queue-${process.pid}`;
    try {
      await queue.migrate();
      const high = await queue.enqueue({ type: "inspect", tenant, payload: { stage: "received" }, priority: 90 });
      await queue.enqueue({ type: "inspect", tenant, payload: { stage: "queued" }, priority: 1 });
      await queue.enqueue({ type: "inspect", tenant: "other", payload: {}, priority: 100 });
      const claimed = await queue.claim({ workerId: "worker", tenant });
      expect(claimed?.id).toBe(high.id);
      expect(claimed?.attempts).toBe(1);
      const completed = await queue.succeed(claimed!.id, "worker", { ok: true });
      expect(completed?.status).toBe("succeeded");
      expect(completed?.result).toEqual({ ok: true });

      const failing = await queue.enqueue({ type: "inspect", tenant, payload: {}, maxAttempts: 1, priority: 50 });
      const leased = await queue.claim({ workerId: "worker", tenant });
      expect(leased?.id).toBe(failing.id);
      expect((await queue.fail(leased!.id, "worker", "boom"))?.status).toBe("dead");

      await db.query("UPDATE repocausal_jobs SET updated_at=now()-interval '40 days' WHERE tenant=$1 AND status IN ('succeeded','dead')", [tenant]);
      expect(await queue.pruneCompleted(30)).toBe(2);
    } finally {
      await db.close();
    }
  }, 30_000);
});
