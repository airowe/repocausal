import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { IncidentInbox } from "@/lib/intake/store";
import { normalizeIncident } from "@/lib/intake/normalize";

const tempDirs: string[] = [];
afterEach(async () => { await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))); });

describe("tenant data controls", () => {
  it("exports and archive-deletes one tenant without touching another", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-tenant-data-"));
    tempDirs.push(root);
    const inbox = new IncidentInbox(root);
    await inbox.ingest(normalizeIncident("generic", { id: "a", title: "Acme incident" }), {}, "acme");
    await inbox.ingest(normalizeIncident("generic", { id: "b", title: "Other incident" }), {}, "other");
    const exported = await inbox.exportTenant("acme");
    expect(exported).toHaveLength(1);
    expect(exported[0].title).toBe("Acme incident");
    const deleted = await inbox.deleteTenant("acme", "admin@example.com");
    expect(deleted.deleted).toBe(1);
    expect(deleted.archivePath).toBeTruthy();
    expect((await fs.stat(deleted.archivePath!)).mode & 0o777).toBe(0o600);
    const archives = await inbox.listTenantArchives("acme");
    expect(archives).toHaveLength(1);
    expect(await inbox.getTenantArchive(archives[0].id, "acme")).toMatchObject({ tenant: "acme" });
    expect(await inbox.getTenantArchive(archives[0].id, "other")).toBeNull();
    expect(await inbox.restoreTenantArchive(archives[0].id, "other", "admin")).toBeNull();
    expect(await inbox.restoreTenantArchive(archives[0].id, "acme", "admin")).toMatchObject({ restored: 1, skipped: 0 });
    expect(await inbox.list(10, { tenant: "acme", includeMerged: true })).toHaveLength(1);
    expect(await inbox.list(10, { tenant: "other" })).toHaveLength(1);
    expect(await fs.readFile(path.join(root, "audit", "tenant-deletions.jsonl"), "utf8")).toContain("admin@example.com");
    const archiveFile = path.join(root, "tenant-archives", path.basename(deleted.archivePath!));
    const archiveBundle = JSON.parse(await fs.readFile(archiveFile, "utf8"));
    archiveBundle.exportedAt = new Date(Date.now() - 10 * 86_400_000).toISOString();
    await fs.writeFile(archiveFile, JSON.stringify(archiveBundle));
    expect(await inbox.pruneTenantArchives(1, "other")).toBe(0);
    expect(await inbox.pruneTenantArchives(1, "acme")).toBe(1);
    expect(await fs.readFile(path.join(root, "audit", "archive-deletions.jsonl"), "utf8")).toContain("retention:1d");
  });
});
