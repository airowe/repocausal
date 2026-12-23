import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { IncidentInbox } from "@/lib/intake/store";
import { normalizeIncident } from "@/lib/intake/normalize";
import { DataCipher } from "@/lib/security/data-cipher";

const tempDirs: string[] = [];
afterEach(async () => { await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))); });

describe("encrypted tenant archives", () => {
  it("encrypts archives at rest while supporting list, get, restore and legacy plaintext", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-archive-cmk-"));
    tempDirs.push(root);
    const cipher = new DataCipher(randomBytes(32));
    const inbox = new IncidentInbox(root, cipher);
    const stored = await inbox.ingest(normalizeIncident("generic", {
      id: "archive-1",
      title: "ARCHIVE-SECRET-TITLE",
      description: "ARCHIVE-SECRET-BODY"
    }), {}, "acme");

    const deleted = await inbox.deleteTenant("acme", "admin@example.com");
    expect(deleted.deleted).toBe(1);
    expect(deleted.archivePath).toBeTruthy();
    const archiveId = path.basename(deleted.archivePath!);
    const raw = await fs.readFile(deleted.archivePath!, "utf8");
    expect(raw).not.toContain("ARCHIVE-SECRET-TITLE");
    expect(raw).not.toContain("ARCHIVE-SECRET-BODY");
    expect(raw).toContain("__causehound_encrypted");

    expect(await inbox.listTenantArchives("acme")).toMatchObject([{ id: archiveId, documentCount: 1 }]);
    expect(await inbox.getTenantArchive(archiveId, "acme")).toMatchObject({
      tenant: "acme",
      incidents: [{ id: stored.id, title: "ARCHIVE-SECRET-TITLE", description: "ARCHIVE-SECRET-BODY" }]
    });
    expect(await inbox.getTenantArchive(archiveId, "beta")).toBeNull();
    expect(await inbox.restoreTenantArchive(archiveId, "acme", "admin@example.com")).toEqual({ restored: 1, skipped: 0 });
    expect(await inbox.get(stored.id, "acme")).toMatchObject({ title: "ARCHIVE-SECRET-TITLE" });

    const legacyId = "acme-legacy.json";
    await fs.writeFile(path.join(root, "tenant-archives", legacyId), JSON.stringify({
      tenant: "acme",
      exportedAt: new Date().toISOString(),
      incidents: []
    }), { mode: 0o600 });
    expect(await inbox.getTenantArchive(legacyId, "acme")).toMatchObject({ tenant: "acme", incidents: [] });

    const cipherless = new IncidentInbox(root);
    await expect(cipherless.getTenantArchive(archiveId, "acme")).rejects.toThrow("Encrypted tenant archive requires CAUSEHOUND_CMK");
    expect(await cipherless.pruneTenantArchives(1, "acme")).toBe(0);
    expect(await fs.readFile(deleted.archivePath!, "utf8")).toContain("__causehound_encrypted");

    const parsed = JSON.parse(cipher.decrypt(raw.trim(), archiveId));
    parsed.exportedAt = new Date(Date.now() - 10 * 86_400_000).toISOString();
    await fs.writeFile(deleted.archivePath!, `${cipher.encrypt(JSON.stringify(parsed, null, 2), archiveId)}\n`, { mode: 0o600 });
    expect(await inbox.pruneTenantArchives(1, "acme")).toBe(1);
  });
});
