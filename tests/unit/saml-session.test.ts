import { afterEach, describe, expect, it, vi } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Profile } from "@node-saml/node-saml";
import { FileSamlCache, PostgresSamlCache, samlIdentity, samlLoginEnabled } from "@/lib/auth/saml-session";
import type { PostgresCoordination } from "@/lib/persistence/postgres-coordination";

const tempDirs: string[] = [];
afterEach(async () => { await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))); });

describe("SAML session support", () => {
  it("persists request IDs and consumes them atomically", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-saml-cache-"));
    tempDirs.push(root);
    const cache = new FileSamlCache(root);
    expect(await cache.saveAsync("request-1", "value")).toMatchObject({ value: "value" });
    expect(await cache.saveAsync("request-1", "other")).toBeNull();
    expect(await cache.getAsync("request-1")).toBe("value");
    expect(await cache.consumeAsync("request-1")).toBe("value");
    expect(await cache.consumeAsync("request-1")).toBeNull();
    expect(await cache.saveIfAbsentAsync("assertion-1", "a", Date.now() + 60_000)).toBe(true);
    expect(await cache.saveIfAbsentAsync("assertion-1", "b", Date.now() + 60_000)).toBe(false);
  });

  it("maps SAML groups through the team map and enforces tenant claims", () => {
    const profile = { nameID: "ada@example.com", email: "ada@example.com", groups: ["causehound-admins"], tenant: "default" } as unknown as Profile;
    expect(samlIdentity(profile, { "causehound-admins": { role: "admin", tenant: "admin-tenant" } })).toMatchObject({ sub: "ada@example.com", role: "admin", tenant: "admin-tenant", groups: ["causehound-admins"] });
    expect(samlIdentity({ ...profile, tenant: "acme" }, { "causehound-admins": { role: "admin", tenant: "admin-tenant" } })).toMatchObject({ role: "viewer", tenant: "acme" });
    expect(samlIdentity({ nameID: "viewer@example.com" } as Profile, {})).toMatchObject({ role: "viewer", tenant: "default" });
  });
  it("requires the IdP issuer identity before enabling assertion login", () => {
    const base = { entityId: "https://sp.example", acsUrl: "https://sp.example/acs", nameIdFormat: "email", idpSsoUrl: "https://idp.example/sso", idpCertificate: "cert", idpEntityId: null };
    expect(samlLoginEnabled(base)).toBe(false);
    expect(samlLoginEnabled({ ...base, idpEntityId: "https://idp.example" })).toBe(true);
  });

  it("delegates SAML request state to the shared coordination store", async () => {
    const store = {
      saveSamlCache: vi.fn(async () => true),
      getSamlCache: vi.fn(async () => "stored"),
      removeSamlCache: vi.fn(async () => undefined),
      consumeSamlCache: vi.fn(async () => "consumed")
    };
    const cache = new PostgresSamlCache(async () => store as unknown as PostgresCoordination);
    expect(await cache.saveAsync("request-1", "value")).toMatchObject({ value: "value" });
    expect(await cache.getAsync("request-1")).toBe("stored");
    expect(await cache.consumeAsync("request-1")).toBe("consumed");
    expect(await cache.saveIfAbsentAsync("assertion-1", "value", Date.now() + 60_000)).toBe(true);
    expect(await cache.removeAsync("request-1")).toBe("request-1");
    expect(await cache.removeAsync(null)).toBeNull();
    expect(store.removeSamlCache).toHaveBeenCalledTimes(1);
  });

  it("fails closed when PostgreSQL SAML state is unavailable", async () => {
    const cache = new PostgresSamlCache(async () => null);
    await expect(cache.getAsync("request-1")).rejects.toThrow("PostgreSQL is not configured");
  });

  it("expires file-backed request IDs and allows a new request to replace them", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-saml-cache-"));
    tempDirs.push(root);
    let now = 1_000;
    const cache = new FileSamlCache(root, 100, () => now);
    expect(await cache.saveAsync("request-1", "first")).toMatchObject({ value: "first", createdAt: 1_000 });
    expect(await cache.getAsync("request-1")).toBe("first");
    now = 1_101;
    expect(await cache.getAsync("request-1")).toBeNull();
    expect(await cache.saveAsync("request-1", "second")).toMatchObject({ value: "second", createdAt: 1_101 });
    now = 1_202;
    expect(await cache.consumeAsync("request-1")).toBeNull();
  });

  it("prunes expired SAML entries and orphaned consume files", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-saml-prune-"));
    tempDirs.push(root);
    let now = 1_000;
    const cache = new FileSamlCache(root, 100, () => now);
    await cache.saveAsync("expired", "a");
    now = 1_050;
    await cache.saveAsync("live", "b");
    const orphan = path.join(root, "orphan.consume");
    await fs.writeFile(orphan, "{}");
    await fs.utimes(orphan, new Date(1_000), new Date(1_000));
    expect(await cache.pruneExpired()).toBe(0);
    now = 1_101;
    expect(await cache.pruneExpired()).toBe(2);
    expect((await fs.readdir(root)).filter((name) => name.endsWith(".json"))).toHaveLength(1);
    expect(await cache.pruneExpired()).toBe(0);
  });

  it("uses the request TTL for PostgreSQL-backed saveAsync", async () => {
    const store = { saveSamlCache: vi.fn(async () => true) };
    const cache = new PostgresSamlCache(async () => store as unknown as PostgresCoordination, 100, () => 1_000);
    expect(await cache.saveAsync("request-1", "value")).toEqual({ value: "value", createdAt: 1_000 });
    expect(store.saveSamlCache).toHaveBeenCalledWith("request-1", "value", 1_100);
  });
});
