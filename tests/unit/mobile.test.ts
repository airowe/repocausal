import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { ArtifactQuarantine } from "@/lib/mobile/artifact-quarantine";
import { parseProguardMapping, parseStackTrace, symbolicateCrash } from "@/lib/mobile/symbolicate";

const tempDirs: string[] = [];
afterEach(async () => { await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))); });

describe("mobile artifact quarantine", () => {
  it("stores artifacts privately, idempotently, and never marks them executable", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-quarantine-"));
    tempDirs.push(root);
    const quarantine = new ArtifactQuarantine(root);
    const first = await quarantine.ingest({ content: '{"crash":true}', filename: "crash.json", source: "revyl" });
    const second = await quarantine.ingest({ content: '{"crash":true}', filename: "crash.json", source: "revyl" });
    expect(first.id).toBe(second.id);
    expect(first.kind).toBe("json");
    expect(first.executable).toBe(false);
    expect(await quarantine.list()).toHaveLength(1);
    expect(await quarantine.readText(first.id)).toContain('"crash":true');
    expect((await fs.stat(path.join(root, first.id, "crash.json"))).mode & 0o777).toBe(0o600);
    const labeled = await quarantine.ingest({ content: "source map", filename: "index.map", source: "metro", labels: { platform: "react-native", release: "1.2.0", kind: "hermes-map" } });
    expect((await quarantine.list({ labels: { platform: "react-native", release: "1.2.0" } })).map((item) => item.id)).toEqual([labeled.id]);
    expect(await quarantine.list({ labels: { platform: "ios" } })).toHaveLength(0);
  });

  it("prunes expired artifacts without touching recent ones", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-quarantine-"));
    tempDirs.push(root);
    const quarantine = new ArtifactQuarantine(root);
    const old = await quarantine.ingest({ content: "old", filename: "old.log", source: "test" });
    await quarantine.ingest({ content: "new", filename: "new.log", source: "test" });
    const file = path.join(root, old.id, "metadata.json");
    const metadata = JSON.parse(await fs.readFile(file, "utf8"));
    metadata.quarantinedAt = new Date(Date.now() - 10 * 86_400_000).toISOString();
    await fs.writeFile(file, JSON.stringify(metadata));
    expect(await quarantine.prune(1)).toBe(1);
    expect(await quarantine.list()).toHaveLength(1);
  });

  it("keeps identical artifact bytes isolated between tenants", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-quarantine-"));
    tempDirs.push(root);
    const quarantine = new ArtifactQuarantine(root);
    const acme = await quarantine.ingest({ content: "shared bytes", filename: "acme.log", source: "acme-provider", labels: { tenant: "acme", kind: "logs" } });
    const beta = await quarantine.ingest({ content: "shared bytes", filename: "beta.log", source: "beta-provider", labels: { tenant: "beta", kind: "logs" } });
    expect(acme.id).toBe(beta.id);
    expect((await quarantine.get(acme.id, "acme"))?.source).toBe("acme-provider");
    expect((await quarantine.get(acme.id, "beta"))?.source).toBe("beta-provider");
    expect(await quarantine.list({ labels: { tenant: "acme" } })).toHaveLength(1);
    expect(await quarantine.readText(acme.id, "beta")).toBe("shared bytes");
    expect(await quarantine.list({ labels: { tenant: "gamma" } })).toHaveLength(0);
  });

  it("serializes concurrent writes for the same tenant and digest", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-quarantine-"));
    tempDirs.push(root);
    const quarantine = new ArtifactQuarantine(root);
    const results = await Promise.all(Array.from({ length: 6 }, (_, index) => quarantine.ingest({ content: "concurrent", filename: `artifact-${index}.log`, source: `source-${index}`, labels: { tenant: "acme" } })));
    expect(new Set(results.map((item) => item.filename)).size).toBe(1);
    expect(await quarantine.list({ labels: { tenant: "acme" } })).toHaveLength(1);
  });

  it("rejects oversized artifacts", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-quarantine-"));
    tempDirs.push(root);
    await expect(new ArtifactQuarantine(root, 4).ingest({ content: "too large", filename: "log.txt", source: "test" })).rejects.toThrow("exceeds");
  });
});

describe("mobile crash symbolication", () => {
  it("parses and resolves JavaScript frames against repository paths", () => {
    const result = symbolicateCrash({
      stack: `TypeError: stale profile\n    at updateUser (src/services/user-service.ts:13:20)\n    at getUser (src/services/user-service.ts:5:10)`,
      repositoryFiles: ["src/services/user-service.ts", "src/cache/user-cache.ts"],
      platform: "react-native"
    });
    expect(result.frames).toHaveLength(2);
    expect(result.frames[0]).toMatchObject({ functionName: "updateUser", repositoryPath: "src/services/user-service.ts", line: 13, resolved: true });
    expect(result.resolvedCount).toBe(2);
    expect(result.requirements[0].present).toBe(false);
  });

  it("applies a ProGuard mapping to Android frames", () => {
    const mapping = "com.example.checkout.Cart -> a.b:\n    void update(int) -> a\n";
    const parsed = parseProguardMapping(mapping);
    expect(parsed.classes.get("a.b")).toBe("com.example.checkout.Cart");
    const result = symbolicateCrash({
      stack: "java.lang.IllegalStateException\n    at a.b.a(Cart.kt:42)",
      repositoryFiles: ["android/src/main/java/com/example/checkout/Cart.kt"],
      platform: "android",
      proguardMapping: mapping
    });
    expect(result.frames[0].functionName).toBe("com.example.checkout.Cart.update");
    expect(result.requirements[0].present).toBe(true);
  });

  it("parses iOS native frames and keeps missing debug symbols explicit", () => {
    const frames = parseStackTrace("0   Checkout  0x0000000104a2b3c4 CheckoutView.render + 88 (CheckoutView.swift:88)");
    expect(frames[0]).toMatchObject({ moduleName: "Checkout", address: "0x0000000104a2b3c4", file: "CheckoutView.swift", line: 88 });
    const result = symbolicateCrash({ stack: "0   Checkout  0x0000000104a2b3c4 CheckoutView.render + 88 (CheckoutView.swift:88)", repositoryFiles: ["ios/Checkout/CheckoutView.swift"], platform: "ios" });
    expect(result.frames[0].repositoryPath).toBe("ios/Checkout/CheckoutView.swift");
    expect(result.requirements[0].name).toContain("dSYM");
  });
});
