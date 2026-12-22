import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { EvidenceLedger } from "@/lib/audit/evidence-ledger";

const tempDirs: string[] = [];
afterEach(async () => { await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))); });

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
