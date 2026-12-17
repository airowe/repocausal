import { afterEach, describe, expect, it } from "vitest";
import { GET } from "@/app/api/health/route";

const previous = { ...process.env };
afterEach(() => { process.env = { ...previous }; });

describe("health route", () => {
  it("reports deployment posture without returning secrets", async () => {
    process.env.REPOCAUSAL_POSTGRES_URL = "postgres://user:super-secret@db/app";
    process.env.REPOCAUSAL_CMK = Buffer.alloc(32, 7).toString("base64");
    process.env.REPOCAUSAL_OIDC_ISSUER = "https://id.example";
    process.env.REPOCAUSAL_OIDC_CLIENT_ID = "client";
    process.env.REPOCAUSAL_OIDC_CLIENT_SECRET = "oidc-super-secret";
    process.env.REPOCAUSAL_OIDC_REDIRECT_URI = "https://app.example/callback";
    process.env.REPOCAUSAL_AIR_GAPPED = "1";
    process.env.REPOCAUSAL_REGIONS = JSON.stringify({ defaultRegion: "eu", regions: { eu: { label: "EU" } } });
    const response = await GET();
    const body = await response.json();
    expect(body).toMatchObject({ status: "ok", metadataStore: "postgres", region: "eu", regionLabel: "EU", airGapped: true, customerKeyConfigured: true, sso: { oidc: true } });
    expect(JSON.stringify(body)).not.toContain("super-secret");
  });
});
