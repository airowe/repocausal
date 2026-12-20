import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import type { SqlClient } from "@/lib/db/postgres";
import { PostgresCoordination } from "@/lib/persistence/postgres-coordination";
import { ArtifactQuarantine } from "@/lib/mobile/artifact-quarantine";

const tempDirs: string[] = [];
afterEach(async () => { await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))); });

describe("PostgreSQL artifact quarantine", () => {
  it("isolates tenants, exports content, prunes by tenant and removes shared state", async () => {
    const db = new PGlite();
    const client: SqlClient = { query: async (text, values) => { const result = await db.query(text, values); return { rows: result.rows as never, rowCount: result.affectedRows ?? null }; } };
    const coordination = new PostgresCoordination(client);
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "repocausal-shared-artifacts-"));
    tempDirs.push(root);
    try {
      await coordination.migrate(`artifact-${process.pid}`);
      const quarantine = new ArtifactQuarantine(root, 1024, coordination);
      const acme = await quarantine.ingest({ content: "shared artifact", filename: "acme.log", source: "acme-provider", labels: { tenant: "acme", kind: "logs" } });
      const beta = await quarantine.ingest({ content: "shared artifact", filename: "beta.log", source: "beta-provider", labels: { tenant: "beta", kind: "logs" } });
      expect(acme.id).toBe(beta.id);
      expect((await quarantine.get(acme.id, "acme"))?.source).toBe("acme-provider");
      expect((await quarantine.get(acme.id, "beta"))?.source).toBe("beta-provider");
      expect(await quarantine.list({ labels: { tenant: "acme" } })).toHaveLength(1);
      expect(await quarantine.readText(acme.id, "beta")).toBe("shared artifact");
      expect((await quarantine.exportTenant("acme"))[0].contentBase64).toBe(Buffer.from("shared artifact").toString("base64"));

      await Promise.all(Array.from({ length: 5 }, (_, index) => quarantine.ingest({ content: "concurrent", filename: `same-${index}.log`, source: "parallel", labels: { tenant: "acme" } })));
      expect(await quarantine.list({ labels: { tenant: "acme" } })).toHaveLength(2);

      await db.query("UPDATE repocausal_artifacts SET quarantined_at=to_timestamp($1) WHERE tenant='acme' AND filename='acme.log'", [Math.floor(Date.now() / 1000) - 10 * 86_400]);
      expect(await quarantine.prune(1)).toBe(1);
      expect(await quarantine.list({ labels: { tenant: "beta" } })).toHaveLength(1);
      expect(await quarantine.deleteTenant("beta")).toBe(1);
      expect(await quarantine.list({ labels: { tenant: "beta" } })).toHaveLength(0);
      expect(await fs.readdir(root)).toEqual([]);
    } finally {
      await db.close();
    }
  }, 30_000);
});
