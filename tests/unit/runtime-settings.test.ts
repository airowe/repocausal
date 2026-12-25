import { afterEach, describe, expect, it } from "vitest";
import path from "node:path";
import {
  DEFAULT_PROVIDER_AVAILABILITY_TTL_MS,
  DEFAULT_RATE_LIMIT_PER_MINUTE,
  DEFAULT_SAVANT_BASE_URL,
  DEFAULT_SAVANT_MODEL,
  DEFAULT_TENANT,
  DEFAULT_WEBHOOK_REPLAY_TTL_MS,
  authSettings,
  isProduction,
  metricsSettings,
  notificationSettings,
  providerSettings,
  rateLimitSettings,
  resolvedRateLimitPerMinute,
  resolvedReplayTtlMs,
  savantSettings,
  securitySettings,
  storageSettings,
  webhookSettings
} from "@/lib/runtime/settings";
import { validateRuntimeSettings } from "@/lib/runtime/validate";
import { handleMcpRequest } from "@/lib/mcp/server";

const managed = ["CAUSEHOUND_TENANT_ID", "CAUSEHOUND_INBOX_TOKEN", "CAUSEHOUND_POSTGRES_URL", "CAUSEHOUND_ROOT"] as const;
const previous: Record<string, string | undefined> = {};
for (const name of managed) previous[name] = process.env[name];
afterEach(() => {
  for (const name of managed) {
    if (previous[name] === undefined) delete process.env[name];
    else process.env[name] = previous[name];
  }
});

