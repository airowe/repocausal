import { oidcConfigFromEnv } from "@/lib/auth/oidc";
import { samlConfigFromEnv } from "@/lib/auth/saml";
import { NotificationPolicySchema } from "@/lib/notifications/policy";
import { DataCipher } from "@/lib/security/data-cipher";
import { runtimeConfig, runtimeEnvironment, type RuntimeEnvironment } from "./config";

export function validateRuntimeSettings(env: RuntimeEnvironment = runtimeEnvironment()): void {
  runtimeConfig(env);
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
  oidcConfigFromEnv(env);
  samlConfigFromEnv(env);
}
