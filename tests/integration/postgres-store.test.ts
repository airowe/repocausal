import { describe, expect, it } from "vitest";
import { normalizeIncident } from "@/lib/intake/normalize";
import { DataCipher } from "@/lib/security/data-cipher";
import { randomBytes } from "node:crypto";
import { POSTGRES_SCHEMA, PostgresIncidentStore, type SqlClient } from "@/lib/intake/postgres-store";

class FakeSql implements SqlClient {
  calls: Array<{ text: string; values?: unknown[] }> = [];
  transactionCalls = 0;
  rawBeginCalls = 0;
  private inTransaction = false;
  constructor(private readonly responder: (text: string, values?: unknown[]) => unknown[] = () => []) {}
  async transaction<T>(operation: (client: SqlClient) => Promise<T>): Promise<T> {
    this.transactionCalls += 1;
    this.inTransaction = true;
    try {
      await this.query("BEGIN");
      const result = await operation(this);
      await this.query("COMMIT");
      return result;
    } catch (error) {
      await this.query("ROLLBACK");
      throw error;
    } finally {
      this.inTransaction = false;
    }
  }
  async query<T = Record<string, unknown>>(text: string, values?: unknown[]) {
    if (text === "BEGIN" && !this.inTransaction) this.rawBeginCalls += 1;
    this.calls.push({ text, values });
    return { rows: this.responder(text, values) as T[], rowCount: null };
  }
}