describe("runtime settings", () => {
  it("provides stable defaults for an empty environment", () => {
    expect(authSettings({})).toEqual({
      inboxToken: undefined,
      viewerToken: undefined,
      sessionSecret: undefined,
      tenant: DEFAULT_TENANT,
      inboxRetentionDays: undefined,
      samlGroupClaim: undefined,
      samlTenantClaim: undefined
    });
    expect(savantSettings({})).toEqual({
      apiKey: undefined,
      baseUrl: DEFAULT_SAVANT_BASE_URL,
      model: DEFAULT_SAVANT_MODEL,
      api: "responses",
      reasoning: undefined,
      maxRequests: undefined
    });
    expect(metricsSettings({})).toEqual({
      metricsToken: undefined,
      providerAvailabilityTtlMs: DEFAULT_PROVIDER_AVAILABILITY_TTL_MS,
      disableDataCache: undefined
    });
    expect(isProduction({})).toBe(false);
    expect(isProduction({ NODE_ENV: "production" })).toBe(true);
    const storage = storageSettings({});
    expect(storage).toMatchObject({
      postgresUrl: null,
      root: undefined,
      debugRoot: undefined,
      inboxDir: path.join(process.cwd(), ".causehound", "inbox"),
      replayDir: path.join(process.cwd(), ".causehound", "webhook-replays"),
      rateLimitDir: path.join(process.cwd(), ".causehound", "rate-limits"),
      jobDir: path.join(process.cwd(), ".causehound", "jobs"),
      quarantineDir: path.join(process.cwd(), ".causehound", "quarantine"),
      environmentDir: path.join(process.cwd(), ".causehound", "environments"),
      memoryFileOverride: null,
      operatorMemoryFile: path.join(process.cwd(), ".causehound", "memory", "operator-memory.json"),
      operatorMemoryFileOverride: null,
      evidenceLedgerFileOverride: null,
      sessionRevocationFileOverride: null,
      jobControlFileOverride: null,
      samlCacheDirOverride: null
    });
  });

  it("maps every grouped environment variable", () => {
    const env = {
      CAUSEHOUND_INBOX_TOKEN: "admin",
      CAUSEHOUND_VIEWER_TOKEN: "viewer",
      CAUSEHOUND_SESSION_SECRET: "secret",
      CAUSEHOUND_TENANT_ID: "acme",
      CAUSEHOUND_INBOX_RETENTION_DAYS: "14",
      CAUSEHOUND_SAML_GROUP_CLAIM: "roles",
      CAUSEHOUND_SAML_TENANT_CLAIM: "org",
      CAUSEHOUND_WEBHOOK_SECRET: "shared",
      CAUSEHOUND_TENANT_WEBHOOK_SECRETS: "{}",
      CAUSEHOUND_GITHUB_WEBHOOK_SECRET: "github",
      CAUSEHOUND_SENTRY_CLIENT_SECRET: "sentry",
      CAUSEHOUND_DATADOG_WEBHOOK_SECRET: "datadog",
      CAUSEHOUND_OPENTELEMETRY_WEBHOOK_SECRET: "otel",
      SLACK_SIGNING_SECRET: "slack-signing",
      CAUSEHOUND_SLACK_TEAM_TENANTS: '{"T1":"acme"}',
      CAUSEHOUND_SLACK_APPROVER_IDS: "U1,U2",
      CAUSEHOUND_WEBHOOK_REPLAY_DIR: "/state/replays",
      CAUSEHOUND_WEBHOOK_REPLAY_TTL_MS: "1234",
      CAUSEHOUND_RATE_LIMIT_PER_MINUTE: "120",
      CAUSEHOUND_RATE_LIMIT_DIR: "/state/rate",
      CAUSEHOUND_TRUSTED_PROXY_HOPS: "2",
      CAUSEHOUND_POSTGRES_URL: "postgres://db/app",
      CAUSEHOUND_ROOT: "/repos",
      CAUSEHOUND_DEBUG_ROOT: "/symbols",
      CAUSEHOUND_INBOX_DIR: "/state/inbox",
      CAUSEHOUND_JOB_DIR: "/state/jobs",
      CAUSEHOUND_QUARANTINE_DIR: "/state/quarantine",
      CAUSEHOUND_ANALYSIS_CACHE_DIR: "/state/cache",
      CAUSEHOUND_ENV_DIR: "/state/env",
      CAUSEHOUND_MEMORY_FILE: "/state/memory.json",
      CAUSEHOUND_EVIDENCE_LEDGER: "/state/ledger.jsonl",
      CAUSEHOUND_SESSION_REVOCATION_FILE: "/state/revoked.json",
      CAUSEHOUND_JOB_CONTROL_FILE: "/state/control.json",
      CAUSEHOUND_SAML_CACHE_DIR: "/state/saml",
      CAUSEHOUND_SERVICE_MAP: '{"api":"acme/api"}',
      CAUSEHOUND_TEAM_MAP: '{"admins":{"role":"admin"}}',
      CAUSEHOUND_MAX_ARTIFACT_BYTES: "2048",
      CAUSEHOUND_ARTIFACT_BACKEND: "file",
      CAUSEHOUND_CMK: "cmk",
      CAUSEHOUND_CMK_FILE: "/state/cmk",
      CAUSEHOUND_LEDGER_SIGNING_KEY: "signing",
      SUBQ_API_KEY: "subq-key",
      SUBQ_BASE_URL: "https://savant.example/v1/",
      SUBQ_SAVANT_MODEL: "subq-savant-test",
      CAUSEHOUND_MAX_REQUESTS: "7",
      CAUSEHOUND_AIR_GAPPED: "1",
      CAUSEHOUND_SCAN_CONCURRENCY: "12",
      BROWSERSTACK_USERNAME: "bs-user",
      BROWSERSTACK_ACCESS_KEY: "bs-key",
      GITHUB_APP_ID: "123",
      GITHUB_APP_PRIVATE_KEY: "key",
      GITHUB_APP_SLUG: "causehound",
      GITLAB_TOKEN: "gl-token",
      GITLAB_PROJECT_ID: "42",
      GITLAB_URL: "https://gitlab.example/",
      CAUSEHOUND_SLACK_WEBHOOK_URL: "https://hooks.example/slack",
      CAUSEHOUND_TEAMS_WEBHOOK_URL: "https://hooks.example/teams",
      CAUSEHOUND_PAGERDUTY_ROUTING_KEY: "pd-key",
      CAUSEHOUND_NOTIFICATION_POLICY: '{"defaultAction":"notify"}',
      CAUSEHOUND_NOTIFICATION_RETRY_BASE_MS: "10",
      CAUSEHOUND_METRICS_TOKEN: "metrics",
      CAUSEHOUND_PROVIDER_AVAILABILITY_TTL_MS: "9876",
      CAUSEHOUND_DISABLE_DATA_CACHE: "1"
    };
    expect(authSettings(env)).toMatchObject({ inboxToken: "admin", viewerToken: "viewer", sessionSecret: "secret", tenant: "acme", inboxRetentionDays: "14", samlGroupClaim: "roles", samlTenantClaim: "org" });
    const webhooks = webhookSettings(env);
    expect(webhooks).toMatchObject({
      sharedSecret: "shared",
      tenantSecrets: "{}",
      githubSecret: "github",
      sentrySecret: "sentry",
      slackSigningSecret: "slack-signing",
      slackTeamTenants: '{"T1":"acme"}',
      slackApproverIds: "U1,U2",
      replayDir: "/state/replays",
      replayTtlMs: "1234"
    });
    expect(webhooks.sourceSecret("datadog")).toBe("datadog");
    expect(webhooks.sourceSecret("opentelemetry")).toBe("otel");
    expect(rateLimitSettings(env)).toEqual({ perMinute: "120", dir: "/state/rate", trustedProxyHops: "2" });
    expect(storageSettings(env)).toMatchObject({
      postgresUrl: "postgres://db/app",
      root: "/repos",
      debugRoot: "/symbols",
      inboxDir: "/state/inbox",
      jobDir: "/state/jobs",
      quarantineDir: "/state/quarantine",
      analysisCacheDir: "/state/cache",
      environmentDir: "/state/env",
      memoryFile: "/state/memory.json",
      memoryFileOverride: "/state/memory.json",
      operatorMemoryFile: "/state/operator-memory.json",
      operatorMemoryFileOverride: null,
      evidenceLedgerFile: "/state/ledger.jsonl",
      evidenceLedgerFileOverride: "/state/ledger.jsonl",
      sessionRevocationFile: "/state/revoked.json",
      sessionRevocationFileOverride: "/state/revoked.json",
      jobControlFile: "/state/control.json",
      jobControlFileOverride: "/state/control.json",
      samlCacheDir: "/state/saml",
      samlCacheDirOverride: "/state/saml",
      serviceMap: '{"api":"acme/api"}',
      teamMap: '{"admins":{"role":"admin"}}',
      maxArtifactBytes: "2048",
      artifactBackend: "file"
    });
    expect(securitySettings(env)).toEqual({ cmk: "cmk", cmkFile: "/state/cmk", ledgerSigningKey: "signing" });
    expect(savantSettings(env)).toEqual({ apiKey: "subq-key", baseUrl: "https://savant.example/v1", model: "subq-savant-test", api: "responses", reasoning: undefined, maxRequests: "7" });
    expect(savantSettings({
      CAUSEHOUND_MODEL_API_KEY: "model-key",
      CAUSEHOUND_MODEL_BASE_URL: "https://models.example/v1/",
      CAUSEHOUND_MODEL: "any-model",
      SUBQ_API_KEY: "subq-key",
      SUBQ_BASE_URL: "https://api.subq.ai/v1",
      SUBQ_SAVANT_MODEL: "subq-savant-1.4"
    })).toEqual({ apiKey: "model-key", baseUrl: "https://models.example/v1", model: "any-model", api: "chat", reasoning: undefined, maxRequests: undefined });
    expect(() => savantSettings({ CAUSEHOUND_MODEL_API: "grpc" })).toThrow("CAUSEHOUND_MODEL_API must be responses or chat");
    expect(providerSettings(env)).toMatchObject({
      airGapped: true,
      scanConcurrency: "12",
      browserstackUsername: "bs-user",
      browserstackAccessKey: "bs-key",
      githubAppId: "123",
      githubAppPrivateKey: "key",
      githubAppSlug: "causehound",
      gitlabToken: "gl-token",
      gitlabProjectId: "42",
      gitlabUrl: "https://gitlab.example/"
    });
    expect(notificationSettings(env)).toEqual({
      slackWebhookUrl: "https://hooks.example/slack",
      teamsWebhookUrl: "https://hooks.example/teams",
      pagerdutyRoutingKey: "pd-key",
      policy: '{"defaultAction":"notify"}',
      retryBaseMs: "10"
    });
    expect(metricsSettings(env)).toEqual({ metricsToken: "metrics", providerAvailabilityTtlMs: 9876, disableDataCache: "1" });
  });

  it("falls back from invalid provider availability TTL values and reads live environment changes", () => {
    expect(metricsSettings({ CAUSEHOUND_PROVIDER_AVAILABILITY_TTL_MS: "0" }).providerAvailabilityTtlMs).toBe(0);
    expect(metricsSettings({ CAUSEHOUND_PROVIDER_AVAILABILITY_TTL_MS: "nope" }).providerAvailabilityTtlMs).toBe(30_000);
    process.env.CAUSEHOUND_TENANT_ID = "dynamic-tenant";
    expect(authSettings().tenant).toBe("dynamic-tenant");
    process.env.CAUSEHOUND_TENANT_ID = "next-tenant";
    expect(authSettings().tenant).toBe("next-tenant");
  });

  it("normalizes blank settings and resolves replay and rate-limit defaults", () => {
    expect(authSettings({ CAUSEHOUND_TENANT_ID: "" }).tenant).toBe(DEFAULT_TENANT);
    expect(authSettings({ CAUSEHOUND_TENANT_ID: "   " }).tenant).toBe(DEFAULT_TENANT);
    expect(authSettings({ CAUSEHOUND_TENANT_ID: " acme " }).tenant).toBe("acme");
    expect(storageSettings({ CAUSEHOUND_ROOT: "" }).root).toBeUndefined();
    expect(storageSettings({ CAUSEHOUND_ROOT: " /repos " }).root).toBe("/repos");
    expect(storageSettings({ CAUSEHOUND_ROOT: "/repos", CAUSEHOUND_DEBUG_ROOT: "" }).debugRoot).toBe("/repos");
    expect(storageSettings({ CAUSEHOUND_POSTGRES_URL: "   ", CAUSEHOUND_INBOX_DIR: "", CAUSEHOUND_JOB_DIR: " " })).toMatchObject({
      postgresUrl: null,
      inboxDir: path.join(process.cwd(), ".causehound", "inbox"),
      jobDir: path.join(process.cwd(), ".causehound", "jobs")
    });
    expect(resolvedReplayTtlMs({ CAUSEHOUND_WEBHOOK_REPLAY_TTL_MS: "" })).toBe(DEFAULT_WEBHOOK_REPLAY_TTL_MS);
    expect(resolvedReplayTtlMs({ CAUSEHOUND_WEBHOOK_REPLAY_TTL_MS: "   " })).toBe(DEFAULT_WEBHOOK_REPLAY_TTL_MS);
    expect(resolvedReplayTtlMs({ CAUSEHOUND_WEBHOOK_REPLAY_TTL_MS: "1234" })).toBe(1234);
    expect(resolvedRateLimitPerMinute({ CAUSEHOUND_RATE_LIMIT_PER_MINUTE: "" })).toBe(DEFAULT_RATE_LIMIT_PER_MINUTE);
    expect(resolvedRateLimitPerMinute({ CAUSEHOUND_RATE_LIMIT_PER_MINUTE: "   " })).toBe(DEFAULT_RATE_LIMIT_PER_MINUTE);
    expect(resolvedRateLimitPerMinute({ CAUSEHOUND_RATE_LIMIT_PER_MINUTE: "120" })).toBe(120);
  });

  it("rejects invalid replay TTL and rate-limit settings", () => {
    expect(() => resolvedReplayTtlMs({ CAUSEHOUND_WEBHOOK_REPLAY_TTL_MS: "abc" })).toThrow("CAUSEHOUND_WEBHOOK_REPLAY_TTL_MS must be a positive integer");
    expect(() => resolvedReplayTtlMs({ CAUSEHOUND_WEBHOOK_REPLAY_TTL_MS: "0" })).toThrow("CAUSEHOUND_WEBHOOK_REPLAY_TTL_MS must be a positive integer");
    expect(() => resolvedRateLimitPerMinute({ CAUSEHOUND_RATE_LIMIT_PER_MINUTE: "abc" })).toThrow("CAUSEHOUND_RATE_LIMIT_PER_MINUTE must be a positive integer");
    expect(() => resolvedRateLimitPerMinute({ CAUSEHOUND_RATE_LIMIT_PER_MINUTE: "0" })).toThrow("CAUSEHOUND_RATE_LIMIT_PER_MINUTE must be a positive integer");
  });

  it("falls back to the process working directory when CAUSEHOUND_ROOT is blank", async () => {
    process.env.CAUSEHOUND_ROOT = "";
    const response = await handleMcpRequest({
      jsonrpc: "2.0",
      id: 21,
      method: "tools/call",
      params: { name: "review_incident", arguments: { analysisPath: "data/demo/RC-02.json" } }
    });
    expect(response?.error).toBeUndefined();
    const content = (response?.result as { content: Array<{ text: string }> }).content[0].text;
    expect(content).toContain('"decision": "accept"');
  });

  it("requires a session secret when token or SSO login is configured", () => {
    const secret = "x".repeat(24);
    expect(() => validateRuntimeSettings({ CAUSEHOUND_INBOX_TOKEN: "token" })).toThrow("CAUSEHOUND_SESSION_SECRET must be at least 24 characters");
    expect(() => validateRuntimeSettings({ CAUSEHOUND_INBOX_TOKEN: "token", CAUSEHOUND_SESSION_SECRET: "short" })).toThrow("CAUSEHOUND_SESSION_SECRET must be at least 24 characters");
    expect(() => validateRuntimeSettings({ CAUSEHOUND_VIEWER_TOKEN: "token", CAUSEHOUND_SESSION_SECRET: "short" })).toThrow("CAUSEHOUND_SESSION_SECRET must be at least 24 characters");
    expect(() => validateRuntimeSettings({
      CAUSEHOUND_OIDC_ISSUER: "https://id.example",
      CAUSEHOUND_OIDC_CLIENT_ID: "client",
      CAUSEHOUND_OIDC_CLIENT_SECRET: "secret",
      CAUSEHOUND_OIDC_REDIRECT_URI: "https://app.example/callback"
    })).toThrow("CAUSEHOUND_SESSION_SECRET must be at least 24 characters");
    expect(() => validateRuntimeSettings({
      CAUSEHOUND_SAML_ENTITY_ID: "https://app.example/saml",
      CAUSEHOUND_SAML_ACS_URL: "https://app.example/acs",
      CAUSEHOUND_SESSION_SECRET: "short"
    })).toThrow("CAUSEHOUND_SESSION_SECRET must be at least 24 characters");
    expect(() => validateRuntimeSettings({ CAUSEHOUND_INBOX_TOKEN: "token", CAUSEHOUND_SESSION_SECRET: secret })).not.toThrow();
    expect(() => validateRuntimeSettings({ CAUSEHOUND_INBOX_TOKEN: "replace-me", CAUSEHOUND_SESSION_SECRET: secret })).toThrow("CAUSEHOUND_INBOX_TOKEN must be replaced with a real secret");
    expect(() => validateRuntimeSettings({ CAUSEHOUND_INBOX_TOKEN: "token", CAUSEHOUND_SESSION_SECRET: "replace-with-at-least-24-random-characters" })).toThrow("CAUSEHOUND_SESSION_SECRET must be replaced with a real secret");
    expect(() => validateRuntimeSettings({ CAUSEHOUND_TENANT_WEBHOOK_SECRETS: "{}" })).toThrow("Tenant webhook secrets must include at least one tenant secret");
    expect(() => validateRuntimeSettings({ CAUSEHOUND_VIEWER_TOKEN: "token", CAUSEHOUND_SESSION_SECRET: secret })).not.toThrow();
    expect(() => validateRuntimeSettings({ CAUSEHOUND_INBOX_TOKEN: "   " })).not.toThrow();
  });

  it("validates replay TTL and rate-limit values through the startup validator", () => {
    expect(() => validateRuntimeSettings({ CAUSEHOUND_WEBHOOK_REPLAY_TTL_MS: "abc" })).toThrow("CAUSEHOUND_WEBHOOK_REPLAY_TTL_MS must be a positive integer");
    expect(() => validateRuntimeSettings({ CAUSEHOUND_WEBHOOK_REPLAY_TTL_MS: "0" })).toThrow("CAUSEHOUND_WEBHOOK_REPLAY_TTL_MS must be a positive integer");
    expect(() => validateRuntimeSettings({ CAUSEHOUND_RATE_LIMIT_PER_MINUTE: "abc" })).toThrow("CAUSEHOUND_RATE_LIMIT_PER_MINUTE must be a positive integer");
    expect(() => validateRuntimeSettings({ CAUSEHOUND_RATE_LIMIT_PER_MINUTE: "0" })).toThrow("CAUSEHOUND_RATE_LIMIT_PER_MINUTE must be a positive integer");
    expect(() => validateRuntimeSettings({ CAUSEHOUND_WEBHOOK_REPLAY_TTL_MS: "", CAUSEHOUND_RATE_LIMIT_PER_MINUTE: "" })).not.toThrow();
  });

  it("validates JSON, security and identity settings through one startup validator", () => {
    expect(() => validateRuntimeSettings({})).not.toThrow();
    expect(() => validateRuntimeSettings({ CAUSEHOUND_REGIONS: "{" })).toThrow();
    expect(() => validateRuntimeSettings({ CAUSEHOUND_TENANT_WEBHOOK_SECRETS: "[]" })).toThrow("Tenant webhook secrets must be an object");
    expect(() => validateRuntimeSettings({ CAUSEHOUND_TEAM_MAP: "[]" })).toThrow("Team map must be an object");
    expect(() => validateRuntimeSettings({ CAUSEHOUND_NOTIFICATION_POLICY: '{"rules":"bad"}' })).toThrow();
    expect(() => validateRuntimeSettings({ CAUSEHOUND_CMK: "too-short" })).toThrow("Customer-managed keys must be exactly 32 bytes");
    expect(() => validateRuntimeSettings({ CAUSEHOUND_SAML_ENTITY_ID: "not-a-url", CAUSEHOUND_SAML_ACS_URL: "https://sp.example/acs" })).toThrow("SAML entity ID and ACS URL must be absolute URLs");
    expect(() => validateRuntimeSettings({
      CAUSEHOUND_TENANT_WEBHOOK_SECRETS: '{"acme":"secret"}',
      CAUSEHOUND_TEAM_MAP: '{"admins":{"role":"admin"}}',
      CAUSEHOUND_NOTIFICATION_POLICY: '{"defaultAction":"notify"}',
      CAUSEHOUND_MAX_REQUESTS: "5"
    })).not.toThrow();
    expect(() => validateRuntimeSettings({ CAUSEHOUND_MODEL_API: "grpc" })).toThrow("CAUSEHOUND_MODEL_API must be responses or chat");
  });
});
