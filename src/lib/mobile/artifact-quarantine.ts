import { promises as fs } from "node:fs";
import path from "node:path";
import { sha256 } from "@/lib/hash";
import { acquireFileLock } from "@/lib/persistence/file-lock";
import { PostgresCoordination, type PostgresArtifact, type PostgresArtifactMetadata } from "@/lib/persistence/postgres-coordination";
import { DEFAULT_MAX_ARTIFACT_BYTES, storageSettings } from "@/lib/runtime/settings";
import { DataCipher } from "@/lib/security/data-cipher";

export interface QuarantinedArtifact {
  id: string;
  filename: string;
  bytes: number;
  kind: "json" | "xml" | "text" | "zip" | "gzip" | "sqlite" | "plist" | "png" | "jpeg" | "pdf" | "unknown";
  mediaType: string;
  source: string;
  quarantinedAt: string;
  executable: false;
  digest: string;
  labels: Record<string, string>;
}

export class ArtifactQuarantine {
  constructor(
    private readonly root = storageSettings().quarantineDir,
    private readonly maxBytes = Number(storageSettings().maxArtifactBytes ?? DEFAULT_MAX_ARTIFACT_BYTES),
    private readonly shared?: PostgresCoordination
  ) {}

  async ingest(input: { content: Buffer | string; filename: string; source: string; mediaType?: string; labels?: Record<string, string> }): Promise<QuarantinedArtifact> {
    const buffer = Buffer.isBuffer(input.content) ? input.content : Buffer.from(input.content);
    if (buffer.length > this.maxBytes) throw new Error(`Artifact exceeds ${this.maxBytes} bytes`);
    const filename = safeFilename(input.filename);
    const digest = sha256(buffer);
    const tenant = input.labels?.tenant ?? "default";
    const postgres = await this.postgres();
    if (postgres) {
      const kind = detectKind(buffer, filename);
      const metadata = await postgres.putArtifact({
        tenant,
        id: digest,
        filename,
        bytes: buffer.length,
        kind,
        mediaType: input.mediaType ?? mediaTypeFor(kind),
        source: input.source.slice(0, 500),
        quarantinedAt: new Date().toISOString(),
        digest,
        labels: sanitizeLabels(input.labels),
        content: encryptArtifact(buffer, `${tenant}:${digest}`)
      });
      return sharedArtifact(metadata);
    }
    const directory = path.join(this.scopeRoot(tenant), digest);
    const metadataPath = path.join(directory, "metadata.json");
    const release = await this.lock(path.join(this.scopeRoot(tenant), `.${digest}.lock`));
    try {
      try {
        return JSON.parse(await fs.readFile(metadataPath, "utf8")) as QuarantinedArtifact;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
      const kind = detectKind(buffer, filename);
      const artifact: QuarantinedArtifact = {
        id: digest,
        filename,
        bytes: buffer.length,
        kind,
        mediaType: input.mediaType ?? mediaTypeFor(kind),
        source: input.source.slice(0, 500),
        quarantinedAt: new Date().toISOString(),
        executable: false,
        digest,
        labels: sanitizeLabels(input.labels)
      };
      await fs.mkdir(directory, { recursive: true, mode: 0o700 });
      await fs.writeFile(path.join(directory, filename), encryptArtifact(buffer, `${tenant}:${digest}`), { mode: 0o600 });
      await fs.writeFile(metadataPath, `${JSON.stringify(artifact, null, 2)}\n`, { mode: 0o600 });
      return artifact;
    } finally {
      await release();
    }
  }

  async list(filter: { labels?: Record<string, string> } = {}): Promise<QuarantinedArtifact[]> {
    const tenant = filter.labels?.tenant ?? "default";
    const postgres = await this.postgres();
    if (postgres) return (await postgres.listArtifacts(tenant)).map(sharedArtifact).filter((artifact) => matchesLabels(artifact.labels, filter.labels ?? {}));
    const scope = this.scopeRoot(tenant);
    const names = await fs.readdir(scope).catch(() => [] as string[]);
    const artifacts: QuarantinedArtifact[] = [];
    for (const name of names.filter((item) => /^[a-f0-9]{64}$/.test(item))) {
      const artifact = await this.get(name, tenant);
      if (artifact && matchesLabels(artifact.labels ?? {}, filter.labels ?? {})) artifacts.push(artifact);
    }
    return artifacts.sort((left, right) => right.quarantinedAt.localeCompare(left.quarantinedAt));
  }

  async get(id: string, tenant = "default"): Promise<QuarantinedArtifact | null> {
    if (!/^[a-f0-9]{64}$/.test(id)) return null;
    const postgres = await this.postgres();
    if (postgres) {
      const artifact = await postgres.getArtifact(tenant, id);
      return artifact ? sharedArtifact(artifact) : null;
    }
    try {
      return JSON.parse(await fs.readFile(path.join(this.scopeRoot(tenant), id, "metadata.json"), "utf8")) as QuarantinedArtifact;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }

  async prune(retentionDays: number): Promise<number> {
    if (!Number.isFinite(retentionDays) || retentionDays < 1) throw new Error("Retention must be at least one day");
    const cutoff = Date.now() - retentionDays * 86_400_000;
    const postgres = await this.postgres();
    if (postgres) return postgres.pruneArtifacts(cutoff);
    let removed = 0;
    for (const scope of await this.scopeRoots()) {
      for (const name of (await fs.readdir(scope).catch(() => [] as string[])).filter((item) => /^[a-f0-9]{64}$/.test(item))) {
        try {
          const artifact = JSON.parse(await fs.readFile(path.join(scope, name, "metadata.json"), "utf8")) as QuarantinedArtifact;
          if (Date.parse(artifact.quarantinedAt) >= cutoff) continue;
          await fs.rm(path.join(scope, name), { recursive: true, force: true });
          removed += 1;
        } catch { /* skip malformed or concurrently removed artifacts */ }
      }
    }
    return removed;
  }

  async readText(id: string, tenant = "default", maxBytes = 64_000): Promise<string | null> {
    const postgres = await this.postgres();
    if (postgres) {
      const artifact = await postgres.getArtifact(tenant, id, true) as PostgresArtifact | null;
      if (!artifact || !["json", "xml", "text", "plist"].includes(artifact.kind)) return null;
      return decryptArtifact(artifact.content, `${tenant}:${id}`).subarray(0, maxBytes).toString("utf8");
    }
    const artifact = await this.get(id, tenant);
    if (!artifact || !["json", "xml", "text", "plist"].includes(artifact.kind)) return null;
    const buffer = decryptArtifact(await fs.readFile(path.join(this.scopeRoot(tenant), id, artifact.filename)), `${tenant}:${id}`);
    return buffer.subarray(0, maxBytes).toString("utf8");
  }

  async exportTenant(tenant: string): Promise<Array<QuarantinedArtifact & { contentBase64: string }>> {
    const postgres = await this.postgres();
    if (postgres) return (await postgres.exportArtifacts(tenant)).map((artifact) => ({ ...sharedArtifact(artifact), contentBase64: decryptArtifact(artifact.content, `${tenant}:${artifact.id}`).toString("base64") }));
    const scope = this.scopeRoot(tenant);
    const artifacts: Array<QuarantinedArtifact & { contentBase64: string }> = [];
    for (const name of await this.digestEntries(scope)) {
      const artifact = await this.get(name, tenant);
      if (!artifact) continue;
      const content = await fs.readFile(path.join(scope, name, artifact.filename)).catch(() => null);
      artifacts.push({ ...artifact, contentBase64: decryptArtifact(content ?? Buffer.alloc(0), `${tenant}:${name}`).toString("base64") });
    }
    return artifacts;
  }

  async deleteTenant(tenant: string): Promise<number> {
    const normalized = tenant.trim() || "default";
    const postgres = await this.postgres();
    if (postgres) return postgres.deleteArtifacts(normalized);
    const scope = this.scopeRoot(normalized);
    if (normalized !== "default") {
      const count = (await this.digestEntries(scope)).length;
      await fs.rm(scope, { recursive: true, force: true });
      return count;
    }
    let removed = 0;
    for (const name of await this.digestEntries(scope)) {
      await fs.rm(path.join(scope, name), { recursive: true, force: true });
      removed += 1;
    }
    return removed;
  }

  private scopeRoot(tenant: string): string {
    const normalized = tenant.trim() || "default";
    return normalized === "default" ? this.root : path.join(this.root, "tenants", sha256(normalized));
  }

  private async scopeRoots(): Promise<string[]> {
    const tenants = path.join(this.root, "tenants");
    const names = await fs.readdir(tenants).catch(() => [] as string[]);
    return [this.root, ...names.filter((name) => /^[a-f0-9]{64}$/.test(name)).map((name) => path.join(tenants, name))];
  }

  private async digestEntries(scope: string): Promise<string[]> {
    return (await fs.readdir(scope).catch(() => [] as string[])).filter((name) => /^[a-f0-9]{64}$/.test(name));
  }

  private async lock(target: string): Promise<() => Promise<void>> {
    return acquireFileLock(target);
  }

  private async postgres(): Promise<PostgresCoordination | null> {
    if (this.shared) return this.shared;
    const { artifactBackend, postgresUrl } = storageSettings();
    if (artifactBackend === "file" || !postgresUrl) return null;
    const coordination = await PostgresCoordination.fromEnvironment();
    if (coordination) await coordination.migrate(postgresUrl);
    return coordination;
  }
}

function sharedArtifact(metadata: PostgresArtifactMetadata): QuarantinedArtifact {
  return {
    id: metadata.id,
    filename: metadata.filename,
    bytes: metadata.bytes,
    kind: metadata.kind as QuarantinedArtifact["kind"],
    mediaType: metadata.mediaType,
    source: metadata.source,
    quarantinedAt: metadata.quarantinedAt,
    executable: false,
    digest: metadata.digest,
    labels: metadata.labels
  };
}

function safeFilename(value: string): string {
  const base = path.basename(value).replace(/[^A-Za-z0-9._-]/g, "_").replace(/^\.+/, "");
  if (!base || base.length > 180) throw new Error("Artifact filename is invalid");
  return base;
}

function detectKind(buffer: Buffer, filename: string): QuarantinedArtifact["kind"] {
  const lower = filename.toLowerCase();
  if (buffer.subarray(0, 4).toString("binary") === "PK\u0003\u0004") return "zip";
  if (buffer.subarray(0, 2).toString("hex") === "1f8b") return "gzip";
  if (buffer.subarray(0, 15).toString("utf8") === "SQLite format 3") return "sqlite";
  if (buffer.subarray(0, 6).toString("binary") === "bplist") return "plist";
  if (buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "png";
  if (buffer.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return "jpeg";
  if (buffer.subarray(0, 4).toString("utf8") === "%PDF") return "pdf";
  const head = buffer.subarray(0, 512).toString("utf8").trimStart();
  if (lower.endsWith(".json") || head.startsWith("{") || head.startsWith("[")) {
    try { JSON.parse(buffer.toString("utf8")); return "json"; } catch { /* not complete JSON */ }
  }
  if (lower.endsWith(".xml") || head.startsWith("<?xml") || head.startsWith("<plist")) return head.startsWith("<plist") ? "plist" : "xml";
  if (!buffer.includes(0)) return "text";
  return "unknown";
}

function mediaTypeFor(kind: QuarantinedArtifact["kind"]): string {
  return {
    json: "application/json", xml: "application/xml", text: "text/plain", zip: "application/zip",
    gzip: "application/gzip", sqlite: "application/vnd.sqlite3", plist: "application/x-plist",
    png: "image/png", jpeg: "image/jpeg", pdf: "application/pdf", unknown: "application/octet-stream"
  }[kind];
}

function sanitizeLabels(labels?: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(labels ?? {}).slice(0, 20).map(([key, value]) => [key.replace(/[^a-zA-Z0-9_.-]/g, "_").slice(0, 64), String(value).replace(/[\r\n]/g, " ").slice(0, 200)]).filter(([, value]) => Boolean(value)));
}

function matchesLabels(actual: Record<string, string>, expected: Record<string, string>): boolean {
  return Object.entries(expected).every(([key, value]) => actual[key] === value);
}

function encryptArtifact(buffer: Buffer, aad: string): Buffer {
  const cipher = DataCipher.fromEnvironment();
  if (!cipher) return buffer;
  return Buffer.from(cipher.encrypt(buffer.toString("base64"), aad), "utf8");
}

function decryptArtifact(buffer: Buffer, aad: string): Buffer {
  const text = buffer.toString("utf8");
  if (!DataCipher.isEncrypted(text)) return buffer;
  const cipher = DataCipher.fromEnvironment();
  if (!cipher) throw new Error("Encrypted artifact requires CAUSEHOUND_CMK");
  return Buffer.from(cipher.decrypt(text, aad), "base64");
}
