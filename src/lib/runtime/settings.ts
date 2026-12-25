import path from "node:path";
import { runtimeEnvironment, type RuntimeEnvironment } from "./config";

export const DEFAULT_TENANT = "default";
export const DEFAULT_SAVANT_MODEL = "subq-savant-1.4";
export const DEFAULT_SAVANT_BASE_URL = "https://api.subq.ai/v1";
export const DEFAULT_WEBHOOK_REPLAY_TTL_MS = 24 * 60 * 60_000;
export const DEFAULT_RATE_LIMIT_PER_MINUTE = 120;
export const DEFAULT_MAX_REQUESTS = 38;
export const DEFAULT_PROVIDER_AVAILABILITY_TTL_MS = 30_000;
export const DEFAULT_MAX_ARTIFACT_BYTES = 100 * 1024 * 1024;
export const DEFAULT_NOTIFICATION_RETRY_BASE_MS = 250;

function present(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

export function isProduction(env: RuntimeEnvironment = runtimeEnvironment()): boolean {
  return env.NODE_ENV === "production";
}

export function authSettings(env: RuntimeEnvironment = runtimeEnvironment()) {
  return {
    inboxToken: env.CAUSEHOUND_INBOX_TOKEN,
    viewerToken: env.CAUSEHOUND_VIEWER_TOKEN,
    sessionSecret: env.CAUSEHOUND_SESSION_SECRET,
    tenant: present(env.CAUSEHOUND_TENANT_ID) ?? DEFAULT_TENANT,
    inboxRetentionDays: env.CAUSEHOUND_INBOX_RETENTION_DAYS,
    samlGroupClaim: env.CAUSEHOUND_SAML_GROUP_CLAIM,
    samlTenantClaim: env.CAUSEHOUND_SAML_TENANT_CLAIM
  };
}

export function webhookSettings(env: RuntimeEnvironment = runtimeEnvironment()) {
  return {
    sharedSecret: env.CAUSEHOUND_WEBHOOK_SECRET,
    tenantSecrets: env.CAUSEHOUND_TENANT_WEBHOOK_SECRETS,
    githubSecret: env.CAUSEHOUND_GITHUB_WEBHOOK_SECRET,
    sentrySecret: env.CAUSEHOUND_SENTRY_CLIENT_SECRET,
    slackSigningSecret: env.SLACK_SIGNING_SECRET,
    slackTeamTenants: env.CAUSEHOUND_SLACK_TEAM_TENANTS,
    slackApproverIds: env.CAUSEHOUND_SLACK_APPROVER_IDS,
    replayDir: env.CAUSEHOUND_WEBHOOK_REPLAY_DIR,
    replayTtlMs: env.CAUSEHOUND_WEBHOOK_REPLAY_TTL_MS,
    sourceSecret(source: string): string | undefined {
      return env[`CAUSEHOUND_${source.toUpperCase().replaceAll("-", "_")}_WEBHOOK_SECRET`];
    }
  };
}

export function rateLimitSettings(env: RuntimeEnvironment = runtimeEnvironment()) {
  return {
    perMinute: env.CAUSEHOUND_RATE_LIMIT_PER_MINUTE,
    dir: env.CAUSEHOUND_RATE_LIMIT_DIR,
    trustedProxyHops: env.CAUSEHOUND_TRUSTED_PROXY_HOPS
  };
}

export function resolvedReplayTtlMs(env: RuntimeEnvironment = runtimeEnvironment()): number {
  const raw = present(env.CAUSEHOUND_WEBHOOK_REPLAY_TTL_MS);
  if (!raw) return DEFAULT_WEBHOOK_REPLAY_TTL_MS;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) {
    throw new Error("CAUSEHOUND_WEBHOOK_REPLAY_TTL_MS must be a positive integer");
  }
  return value;
}

export function resolvedRateLimitPerMinute(env: RuntimeEnvironment = runtimeEnvironment()): number {
  const raw = present(env.CAUSEHOUND_RATE_LIMIT_PER_MINUTE);
  if (!raw) return DEFAULT_RATE_LIMIT_PER_MINUTE;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) {
    throw new Error("CAUSEHOUND_RATE_LIMIT_PER_MINUTE must be a positive integer");
  }
  return value;
}

