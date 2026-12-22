import { pruneRevokedSessions } from "@/lib/auth/revocation";
import { FileSamlCache } from "@/lib/auth/saml-session";
import { FileRateLimiter } from "@/lib/http/rate-limit";
import { FileReplayGuard } from "@/lib/intake/replay-guard";
import { PostgresCoordination } from "@/lib/persistence/postgres-coordination";
import { storageSettings } from "@/lib/runtime/settings";

export interface SecurityRetentionResult {
  backend: "postgres" | "files";
  revokedSessions: number;
  rateLimits: number;
  webhookReplays: number;
  samlCache: number;
}

export async function pruneExpiredSecurityRecords(): Promise<SecurityRetentionResult> {
  const settings = storageSettings();
  const postgres = settings.postgresUrl ? await PostgresCoordination.fromEnvironment() : null;
  if (postgres) {
    await postgres.migrate(settings.postgresUrl!);
    const pruned = await postgres.pruneExpired();
    const fileRevocations = settings.sessionRevocationFileOverride ? await pruneRevokedSessions() : 0;
    return { backend: "postgres", ...pruned, revokedSessions: pruned.revokedSessions + fileRevocations };
  }
  const [revokedSessions, rateLimits, webhookReplays, samlCache] = await Promise.all([
    pruneRevokedSessions(),
    new FileRateLimiter().pruneExpired(),
    new FileReplayGuard().pruneExpired(),
    new FileSamlCache().pruneExpired()
  ]);
  return { backend: "files", revokedSessions, rateLimits, webhookReplays, samlCache };
}
