import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadServiceMap, resolveRepositoryHint } from "@/lib/intake/service-map";

const tempDirs: string[] = [];
const previous = process.env.CAUSEHOUND_SERVICE_MAP;
afterEach(async () => {
  if (previous === undefined) delete process.env.CAUSEHOUND_SERVICE_MAP; else process.env.CAUSEHOUND_SERVICE_MAP = previous;
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe("service-to-repository mapping", () => {
  const mapping = { checkout: "apps/checkout", "checkout-api": "services/checkout-api", payments: "services/payments" };
  it("resolves exact services case-insensitively", () => {
    expect(resolveRepositoryHint("Checkout", mapping)).toBe("apps/checkout");
  });
  it("uses the longest matching service prefix", () => {
    expect(resolveRepositoryHint("checkout-api/worker", mapping)).toBe("services/checkout-api");
  });
  it("returns null for an unmapped service", () => {
    expect(resolveRepositoryHint("unknown", mapping)).toBeNull();
    expect(resolveRepositoryHint(null, mapping)).toBeNull();
  });
  it("loads the environment map first and filters unusable values", async () => {
    process.env.CAUSEHOUND_SERVICE_MAP = JSON.stringify({ checkout: "apps/checkout", empty: "", ignored: 42 });
    expect(await loadServiceMap("/does/not/exist")).toEqual({ checkout: "apps/checkout" });
  });
  it("loads a repository map or an empty map when the file is absent", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-service-map-"));
    tempDirs.push(root);
    delete process.env.CAUSEHOUND_SERVICE_MAP;
    expect(await loadServiceMap(root)).toEqual({});
    await fs.mkdir(path.join(root, "data"));
    await fs.writeFile(path.join(root, "data", "service-map.json"), JSON.stringify({ payments: "services/payments", invalid: false }));
    expect(await loadServiceMap(root)).toEqual({ payments: "services/payments" });
  });
  it("rejects malformed environment or file maps", async () => {
    process.env.CAUSEHOUND_SERVICE_MAP = "[]";
    await expect(loadServiceMap()).rejects.toThrow("must be a JSON object");
    process.env.CAUSEHOUND_SERVICE_MAP = "{";
    await expect(loadServiceMap()).rejects.toThrow();
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-service-map-"));
    tempDirs.push(root);
    delete process.env.CAUSEHOUND_SERVICE_MAP;
    await fs.mkdir(path.join(root, "data"));
    await fs.writeFile(path.join(root, "data", "service-map.json"), "{");
    await expect(loadServiceMap(root)).rejects.toThrow();
  });
});
