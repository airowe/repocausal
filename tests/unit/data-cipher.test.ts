import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { DataCipher } from "@/lib/security/data-cipher";
import { IncidentInbox } from "@/lib/intake/store";
import { normalizeIncident } from "@/lib/intake/normalize";

const tempDirs: string[] = [];
afterEach(async () => { await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))); });

describe("customer-managed key encryption", () => {
  it("round-trips AES-256-GCM with authenticated context", () => {
    const cipher = new DataCipher(randomBytes(32));
    const encrypted = cipher.encrypt('{"secret":"value"}', "incident.json");
    expect(encrypted).not.toContain("secret");
    expect(cipher.decrypt(encrypted, "incident.json")).toBe('{"secret":"value"}');
    expect(() => cipher.decrypt(encrypted, "other.json")).toThrow();
    expect(() => new DataCipher(randomBytes(32)).decrypt(encrypted, "incident.json")).toThrow();
  });

  it("loads a customer key from a mounted file", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-key-file-"));
    tempDirs.push(root);
    const file = path.join(root, "cmk");
    const key = randomBytes(32).toString("base64");
    await fs.writeFile(file, key, { mode: 0o600 });
    const previous = { cmk: process.env.CAUSEHOUND_CMK, file: process.env.CAUSEHOUND_CMK_FILE };
    delete process.env.CAUSEHOUND_CMK;
    process.env.CAUSEHOUND_CMK_FILE = file;
    try {
      const cipher = DataCipher.fromEnvironment();
      expect(cipher?.keyCount).toBe(1);
      expect(cipher?.decrypt(cipher.encrypt("mounted", "aad"), "aad")).toBe("mounted");
    } finally {
      if (previous.cmk === undefined) delete process.env.CAUSEHOUND_CMK; else process.env.CAUSEHOUND_CMK = previous.cmk;
      if (previous.file === undefined) delete process.env.CAUSEHOUND_CMK_FILE; else process.env.CAUSEHOUND_CMK_FILE = previous.file;
    }
  });

  it("treats blank inline keys as unset and falls back to the mounted key file", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-key-precedence-"));
    tempDirs.push(root);
    const file = path.join(root, "cmk");
    const key = randomBytes(32);
    await fs.writeFile(file, `${key.toString("base64")}\n`, { mode: 0o600 });
    for (const inline of ["", "   "]) {
      const cipher = DataCipher.fromEnvironment({ CAUSEHOUND_CMK: inline, CAUSEHOUND_CMK_FILE: file });
      expect(cipher?.keyCount).toBe(1);
      expect(cipher?.decrypt(new DataCipher(key).encrypt("mounted", "aad"), "aad")).toBe("mounted");
    }
  });

  it("prefers a non-empty inline key over the mounted key file", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-key-inline-"));
    tempDirs.push(root);
    const file = path.join(root, "cmk");
    const inlineKey = randomBytes(32);
    const fileKey = randomBytes(32);
    await fs.writeFile(file, fileKey.toString("base64"), { mode: 0o600 });
    const cipher = DataCipher.fromEnvironment({ CAUSEHOUND_CMK: ` ${inlineKey.toString("base64")} `, CAUSEHOUND_CMK_FILE: file });
    expect(cipher?.keyCount).toBe(1);
    expect(cipher?.decrypt(new DataCipher(inlineKey).encrypt("inline", "aad"), "aad")).toBe("inline");
    expect(() => cipher?.decrypt(new DataCipher(fileKey).encrypt("mounted", "aad"), "aad")).toThrow();
  });

  it("returns null without a key and fails closed for missing or empty key files", async () => {
    expect(DataCipher.fromEnvironment({})).toBeNull();
    expect(DataCipher.fromEnvironment({ CAUSEHOUND_CMK: "", CAUSEHOUND_CMK_FILE: "" })).toBeNull();
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-key-errors-"));
    tempDirs.push(root);
    expect(() => DataCipher.fromEnvironment({ CAUSEHOUND_CMK_FILE: path.join(root, "missing") })).toThrow();
    const empty = path.join(root, "empty");
    await fs.writeFile(empty, "\n", { mode: 0o600 });
    expect(() => DataCipher.fromEnvironment({ CAUSEHOUND_CMK: "", CAUSEHOUND_CMK_FILE: empty })).toThrow("Customer-managed keys must be exactly 32 bytes");
  });

  it("encrypts inbox metadata at rest and reads legacy plaintext", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-cmk-"));
    tempDirs.push(root);
    const cipher = new DataCipher(randomBytes(32));
    const inbox = new IncidentInbox(root, cipher);
    const stored = await inbox.ingest(normalizeIncident("generic", { id: "cmk-1", title: "Encrypted title", summary: "secret body" }), {}, "acme");
    const file = path.join(root, "incidents", `${stored.id}.json`);
    const serialized = await fs.readFile(file, "utf8");
    expect(serialized).toContain("__causehound_encrypted");
    expect(serialized).not.toContain("Encrypted title");
    expect((await inbox.get(stored.id, "acme"))?.title).toBe("Encrypted title");
    expect(await inbox.get(stored.id, "other")).toBeNull();
    await expect(new IncidentInbox(root, new DataCipher(randomBytes(32))).get(stored.id)).rejects.toThrow();

    const legacyRoot = path.join(root, "legacy");
    await fs.mkdir(path.join(legacyRoot, "incidents"), { recursive: true });
    await fs.writeFile(path.join(legacyRoot, "incidents", `${stored.id}.json`), JSON.stringify({ ...stored, tenant: "acme" }));
    expect((await new IncidentInbox(legacyRoot, cipher).get(stored.id))?.title).toBe("Encrypted title");
  });
});

describe("customer key rotation", () => {
  it("decrypts with a previous key and rewrites under the primary key", async () => {
    const oldKey = randomBytes(32);
    const newKey = randomBytes(32);
    const oldCipher = new DataCipher(oldKey);
    const rotated = new DataCipher([newKey, oldKey]);
    const encrypted = oldCipher.encrypt("rotation", "record.json");
    expect(rotated.decrypt(encrypted, "record.json")).toBe("rotation");
    const rewritten = rotated.encrypt("rotation", "record.json");
    expect(new DataCipher(newKey).decrypt(rewritten, "record.json")).toBe("rotation");
    expect(() => oldCipher.decrypt(rewritten, "record.json")).toThrow();

    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-rotate-"));
    tempDirs.push(root);
    const stored = await new IncidentInbox(root, oldCipher).ingest(normalizeIncident("generic", { id: "rotate-1", title: "Rotate me" }), {}, "acme");
    const other = await new IncidentInbox(root, oldCipher).ingest(normalizeIncident("generic", { id: "rotate-2", title: "Leave me" }), {}, "other");
    expect(await new IncidentInbox(root, rotated).rotateEncryption("acme")).toBe(1);
    expect((await new IncidentInbox(root, new DataCipher(newKey)).get(stored.id))?.title).toBe("Rotate me");
    expect((await new IncidentInbox(root, oldCipher).get(other.id))?.title).toBe("Leave me");
    await expect(new IncidentInbox(root, new DataCipher(newKey)).get(other.id)).rejects.toThrow();
    await expect(new IncidentInbox(root, oldCipher).get(stored.id)).rejects.toThrow();
  });
});
