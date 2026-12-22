import { promises as fs } from "node:fs";
import path from "node:path";
import { SAML, ValidateInResponseTo, type CacheItem, type CacheProvider, type Profile } from "@node-saml/node-saml";
import { sha256 } from "@/lib/hash";
import { ROLES, type Role } from "./session";
import { samlConfigFromEnv, type SamlSpConfig } from "./saml";
import { applyTeamMap, type TeamMap } from "./team-map";
import { PostgresCoordination } from "@/lib/persistence/postgres-coordination";

export interface SamlIdentity { sub: string; email: string | null; name: string | null; role: Role; tenant: string; groups: string[] }

export const SAML_REQUEST_TTL_MS = 10 * 60_000;

export class FileSamlCache implements CacheProvider {
  constructor(
    private readonly root = process.env.CAUSEHOUND_SAML_CACHE_DIR ?? path.join(process.cwd(), ".causehound", "saml-cache"),
    private readonly keyExpirationMs = SAML_REQUEST_TTL_MS,
    private readonly now: () => number = Date.now
  ) {}
  async saveAsync(key: string, value: string): Promise<CacheItem | null> {
    const file = this.file(key);
    await fs.mkdir(this.root, { recursive: true, mode: 0o700 });
    try {
      const handle = await fs.open(file, "wx", 0o600);
      const createdAt = this.now();
      const item = { value, createdAt, expiresAt: createdAt + this.keyExpirationMs };
      await handle.writeFile(JSON.stringify(item));
      await handle.close();
      return item;
    } catch (error) { if ((error as NodeJS.ErrnoException).code === "EEXIST") return null; throw error; }
  }
  async getAsync(key: string): Promise<string | null> { const item = await this.read(key); return item?.value ?? null; }
  async removeAsync(key: string | null): Promise<string | null> { if (!key) return null; await fs.unlink(this.file(key)).catch(() => undefined); return key; }
  async consumeAsync(key: string): Promise<string | null> {
    const file = this.file(key);
    const moved = `${file}.${process.pid}.${Date.now()}.consume`;
    try { await fs.rename(file, moved); } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return null; throw error; }
    try { const item = JSON.parse(await fs.readFile(moved, "utf8")) as { value: string; expiresAt?: number }; return item.expiresAt && item.expiresAt <= this.now() ? null : item.value; }
    finally { await fs.unlink(moved).catch(() => undefined); }
  }
  async saveIfAbsentAsync(key: string, value: string, expiresAtMs: number): Promise<boolean> {
    const file = this.file(key);
    await fs.mkdir(this.root, { recursive: true, mode: 0o700 });
    try {
      const handle = await fs.open(file, "wx", 0o600);
      await handle.writeFile(JSON.stringify({ value, createdAt: this.now(), expiresAt: expiresAtMs }));
      await handle.close();
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      const item = await this.read(key);
      if (item) return false;
      await fs.unlink(file).catch(() => undefined);
      return this.saveIfAbsentAsync(key, value, expiresAtMs);
    }
  }
  private async read(key: string): Promise<{ value: string; expiresAt?: number } | null> {
    try {
      const item = JSON.parse(await fs.readFile(this.file(key), "utf8")) as { value: string; expiresAt?: number };
      if (item.expiresAt && item.expiresAt <= this.now()) { await fs.unlink(this.file(key)).catch(() => undefined); return null; }
      return item;
    } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return null; throw error; }
  }
  private file(key: string): string { return path.join(this.root, `${sha256(key)}.json`); }
}

export class PostgresSamlCache implements CacheProvider {
  constructor(
    private readonly store: () => Promise<PostgresCoordination | null> = defaultSamlStore,
    private readonly keyExpirationMs = SAML_REQUEST_TTL_MS,
    private readonly now: () => number = Date.now
  ) {}

  async saveAsync(key: string, value: string): Promise<CacheItem | null> {
    const store = await this.requiredStore();
    const createdAt = this.now();
    return await store.saveSamlCache(key, value, createdAt + this.keyExpirationMs) ? { value, createdAt } : null;
  }

  async getAsync(key: string): Promise<string | null> {
    return (await this.requiredStore()).getSamlCache(key);
  }

  async removeAsync(key: string | null): Promise<string | null> {
    if (!key) return null;
    await (await this.requiredStore()).removeSamlCache(key);
    return key;
  }

  async consumeAsync(key: string): Promise<string | null> {
    return (await this.requiredStore()).consumeSamlCache(key);
  }

  async saveIfAbsentAsync(key: string, value: string, expiresAtMs: number): Promise<boolean> {
    return (await this.requiredStore()).saveSamlCache(key, value, expiresAtMs);
  }

  private async requiredStore(): Promise<PostgresCoordination> {
    const store = await this.store();
    if (!store) throw new Error("PostgreSQL is not configured for SAML state");
    return store;
  }
}

export function samlLoginEnabled(config = samlConfigFromEnv()): config is SamlSpConfig & { idpSsoUrl: string; idpCertificate: string; idpEntityId: string } {
  return Boolean(config?.idpSsoUrl && config.idpCertificate && config.idpEntityId);
}

export function samlClientFromEnv(): SAML | null {
  const config = samlConfigFromEnv();
  if (!config || !samlLoginEnabled(config)) return null;
  return new SAML({
    callbackUrl: config.acsUrl,
    entryPoint: config.idpSsoUrl,
    issuer: config.entityId,
    idpCert: config.idpCertificate,
    idpIssuer: config.idpEntityId,
    audience: config.entityId,
    identifierFormat: config.nameIdFormat,
    wantAssertionsSigned: true,
    wantAuthnResponseSigned: true,
    acceptedClockSkewMs: 5_000,
    maxAssertionAgeMs: 5 * 60_000,
    validateInResponseTo: ValidateInResponseTo.always,
    rejectReplayedAssertions: true,
    requestIdExpirationPeriodMs: SAML_REQUEST_TTL_MS,
    disableRequestedAuthnContext: true,
    cacheProvider: process.env.CAUSEHOUND_POSTGRES_URL && !process.env.CAUSEHOUND_SAML_CACHE_DIR ? new PostgresSamlCache() : new FileSamlCache()
  });
}

export function samlIdentity(profile: Profile, teamMap: TeamMap = {}): SamlIdentity {
  const groupsValue = profile[process.env.CAUSEHOUND_SAML_GROUP_CLAIM ?? "groups"] ?? profile.memberOf;
  const groups = Array.isArray(groupsValue) ? groupsValue.map(String) : typeof groupsValue === "string" ? groupsValue.split(/[ ,]+/).filter(Boolean) : [];
  const tenantValue = profile[process.env.CAUSEHOUND_SAML_TENANT_CLAIM ?? "tenant"];
  const base = {
    sub: profile.nameID,
    email: profile.email ?? profile.mail ?? (profile.nameID.includes("@") ? profile.nameID : null),
    name: typeof profile.displayName === "string" ? profile.displayName : profile.nameID,
    role: "viewer" as Role,
    tenant: typeof tenantValue === "string" && tenantValue ? tenantValue : process.env.CAUSEHOUND_TENANT_ID ?? "default",
    groups
  };
  return applyTeamMap(base, teamMap);
}

export function roleRank(role: Role): number { return ROLES.indexOf(role); }

async function defaultSamlStore(): Promise<PostgresCoordination | null> {
  const store = await PostgresCoordination.fromEnvironment();
  if (store) await store.migrate(process.env.CAUSEHOUND_POSTGRES_URL);
  return store;
}
