import { afterEach, describe, expect, it, vi } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { EvidenceLedger } from "@/lib/audit/evidence-ledger";

const tempDirs: string[] = [];
afterEach(async () => { vi.useRealTimers(); await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))); });

describe("attested evidence ledger", () => {
  it("hash-chains appended records and detects payload tampering", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-ledger-"));
    tempDirs.push(root);
    const file = path.join(root, "ledger.jsonl");
    const ledger = new EvidenceLedger(file);
    const first = await ledger.append({ kind: "notification", actor: "admin", tenant: "acme", subject: "incident-1", payload: { decision: "notify" } });
    const second = await ledger.append({ kind: "status", actor: "responder", tenant: "acme", subject: "incident-1", payload: { status: "triaged" } });
    expect(first.previousHash).toBe("GENESIS");
    expect(second.previousHash).toBe(first.entryHash);
    expect((await ledger.verify()).valid).toBe(true);
    const lines = (await fs.readFile(file, "utf8")).trim().split("\n");
    const tampered = JSON.parse(lines[1]);
    tampered.payload.status = "resolved";
    lines[1] = JSON.stringify(tampered);
    await fs.writeFile(file, lines.join("\n") + "\n");
    const verification = await ledger.verify();
    expect(verification.valid).toBe(false);
    expect(verification.errors.join(" ")).toContain("payload hash mismatch");
  });
  it("prunes an old prefix with a checkpoint and keeps append/verify continuity", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-ledger-retention-"));
    tempDirs.push(root);
    const file = path.join(root, "ledger.jsonl");
    const ledger = new EvidenceLedger(file);
    const day = 86_400_000;
    const base = Date.parse("2026-01-01T00:00:00Z");
    vi.useFakeTimers();
    try {
      vi.setSystemTime(base);
      await ledger.append({ kind: "review", actor: "admin", tenant: "acme", subject: "first", payload: { first: true } });
      vi.setSystemTime(base + day);
      const second = await ledger.append({ kind: "review", actor: "admin", tenant: "acme", subject: "second", payload: { second: true } });
      vi.setSystemTime(base + 8 * day);
      await ledger.append({ kind: "review", actor: "admin", tenant: "acme", subject: "third", payload: { third: true } });
      vi.setSystemTime(base + 10 * day);
      const fourth = await ledger.append({ kind: "review", actor: "admin", tenant: "acme", subject: "fourth", payload: { fourth: true } });

      const pruned = await ledger.prune(3);
      expect(pruned).toEqual({ pruned: 2, retained: 2, prunedThroughSequence: 2, headHash: second.entryHash });
      expect((await ledger.read()).map((entry) => entry.sequence)).toEqual([3, 4]);
      expect((await ledger.verify()).valid).toBe(true);
      expect(await fs.readFile(file, "utf8")).not.toContain('"first":true');
      expect((await fs.stat(`${file}.checkpoint.json`)).mode & 0o777).toBe(0o600);

      const fifth = await ledger.append({ kind: "review", actor: "admin", tenant: "acme", subject: "fifth", payload: { fifth: true } });
      expect(fifth).toMatchObject({ sequence: 5, previousHash: fourth.entryHash });
      expect((await ledger.verify()).valid).toBe(true);

      vi.setSystemTime(base + 20 * day);
      const all = await ledger.prune(1);
      expect(all).toMatchObject({ pruned: 3, retained: 0, prunedThroughSequence: 5 });
      expect(await ledger.read()).toEqual([]);
      expect((await ledger.verify()).valid).toBe(true);

      const sixth = await ledger.append({ kind: "review", actor: "admin", tenant: "acme", subject: "sixth", payload: { sixth: true } });
      expect(sixth).toMatchObject({ sequence: 6, previousHash: fifth.entryHash });
      expect((await ledger.verify()).valid).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

});

describe("signed evidence attestations", () => {
  it("signs the verified ledger head and rejects tampering", async () => {
    const { generateKeyPairSync } = await import("node:crypto");
    const { verifyLedgerAttestation } = await import("@/lib/audit/evidence-ledger");
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-attest-"));
    tempDirs.push(root);
    const ledger = new EvidenceLedger(path.join(root, "ledger.jsonl"));
    await ledger.append({ kind: "review", actor: "a", tenant: "acme", subject: "i-1", payload: { decision: "accept" } });
    await ledger.append({ kind: "verify", actor: "a", tenant: "acme", subject: "i-1", payload: { passed: true } });
    const keys = generateKeyPairSync("ed25519", { publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
    const attestation = await ledger.exportAttestation({ privateKey: keys.privateKey, signer: "release-key" });
    expect(attestation.entries).toBe(2);
    expect(verifyLedgerAttestation(attestation, keys.publicKey)).toBe(true);
    expect(verifyLedgerAttestation({ ...attestation, headHash: "0".repeat(64) }, keys.publicKey)).toBe(false);
  });
});
