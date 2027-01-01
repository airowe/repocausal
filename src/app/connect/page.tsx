import Link from "next/link";
import { ArrowLeft, Github } from "lucide-react";
import { getSession } from "@/lib/auth/server";
import { hasRole } from "@/lib/auth/session";
import { githubAppInstallUrl } from "@/lib/codehost/github-app";
import { GitHubRepositoryPicker } from "@/components/codehost/github-repository-picker";
import { Badge } from "@/components/ui/badge";

export const dynamic = "force-dynamic";

const PATHS = [
  {
    id: "developer",
    title: "Developer",
    detail: "Scan a local repository, then run one authorized investigation with a trusted test command. The working tree is never patched.",
    command: "pnpm cli onboard --repo ./my-project --bug \"Profile returns the old email after an update\" --test-command \"pnpm test\""
  },
  {
    id: "agent",
    title: "Coding agent",
    detail: "Point Cursor, Claude Code, Codex or VS Code at the local MCP server. Live investigate calls still require authorizeRemoteAnalysis.",
    command: "pnpm build:cli && pnpm mcp"
  },
  {
    id: "team",
    title: "Team CI",
    detail: "Copy the sample workflow into the application repository. It investigates only when an operator starts it, and it never publishes.",
    command: "pnpm cli onboard --write-workflow .github/workflows/causehound-investigate.yml"
  },
  {
    id: "company",
    title: "Company",
    detail: "Self-host the app, send incidents to the authenticated inbox, and keep publication behind admin review. Intake does not call the model.",
    command: "Open /admin after deploy and finish the first-run checklist."
  }
] as const;

export default async function ConnectPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await getSession();
  const admin = Boolean(session && hasRole(session, "admin"));
  const params = await searchParams;
  const installation = Array.isArray(params.installation) ? params.installation[0] : params.installation;
  return (
    <div className="min-h-screen bg-canvas">
      <header className="flex h-12 items-center justify-between border-b border-line px-4">
        <div className="flex items-center gap-4">
          <Link href="/" className="flex items-center gap-1.5 text-[11px] text-faint hover:text-muted"><ArrowLeft className="size-3" /> Investigation</Link>
          <span className="flex items-center gap-1.5 text-[12px] font-medium text-ink"><Github className="size-3.5" /> Connect</span>
        </div>
        <Badge variant="outline">{session ? `${session.sub} · ${session.role}` : "local setup"}</Badge>
      </header>
      <main id="main-content" tabIndex={-1} className="mx-auto max-w-6xl p-5">
        <div className="mb-5">
          <h1 className="text-xl font-semibold tracking-[-0.02em] text-ink">Put Causehound in the delivery loop</h1>
          <p className="mt-1 max-w-3xl text-[11px] leading-5 text-muted">Start with a local scan. A live analysis needs a server-side model key and explicit authorization. Publication stays a human decision.</p>
        </div>
        <div className="grid min-w-0 gap-3 md:grid-cols-2">
          {PATHS.map((item) => (
            <section key={item.id} className="min-w-0 rounded-lg border border-line bg-panel p-4">
              <h2 className="text-[12px] font-medium text-ink">{item.title}</h2>
              <p className="mt-2 text-[11px] leading-5 text-muted">{item.detail}</p>
              <pre tabIndex={0} aria-label={`${item.title} command`} className="mono mt-3 max-w-full overflow-x-auto rounded border border-line bg-[#080b0f] p-3 text-[9px] leading-4 text-faint">{item.command}</pre>
            </section>
          ))}
        </div>
        <section className="mt-6">
          <h2 className="text-[12px] font-medium text-ink">GitHub App</h2>
          {admin ? (
            <>
              <p className="mt-1 mb-4 max-w-2xl text-[11px] leading-5 text-muted">Discover installations authorized to the GitHub App. Repository access is scoped by the installation, and tokens are minted only when publishing.</p>
              <GitHubRepositoryPicker installUrl={githubAppInstallUrl()} focusInstallationId={installation} />
            </>
          ) : (
            <p className="mt-2 max-w-2xl text-[11px] leading-5 text-muted">
              Sign in as an admin to install the GitHub App and list authorized repositories. Local investigation, CI and inbox intake do not need that install.{" "}
              <Link href="/login?next=/connect" className="text-cyan underline hover:text-ink">Admin sign-in</Link>
            </p>
          )}
        </section>
      </main>
    </div>
  );
}
