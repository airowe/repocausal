import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/server";
import { hasRole } from "@/lib/auth/session";
import { GitHubAppClient } from "@/lib/codehost/github-app";
import { apiErrorResponse } from "@/lib/http/api-error";
import { isAirGapped } from "@/lib/runtime/policy";
import { authSettings, providerSettings } from "@/lib/runtime/settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  if (!hasRole(session, "admin")) return NextResponse.json({ error: "Admin role required." }, { status: 403 });
  if (isAirGapped()) return NextResponse.json({ error: "GitHub App requests are disabled in air-gapped mode." }, { status: 403 });
  const client = GitHubAppClient.fromEnvironment();
  if (!client) return NextResponse.json({ error: "GitHub App credentials are not configured.", configured: false }, { status: 503 });
  try {
    const allowed = githubInstallationsForTenant(session.tenant);
    if (allowed === "deny") return NextResponse.json({ error: "GitHub App installations are not mapped for this tenant." }, { status: 403 });
    const installations = await client.listInstallations();
    const result = [];
    for (const installation of installations.slice(0, 25)) {
      if (allowed && !allowed.has(installation.id)) continue;
      const repositories = await client.listRepositories(installation.id);
      result.push({
        installationId: installation.id,
        account: installation.account.login,
        accountType: installation.account.type,
        repositorySelection: installation.repository_selection ?? "unknown",
        repositories: repositories.map((repository) => ({
          id: repository.id,
          fullName: repository.full_name,
          private: repository.private,
          url: repository.html_url,
          defaultBranch: repository.default_branch
        }))
      });
    }
    return NextResponse.json({ configured: true, installations: result });
  } catch (error) { return apiErrorResponse(error, { status: 502, code: "GITHUB_APP_REQUEST_FAILED", message: "GitHub App request failed." }); }
}

function githubInstallationsForTenant(tenant: string): Set<number> | null | "deny" {
  const raw = providerSettings().githubInstallationTenants?.trim();
  if (!raw) return tenant === authSettings().tenant ? null : "deny";
  const parsed = JSON.parse(raw) as Record<string, unknown>;
  const allowed = new Set<number>();
  for (const [id, mapped] of Object.entries(parsed)) {
    if (!/^\d+$/.test(id) || typeof mapped !== "string" || mapped !== tenant) continue;
    allowed.add(Number(id));
  }
  return allowed;
}