export function storageSettings(env: RuntimeEnvironment = runtimeEnvironment()) {
  const root = process.cwd();
  return {
    postgresUrl: present(env.CAUSEHOUND_POSTGRES_URL) ?? null,
    root: present(env.CAUSEHOUND_ROOT),
    debugRoot: present(env.CAUSEHOUND_DEBUG_ROOT) ?? present(env.CAUSEHOUND_ROOT),
    inboxDir: present(env.CAUSEHOUND_INBOX_DIR) ?? path.join(root, ".causehound", "inbox"),
    replayDir: present(env.CAUSEHOUND_WEBHOOK_REPLAY_DIR) ?? path.join(root, ".causehound", "webhook-replays"),
    rateLimitDir: present(env.CAUSEHOUND_RATE_LIMIT_DIR) ?? path.join(root, ".causehound", "rate-limits"),
    jobDir: present(env.CAUSEHOUND_JOB_DIR) ?? path.join(root, ".causehound", "jobs"),
    quarantineDir: present(env.CAUSEHOUND_QUARANTINE_DIR) ?? path.join(root, ".causehound", "quarantine"),
    analysisCacheDir: present(env.CAUSEHOUND_ANALYSIS_CACHE_DIR),
    environmentDir: present(env.CAUSEHOUND_ENV_DIR) ?? path.join(root, ".causehound", "environments"),
    memoryFile: present(env.CAUSEHOUND_MEMORY_FILE) ?? path.join(root, ".causehound", "memory", "causal-memory.json"),
    memoryFileOverride: present(env.CAUSEHOUND_MEMORY_FILE) ?? null,
    operatorMemoryFile: present(env.CAUSEHOUND_OPERATOR_MEMORY_FILE) ?? path.join(path.dirname(present(env.CAUSEHOUND_MEMORY_FILE) ?? path.join(root, ".causehound", "memory", "causal-memory.json")), "operator-memory.json"),
    operatorMemoryFileOverride: present(env.CAUSEHOUND_OPERATOR_MEMORY_FILE) ?? null,
    evidenceLedgerFile: present(env.CAUSEHOUND_EVIDENCE_LEDGER) ?? path.join(root, ".causehound", "audit", "evidence-ledger.jsonl"),
    evidenceLedgerFileOverride: present(env.CAUSEHOUND_EVIDENCE_LEDGER) ?? null,
    sessionRevocationFile: present(env.CAUSEHOUND_SESSION_REVOCATION_FILE) ?? path.join(root, ".causehound", "auth", "revoked-sessions.json"),
    sessionRevocationFileOverride: present(env.CAUSEHOUND_SESSION_REVOCATION_FILE) ?? null,
    jobControlFile: present(env.CAUSEHOUND_JOB_CONTROL_FILE) ?? path.join(root, ".causehound", "jobs", "control.json"),
    jobControlFileOverride: present(env.CAUSEHOUND_JOB_CONTROL_FILE) ?? null,
    samlCacheDir: present(env.CAUSEHOUND_SAML_CACHE_DIR) ?? path.join(root, ".causehound", "saml-cache"),
    samlCacheDirOverride: present(env.CAUSEHOUND_SAML_CACHE_DIR) ?? null,
    serviceMap: env.CAUSEHOUND_SERVICE_MAP,
    teamMap: env.CAUSEHOUND_TEAM_MAP,
    maxArtifactBytes: env.CAUSEHOUND_MAX_ARTIFACT_BYTES,
    artifactBackend: env.CAUSEHOUND_ARTIFACT_BACKEND
  };
}

export function securitySettings(env: RuntimeEnvironment = runtimeEnvironment()) {
  return {
    cmk: env.CAUSEHOUND_CMK,
    cmkFile: env.CAUSEHOUND_CMK_FILE,
    ledgerSigningKey: env.CAUSEHOUND_LEDGER_SIGNING_KEY
  };
}

export type ModelApi = "responses" | "chat";

