import { oidcConfigFromEnv } from "@/lib/auth/oidc";
import { samlConfigFromEnv } from "@/lib/auth/saml";
import { NotificationPolicySchema } from "@/lib/notifications/policy";
import { DataCipher } from "@/lib/security/data-cipher";
import { runtimeConfig, runtimeEnvironment, type RuntimeEnvironment } from "./config";
import { resolvedRateLimitPerMinute, resolvedReplayTtlMs } from "./settings";

export function validateRuntimeSettings(env: RuntimeEnvironment = runtimeEnvironment()): void {
  runtimeConfig(env);
  resolvedReplayTtlMs(env);
  resolvedRateLimitPerMinute(env);
  if (env.CAUSEHOUND_TENANT_WEBHOOK_SECRETS) {
    const parsed = JSON.parse(env.CAUSEHOUND_TENANT_WEBHOOK_SECRETS) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Tenant webhook secrets must be an object");
  }
  if (env.CAUSEHOUND_TEAM_MAP) {
    const parsed = JSON.parse(env.CAUSEHOUND_TEAM_MAP) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Team map must be an object");
  }
  if (env.CAUSEHOUND_NOTIFICATION_POLICY) NotificationPolicySchema.parse(JSON.parse(env.CAUSEHOUND_NOTIFICATION_POLICY));
  if (env.CAUSEHOUND_CMK || env.CAUSEHOUND_CMK_FILE) DataCipher.fromEnvironment(env);
  const oidc = oidcConfigFromEnv(env);
  const saml = samlConfigFromEnv(env);
  const hasLogin = Boolean(env.CAUSEHOUND_INBOX_TOKEN?.trim() || env.CAUSEHOUND_VIEWER_TOKEN?.trim() || oidc || saml);
  if (hasLogin && (env.CAUSEHOUND_SESSION_SECRET?.trim().length ?? 0) < 24) {
    throw new Error("CAUSEHOUND_SESSION_SECRET must be at least 24 characters");
  }
}
