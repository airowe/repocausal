import { NextResponse } from "next/server";
import { oidcConfigFromEnv } from "@/lib/auth/oidc";
import { samlConfigFromEnv } from "@/lib/auth/saml";
import { DataCipher } from "@/lib/security/data-cipher";
import { isAirGapped } from "@/lib/runtime/policy";
import { regionSettings } from "@/lib/runtime/regions";

export const dynamic = "force-dynamic";

export async function GET() {
  const region = regionSettings(undefined);
  return NextResponse.json({
    status: "ok",
    version: "0.1.0",
    at: new Date().toISOString(),
    subqConfigured: Boolean(process.env.SUBQ_API_KEY),
    savantModel: process.env.SUBQ_SAVANT_MODEL ?? "subq-savant-1.4",
    metadataStore: process.env.REPOCAUSAL_POSTGRES_URL ? "postgres" : "filesystem",
    region: region.region,
    regionLabel: region.label,
    airGapped: isAirGapped(),
    customerKeyConfigured: Boolean(DataCipher.fromEnvironment()),
    sso: {
      oidc: Boolean(oidcConfigFromEnv()),
      samlMetadata: Boolean(samlConfigFromEnv())
    },
    webhookConfigured: Boolean(process.env.REPOCAUSAL_WEBHOOK_SECRET || process.env.REPOCAUSAL_TENANT_WEBHOOK_SECRETS || process.env.REPOCAUSAL_GITHUB_WEBHOOK_SECRET || process.env.REPOCAUSAL_SENTRY_CLIENT_SECRET)
  });
}