export function savantSettings(env: RuntimeEnvironment = runtimeEnvironment()) {
  const apiKey = present(env.CAUSEHOUND_MODEL_API_KEY) ?? present(env.SUBQ_API_KEY);
  const baseUrl = (present(env.CAUSEHOUND_MODEL_BASE_URL) ?? present(env.SUBQ_BASE_URL) ?? DEFAULT_SAVANT_BASE_URL).replace(/\/$/, "");
  const model = present(env.CAUSEHOUND_MODEL) ?? present(env.SUBQ_SAVANT_MODEL) ?? DEFAULT_SAVANT_MODEL;
  return {
    apiKey,
    baseUrl,
    model,
    api: resolvedModelApi(env, baseUrl),
    reasoning: present(env.CAUSEHOUND_MODEL_REASONING),
    maxRequests: env.CAUSEHOUND_MAX_REQUESTS
  };
}

export function resolvedModelApi(env: RuntimeEnvironment = runtimeEnvironment(), baseUrl?: string): ModelApi {
  const raw = present(env.CAUSEHOUND_MODEL_API)?.toLowerCase();
  if (raw === "chat" || raw === "responses") return raw;
  if (raw) throw new Error("CAUSEHOUND_MODEL_API must be responses or chat");
  const resolvedBase = (baseUrl ?? present(env.CAUSEHOUND_MODEL_BASE_URL) ?? present(env.SUBQ_BASE_URL) ?? DEFAULT_SAVANT_BASE_URL).replace(/\/$/, "");
  if (present(env.CAUSEHOUND_MODEL_BASE_URL) && !isSubqBaseUrl(resolvedBase)) return "chat";
  return "responses";
}

function isSubqBaseUrl(baseUrl: string): boolean {
  try { return new URL(baseUrl).hostname === "api.subq.ai"; }
  catch { return baseUrl.includes("api.subq.ai"); }
}

export function providerSettings(env: RuntimeEnvironment = runtimeEnvironment()) {
  return {
    airGapped: ["1", "true", "yes", "on"].includes((env.CAUSEHOUND_AIR_GAPPED ?? "").trim().toLowerCase()),
    scanConcurrency: env.CAUSEHOUND_SCAN_CONCURRENCY,
    browserstackUsername: env.BROWSERSTACK_USERNAME,
    browserstackAccessKey: env.BROWSERSTACK_ACCESS_KEY,
    githubAppId: env.GITHUB_APP_ID,
    githubAppPrivateKey: env.GITHUB_APP_PRIVATE_KEY,
    githubAppSlug: env.GITHUB_APP_SLUG,
    githubInstallationTenants: env.CAUSEHOUND_GITHUB_INSTALLATION_TENANTS,
    gitlabToken: env.GITLAB_TOKEN,
    gitlabProjectId: env.GITLAB_PROJECT_ID,
    gitlabUrl: env.GITLAB_URL ?? "https://gitlab.com"
  };
}

export function notificationSettings(env: RuntimeEnvironment = runtimeEnvironment()) {
  return {
    slackWebhookUrl: env.CAUSEHOUND_SLACK_WEBHOOK_URL,
    teamsWebhookUrl: env.CAUSEHOUND_TEAMS_WEBHOOK_URL,
    pagerdutyRoutingKey: env.CAUSEHOUND_PAGERDUTY_ROUTING_KEY,
    policy: env.CAUSEHOUND_NOTIFICATION_POLICY,
    retryBaseMs: env.CAUSEHOUND_NOTIFICATION_RETRY_BASE_MS
  };
}

export function metricsSettings(env: RuntimeEnvironment = runtimeEnvironment()) {
  const raw = env.CAUSEHOUND_PROVIDER_AVAILABILITY_TTL_MS;
  const parsed = raw === undefined || raw.trim() === "" ? DEFAULT_PROVIDER_AVAILABILITY_TTL_MS : Number(raw);
  return {
    metricsToken: env.CAUSEHOUND_METRICS_TOKEN,
    providerAvailabilityTtlMs: Number.isFinite(parsed) && parsed >= 0 ? parsed : DEFAULT_PROVIDER_AVAILABILITY_TTL_MS,
    disableDataCache: env.CAUSEHOUND_DISABLE_DATA_CACHE
  };
}
