import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/server";
import { hasRole } from "@/lib/auth/session";
import { GitHubAppClient } from "@/lib/codehost/github-app";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  if (!hasRole(session, "admin")) return NextResponse.json({ error: "Admin role required." }, { status: 403 });
  const client = GitHubAppClient.fromEnvironment();
  if (!client) return NextResponse.json({ error: "GitHub App credentials are not configured.", configured: false }, { status: 503 });
  try {
    const installations = await client.listInstallations();
    const result = [];
    for (const installation of installations.slice(0, 25)) {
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
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "GitHub App request failed." }, { status: 502 });
  }
}
