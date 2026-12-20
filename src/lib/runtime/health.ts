import { constants, promises as fs } from "node:fs";
import path from "node:path";
import { oidcConfigFromEnv } from "@/lib/auth/oidc";
import { samlConfigFromEnv } from "@/lib/auth/saml";
import { getSqlClient } from "@/lib/db/postgres";
import { DataCipher } from "@/lib/security/data-cipher";
import { isAirGapped } from "@/lib/runtime/policy";
import { regionSettings } from "@/lib/runtime/regions";
import { runtimeEnvironment, type RuntimeEnvironment } from "@/lib/runtime/config";

export interface ReadinessCheck {
  name: string;
  status: "ok" | "error";
  durationMs: number;
}

export interface ReadinessSnapshot {
  ready: boolean;
  checks: ReadinessCheck[];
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
  return {
    version: "0.1.0",
    at: new Date().toISOString(),
    subqConfigured: Boolean(env.SUBQ_API_KEY),
    savantModel: env.SUBQ_SAVANT_MODEL ?? "subq-savant-1.4",
    metadataStore: env.REPOCAUSAL_POSTGRES_URL ? "postgres" : "filesystem",
    region: region?.region ?? "invalid",
    regionLabel: region?.label ?? null,
    airGapped: isAirGapped(env),
    customerKeyConfigured,
    sso: { oidc, samlMetadata: saml },
    webhookConfigured: Boolean(env.REPOCAUSAL_WEBHOOK_SECRET || env.REPOCAUSAL_TENANT_WEBHOOK_SECRETS || env.REPOCAUSAL_GITHUB_WEBHOOK_SECRET || env.REPOCAUSAL_SENTRY_CLIENT_SECRET)
  };
}

export async function readinessSnapshot(env: RuntimeEnvironment = runtimeEnvironment()): Promise<ReadinessSnapshot> {
  const checks: ReadinessCheck[] = [];
  checks.push(await measure("configuration", async () => {
    regionSettings(undefined, undefined, env);
    if (env.REPOCAUSAL_CMK || env.REPOCAUSAL_CMK_FILE) DataCipher.fromEnvironment(env);
    oidcConfigFromEnv(env);
    samlConfigFromEnv(env);
  }));

  const postgresUrl = env.REPOCAUSAL_POSTGRES_URL;
  if (postgresUrl) {
    const database = await measure("postgres", () => checkPostgres(postgresUrl));
    checks.push({ ...database, name: "incident-store" }, { ...database, name: "job-queue" }, { ...database, name: "coordination-store" });
  } else {
    checks.push(await measure("incident-store", () => writableDirectory(env.REPOCAUSAL_INBOX_DIR ?? path.join(process.cwd(), ".repocausal", "inbox"))));
    checks.push(await measure("job-queue", () => writableDirectory(env.REPOCAUSAL_JOB_DIR ?? path.join(process.cwd(), ".repocausal", "jobs"))));
  }
  checks.push(await measure("artifact-quarantine", () => writableDirectory(env.REPOCAUSAL_QUARANTINE_DIR ?? path.join(process.cwd(), ".repocausal", "quarantine"))));
  if (!postgresUrl && env.REPOCAUSAL_SAML_CACHE_DIR) checks.push(await measure("saml-cache", () => writableDirectory(env.REPOCAUSAL_SAML_CACHE_DIR!)));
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
