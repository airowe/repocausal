import { describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import type { SqlClient } from "@/lib/db/postgres";
import { PostgresCoordination } from "@/lib/persistence/postgres-coordination";

describe("embedded PostgreSQL coordination state", () => {
  it("serializes revocations, rate windows and webhook replay keys", async () => {
    const db = new PGlite();
    const client: SqlClient = { query: async (text, values) => { const result = await db.query(text, values); return { rows: result.rows as never, rowCount: result.affectedRows ?? null }; } };
    let now = Date.parse("2026-12-19T12:00:00Z");
    const coordination = new PostgresCoordination(client, () => now);
    try {
      await coordination.migrate(`coordination-${process.pid}`);
      await coordination.revokeSession("a".repeat(64), "acme", Math.floor(now / 1000) + 60);
      expect(await coordination.isSessionRevoked("a".repeat(64))).toBe(true);
      await coordination.revokeSession("b".repeat(64), "beta", Math.floor(now / 1000) - 1);
      expect(await coordination.pruneRevokedSessions()).toBe(1);

      expect(await coordination.checkRateLimit("webhook:acme", 2, 1_000)).toMatchObject({ allowed: true, remaining: 1 });
      expect(await coordination.checkRateLimit("webhook:acme", 2, 1_000)).toMatchObject({ allowed: true, remaining: 0 });
      expect(await coordination.checkRateLimit("webhook:acme", 2, 1_000)).toMatchObject({ allowed: false, remaining: 0 });
      now += 1_001;
      expect(await coordination.checkRateLimit("webhook:acme", 2, 1_000)).toMatchObject({ allowed: true, remaining: 1 });

      expect((await coordination.checkAndRememberReplay("delivery", 1_000)).duplicate).toBe(false);
      expect((await coordination.checkAndRememberReplay("delivery", 1_000)).duplicate).toBe(true);
      now += 1_001;
      expect((await coordination.checkAndRememberReplay("delivery", 1_000)).duplicate).toBe(false);

      expect(await coordination.getQueueControl("acme")).toBeNull();
      await coordination.setQueueControl("acme", { paused: true, reason: "maintenance" }, "admin");
      expect(await coordination.getQueueControl("acme")).toMatchObject({ paused: true, reason: "maintenance", actor: "admin" });
      await coordination.setQueueControl("beta", { paused: true }, "admin");
      expect(await coordination.deleteQueueControl("acme")).toBe(true);
      expect(await coordination.getQueueControl("acme")).toBeNull();
      expect((await coordination.getQueueControl("beta"))?.paused).toBe(true);

      await Promise.all(Array.from({ length: 5 }, (_, index) => coordination.appendEvidence({ kind: "review", actor: "admin", tenant: index % 2 ? "acme" : "beta", subject: `incident-${index}`, payload: { index } })));
      const ledger = await coordination.readEvidence();
      expect(ledger).toHaveLength(5);
      expect(ledger.map((entry) => entry.sequence)).toEqual([1, 2, 3, 4, 5]);
      for (let index = 1; index < ledger.length; index += 1) expect(ledger[index].previousHash).toBe(ledger[index - 1].entryHash);

      await coordination.putCausalMemory({ id: "memory-1", tenant: "acme", rememberedAt: new Date(now).toISOString(), document: { title: "first" } });
      await coordination.putCausalMemory({ id: "memory-1", tenant: "acme", rememberedAt: new Date(now + 1).toISOString(), document: { title: "updated" } });
      await coordination.putCausalMemory({ id: "memory-2", tenant: "beta", rememberedAt: new Date(now).toISOString(), document: { title: "other" } });
      expect(await coordination.listCausalMemory("acme")).toMatchObject([{ id: "memory-1", document: { title: "updated" } }]);
      expect(await coordination.deleteCausalMemory("acme")).toBe(1);
      expect(await coordination.listCausalMemory("beta")).toHaveLength(1);

      const cacheKey = "a".repeat(64);
      await coordination.putAnalysisCache(cacheKey, new Date(now).toISOString(), { cacheKey, value: "first" });
      await coordination.putAnalysisCache(cacheKey, new Date(now + 1).toISOString(), { cacheKey, value: "updated" });
      expect(await coordination.getAnalysisCache(cacheKey)).toEqual({ cacheKey, value: "updated" });
      expect(await coordination.listAnalysisCache()).toHaveLength(1);

      expect(await coordination.saveSamlCache("request-1", "value", now + 60_000)).toBe(true);
      expect(await coordination.saveSamlCache("request-1", "other", now + 60_000)).toBe(false);
      expect(await coordination.getSamlCache("request-1")).toBe("value");
      expect(await coordination.consumeSamlCache("request-1")).toBe("value");
      expect(await coordination.consumeSamlCache("request-1")).toBeNull();

      await coordination.updateConfiguration<Record<string, string>>("team-map", {}, (current) => ({ ...current, "acme-admins": "admin" }));
      await coordination.updateConfiguration<Record<string, string>>("team-map", {}, (current) => ({ ...current, "beta-viewers": "viewer" }));
      expect(await coordination.getConfiguration("team-map")).toEqual({ "acme-admins": "admin", "beta-viewers": "viewer" });

      expect(await coordination.reserveRequest(38, 36)).toBe(37);
      expect(await coordination.reserveRequest(38, 36)).toBe(38);
      await expect(coordination.reserveRequest(38, 36)).rejects.toThrow("38");

      await coordination.saveSamlCache("expiring", "value", now + 60_000);
      now += 10_000_000;
      expect(await coordination.pruneExpired()).toEqual({ revokedSessions: 1, rateLimits: 1, webhookReplays: 1, samlCache: 1 });
    } finally {
      await db.close();
    }
  }, 30_000);
  it("prunes an old evidence-ledger prefix with a checkpoint and continues sequence numbers", async () => {
    const db = new PGlite();
    const client: SqlClient = { query: async (text, values) => { const result = await db.query(text, values); return { rows: result.rows as never, rowCount: result.affectedRows ?? null }; } };
    let now = Date.parse("2026-01-01T00:00:00Z");
    const day = 86_400_000;
    const coordination = new PostgresCoordination(client, () => now);
    try {
      await coordination.migrate(`coordination-ledger-${process.pid}`);
      const first = await coordination.appendEvidence({ kind: "review", actor: "admin", tenant: "acme", subject: "first", payload: { first: true } });
      const second = await coordination.appendEvidence({ kind: "review", actor: "admin", tenant: "acme", subject: "second", payload: { second: true } });
      now += 8 * day;
      await coordination.appendEvidence({ kind: "review", actor: "admin", tenant: "acme", subject: "third", payload: { third: true } });
      now += 2 * day;
      const fourth = await coordination.appendEvidence({ kind: "review", actor: "admin", tenant: "acme", subject: "fourth", payload: { fourth: true } });

      const pruned = await coordination.pruneEvidenceBefore(now - 3 * day);
      expect(pruned).toMatchObject({ pruned: 2, retained: 2, prunedThroughSequence: 2, headHash: second.entryHash });
      expect(first.sequence).toBe(1);
      expect((await coordination.readEvidence()).map((entry) => entry.sequence)).toEqual([3, 4]);
      expect(await coordination.getEvidenceCheckpoint()).toMatchObject({ prunedEntries: 2, prunedThroughSequence: 2, headHash: second.entryHash });

      const fifth = await coordination.appendEvidence({ kind: "review", actor: "admin", tenant: "acme", subject: "fifth", payload: { fifth: true } });
      expect(fifth).toMatchObject({ sequence: 5, previousHash: fourth.entryHash });

      now += 20 * day;
      const all = await coordination.pruneEvidenceBefore(now);
      expect(all).toMatchObject({ pruned: 3, retained: 0, prunedThroughSequence: 5 });
      const sixth = await coordination.appendEvidence({ kind: "review", actor: "admin", tenant: "acme", subject: "sixth", payload: { sixth: true } });
      expect(sixth).toMatchObject({ sequence: 6, previousHash: fifth.entryHash });
    } finally {
      await db.close();
    }
  }, 30_000);

});