describe("PostgreSQL incident store adapter", () => {
  it("declares the schema and sends tenant-scoped inserts under a transaction and advisory lock", async () => {
    const signal = normalizeIncident("generic", { id: "x", title: "t" });
    const now = new Date().toISOString();
    const document = { ...signal, id: "a".repeat(16), tenant: "acme", dedupeKey: "a".repeat(64), rawPayloadHash: "b".repeat(64), receivedAt: now, firstSeenAt: now, lastSeenAt: now, occurrences: 1, events: [], status: "new", mergedInto: null, statusHistory: [{ status: "new", at: now, by: "webhook" }], triage: { likelyMobile: false, hasStackTrace: false, requiresHumanReview: true, signalKinds: ["report"], suggestedQuery: "q", dedupeConfidence: "high" } };
    const sql = new FakeSql((text) => text.includes("INSERT INTO causehound_incidents") ? [{ document }] : []);
    const store = new PostgresIncidentStore(sql);
    await store.ingest(normalizeIncident("generic", { id: "x", title: "t" }), {}, "acme");
    expect(POSTGRES_SCHEMA).toContain("CREATE TABLE IF NOT EXISTS causehound_incidents");
    expect(sql.calls.some((call) => call.text.includes("pg_advisory_xact_lock"))).toBe(true);
    expect(sql.calls.some((call) => call.text.includes("FOR UPDATE"))).toBe(true);
    const insert = sql.calls.find((call) => call.text.includes("INSERT INTO causehound_incidents"));
    expect(insert?.values?.[1]).toBe("acme");
    expect(sql.calls.some((call) => call.text === "COMMIT")).toBe(true);
  });

  it("encrypts sensitive JSONB fields while returning a decrypted incident", async () => {
    const sql = new FakeSql((text, values) => text.includes("INSERT INTO causehound_incidents") ? [{ document: JSON.parse(String(values?.[7])) }] : []);
    const store = new PostgresIncidentStore(sql, new DataCipher(randomBytes(32)));
    const stored = await store.ingest(normalizeIncident("generic", { id: "sensitive-1", title: "Sensitive title", description: "Sensitive body" }), {}, "acme");
    expect(stored.title).toBe("Sensitive title");
    expect(stored.description).toBe("Sensitive body");
    const insert = sql.calls.find((call) => call.text.includes("INSERT INTO causehound_incidents"));
    const serialized = String(insert?.values?.[7]);
    expect(serialized).not.toContain("Sensitive title");
    expect(serialized).not.toContain("Sensitive body");
    expect(serialized).toContain("__causehound_encrypted");
  });

  it("reuses a legacy same-tenant identity instead of duplicating it after upgrade", async () => {
    const signal = normalizeIncident("generic", { id: "legacy", title: "Legacy" });
    const now = new Date().toISOString();
    const document = { ...signal, id: "e".repeat(16), tenant: "acme", dedupeKey: "f".repeat(64), rawPayloadHash: "0".repeat(64), receivedAt: now, firstSeenAt: now, lastSeenAt: now, occurrences: 1, events: [], status: "new", mergedInto: null, acknowledgedAt: null, acknowledgedBy: null, escalations: [], resolvedAt: null, resolvedBy: null, notes: [], statusHistory: [{ status: "new", at: now, by: "webhook" }], triage: { likelyMobile: false, hasStackTrace: false, requiresHumanReview: true, signalKinds: ["report"], suggestedQuery: "Legacy", dedupeConfidence: "high" } };
    const legacy = { id: "e".repeat(16), dedupe_key: "f".repeat(64), document };
    const sql = new FakeSql((text) => {
      if (text.includes("SELECT id, dedupe_key")) return [legacy];
      if (text.includes("UPDATE causehound_incidents")) return [{ document }];
      return [];
    });
    const stored = await new PostgresIncidentStore(sql).ingest(normalizeIncident("generic", { id: "legacy", title: "Legacy" }), {}, "acme");
    expect(stored.id).toBe(legacy.id);
    expect(stored.dedupeKey).toBe(legacy.dedupe_key);
    const update = sql.calls.find((call) => call.text.includes("UPDATE causehound_incidents"));
    expect(update?.values?.[0]).toBe(legacy.id);
    expect(update?.values?.[1]).toBe("acme");
    expect(sql.calls.some((call) => call.text.includes("INSERT INTO causehound_incidents"))).toBe(false);
  });

  it("passes tenant filters to read and locked update queries", async () => {
    const signal = normalizeIncident("generic", { id: "tenant-read", title: "Tenant-scoped document" });
    const now = new Date().toISOString();
    const document = {
      ...signal, id: "a".repeat(16), tenant: "acme", dedupeKey: "e".repeat(64), rawPayloadHash: "f".repeat(64),
      receivedAt: now, firstSeenAt: now, lastSeenAt: now, occurrences: 1, events: [], status: "new", mergedInto: null,
      statusHistory: [{ status: "new", at: now, by: "webhook" }],
      triage: { likelyMobile: false, hasStackTrace: false, requiresHumanReview: true, signalKinds: ["report"], suggestedQuery: "q", dedupeConfidence: "high" }
    };
    const sql = new FakeSql((text) => text.includes("SELECT document") || text.includes("UPDATE causehound_incidents") ? [{ document }] : []);
    const store = new PostgresIncidentStore(sql);
    await store.get("a".repeat(16), "acme").catch(() => null);
    expect(sql.calls[0].values).toEqual(["a".repeat(16), "acme"]);
    await store.updateStatus("a".repeat(16), "triaged", "owner", "acme");
    const select = sql.calls.find((call) => call.text.includes("SELECT document") && call.text.includes("FOR UPDATE"));
    expect(select?.values).toEqual(["a".repeat(16), "acme"]);
    const update = sql.calls.find((call) => call.text.includes("UPDATE causehound_incidents"));
    expect(update?.values?.[2]).toBe("triaged");
    expect(update?.values?.[3]).toBe("acme");
  });

  it("exports and archive-deletes a tenant transactionally", async () => {
    const signal = normalizeIncident("generic", { id: "tenant-1", title: "Tenant title" });
    const now = new Date().toISOString();
    const document = { ...signal, id: "b".repeat(16), tenant: "acme", dedupeKey: "c".repeat(64), rawPayloadHash: "d".repeat(64), receivedAt: now, firstSeenAt: now, lastSeenAt: now, occurrences: 1, events: [], status: "new", mergedInto: null, statusHistory: [{ status: "new", at: now, by: "webhook" }], triage: { likelyMobile: false, hasStackTrace: false, requiresHumanReview: true, signalKinds: ["report"], suggestedQuery: "q", dedupeConfidence: "high" } };
    const sql = new FakeSql((text) => {
      if (text.includes("SELECT document FROM causehound_incidents WHERE tenant=$1") && !text.includes("FOR UPDATE")) return [{ document }];
      if (text.includes("FOR UPDATE")) return [{ document }];
      return [];
    });
    const store = new PostgresIncidentStore(sql);
    expect(await store.exportTenant("acme")).toHaveLength(1);
    const deleted = await store.deleteTenant("acme", "admin@example.com");
    expect(deleted.deleted).toBe(1);
    expect(deleted.archivePath).toContain("causehound_tenant_archives");
    expect(sql.calls.some((call) => call.text.includes("INSERT INTO causehound_tenant_archives"))).toBe(true);
    expect(sql.calls.some((call) => call.text.includes("INSERT INTO causehound_audit_tenant_deletions"))).toBe(true);
    expect(sql.calls.some((call) => call.text === "COMMIT")).toBe(true);
    expect(sql.transactionCalls).toBe(1);
    expect(sql.rawBeginCalls).toBe(0);
  });

  it("rolls back tenant deletion on a failed audit insert", async () => {
    const signal = normalizeIncident("generic", { id: "rollback-tenant", title: "Rollback" });
    const now = new Date().toISOString();
    const document = { ...signal, id: "d".repeat(16), tenant: "acme", dedupeKey: "e".repeat(64), rawPayloadHash: "f".repeat(64), receivedAt: now, firstSeenAt: now, lastSeenAt: now, occurrences: 1, events: [], status: "new", mergedInto: null, statusHistory: [{ status: "new", at: now, by: "webhook" }], triage: { likelyMobile: false, hasStackTrace: false, requiresHumanReview: true, signalKinds: ["report"], suggestedQuery: "q", dedupeConfidence: "high" } };
    const sql = new FakeSql((text) => {
      if (text.includes("SELECT document FROM causehound_incidents WHERE tenant=$1") && text.includes("FOR UPDATE")) return [{ document }];
      if (text.includes("INSERT INTO causehound_audit_tenant_deletions")) throw new Error("audit write failed");
      return [];
    });
    await expect(new PostgresIncidentStore(sql).deleteTenant("acme", "admin")).rejects.toThrow("audit write failed");
    expect(sql.transactionCalls).toBe(1);
    expect(sql.rawBeginCalls).toBe(0);
    expect(sql.calls.some((call) => call.text === "ROLLBACK")).toBe(true);
  });

  it("audits retention deletion in SQL", async () => {
    const sql = new FakeSql((text) => text.includes("WITH deleted") ? [{ count: 2 }] : []);
    expect(await new PostgresIncidentStore(sql).prune(30)).toBe(2);
    expect(sql.calls[0].text).toContain("causehound_audit_deletions");
    expect(sql.calls[0].values).toEqual([30, "retention:30d", null]);
  });

  it("passes a tenant filter to retention deletion", async () => {
    const sql = new FakeSql((text) => text.includes("WITH deleted") ? [{ count: 1 }] : []);
    expect(await new PostgresIncidentStore(sql).prune(30, "acme")).toBe(1);
    expect(sql.calls[0].values).toEqual([30, "retention:30d", "acme"]);
  });
});
