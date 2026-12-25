import { constants, promises as fs } from "node:fs";
import path from "node:path";
import { oidcConfigFromEnv } from "@/lib/auth/oidc";
import { samlConfigFromEnv } from "@/lib/auth/saml";
import { getSqlClient } from "@/lib/db/postgres";
import { DataCipher } from "@/lib/security/data-cipher";
import { isAirGapped } from "@/lib/runtime/policy";
import { regionSettings } from "@/lib/runtime/regions";
import { runtimeConfig, runtimeEnvironment, type RuntimeEnvironment } from "@/lib/runtime/config";
import { savantSettings } from "@/lib/runtime/settings";
import { validateRuntimeSettings } from "@/lib/runtime/validate";

export interface ReadinessCheck {
  name: string;
  status: "ok" | "error";
  durationMs: number;
}

export interface ReadinessSnapshot {
  ready: boolean;
  checks: ReadinessCheck[];
}

function webhookConfigured(env: RuntimeEnvironment): boolean {
  if (env.CAUSEHOUND_WEBHOOK_SECRET?.trim() || env.CAUSEHOUND_GITHUB_WEBHOOK_SECRET?.trim() || env.CAUSEHOUND_SENTRY_CLIENT_SECRET?.trim()) return true;
  if (!env.CAUSEHOUND_TENANT_WEBHOOK_SECRETS?.trim()) return false;
  try {
    const parsed = JSON.parse(env.CAUSEHOUND_TENANT_WEBHOOK_SECRETS) as unknown;
    return Boolean(parsed && typeof parsed === "object" && !Array.isArray(parsed) && Object.values(parsed as Record<string, unknown>).some((value) => typeof value === "string" && value.trim()));
  } catch {
    return false;
  }
}

export function deploymentPosture(env: RuntimeEnvironment = runtimeEnvironment()): Record<string, unknown> {
  let region: ReturnType<typeof regionSettings> | null = null;
  let customerKeyConfigured = false;
  let oidc = false;
  let saml = false;
  try { region = regionSettings(undefined, undefined, env); } catch { /* readiness reports invalid configuration */ }
  try { customerKeyConfigured = Boolean(DataCipher.fromEnvironment(env)); } catch { /* readiness reports invalid configuration */ }
  try { oidc = Boolean(oidcConfigFromEnv(env)); } catch { /* readiness reports invalid configuration */ }
  try { saml = Boolean(samlConfigFromEnv(env)); } catch { /* readiness reports invalid configuration */ }
  let modelConfigured = false;
  let savantModel = "subq-savant-1.4";
  let modelApi: string | null = null;
  try {
    const model = savantSettings(env);
    modelConfigured = Boolean(model.apiKey);
    savantModel = model.model;
    modelApi = model.api;
  } catch { /* readiness reports invalid configuration */ }
  return {
    version: "0.1.0",
    at: new Date().toISOString(),
    subqConfigured: modelConfigured,
    modelConfigured,
    savantModel,
    modelApi,
    metadataStore: env.CAUSEHOUND_POSTGRES_URL ? "postgres" : "filesystem",
    region: region?.region ?? "invalid",
    regionLabel: region?.label ?? null,
    airGapped: (() => { try { return isAirGapped(env); } catch { return false; } })(),
    customerKeyConfigured,
    sso: { oidc, samlMetadata: saml },
    webhookConfigured: webhookConfigured(env)
  };
}

export async function readinessSnapshot(env: RuntimeEnvironment = runtimeEnvironment()): Promise<ReadinessSnapshot> {
  const checks: ReadinessCheck[] = [];
  checks.push(await measure("configuration", async () => {
    validateRuntimeSettings(env);
  }));

  const postgresUrl = env.CAUSEHOUND_POSTGRES_URL;
  if (postgresUrl) {
    const database = await measure("postgres", () => checkPostgres(postgresUrl));
    checks.push({ ...database, name: "incident-store" }, { ...database, name: "job-queue" }, { ...database, name: "coordination-store" });
  } else {
    checks.push(await measure("incident-store", () => writableDirectory(env.CAUSEHOUND_INBOX_DIR ?? path.join(process.cwd(), ".causehound", "inbox"))));
    checks.push(await measure("job-queue", () => writableDirectory(env.CAUSEHOUND_JOB_DIR ?? path.join(process.cwd(), ".causehound", "jobs"))));
  }
  const checked = new Set(postgresUrl ? [postgresUrl] : []);
  try {
    for (const [name, region] of Object.entries(runtimeConfig(env).regions.regions)) {
      if (!region.postgresUrlEnv) continue;
      const regionalUrl = env[region.postgresUrlEnv]?.trim();
      if (!regionalUrl) {
        checks.push({ name: `region-${name}-postgres`, status: "error", durationMs: 0 });
        continue;
      }
      if (checked.has(regionalUrl)) continue;
      checked.add(regionalUrl);
      checks.push(await measure(`region-${name}-postgres`, () => checkPostgres(regionalUrl)));
    }
  } catch { /* configuration check already records invalid region JSON */ }
  checks.push(await measure("artifact-quarantine", () => writableDirectory(env.CAUSEHOUND_QUARANTINE_DIR ?? path.join(process.cwd(), ".causehound", "quarantine"))));
  if (!postgresUrl && env.CAUSEHOUND_SAML_CACHE_DIR) checks.push(await measure("saml-cache", () => writableDirectory(env.CAUSEHOUND_SAML_CACHE_DIR!)));
  return { ready: checks.every((check) => check.status === "ok"), checks };
}

async function checkPostgres(url: string): Promise<void> {
  const client = await withTimeout(getSqlClient(url), 2_500);
  if (!client) throw new Error("PostgreSQL client unavailable");
  await withTimeout(client.query("SELECT 1"), 2_500);
}

async function writableDirectory(directory: string): Promise<void> {
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  await fs.access(directory, constants.R_OK | constants.W_OK);
}

async function measure(name: string, operation: () => Promise<unknown>): Promise<ReadinessCheck> {
  const started = Date.now();
  try {
    await operation();
    return { name, status: "ok", durationMs: Date.now() - started };
  } catch {
    return { name, status: "error", durationMs: Date.now() - started };
  }
}

function withTimeout<T>(operation: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Readiness check timed out")), timeoutMs);
    operation.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (error) => { clearTimeout(timer); reject(error); }
    );
  });
}
