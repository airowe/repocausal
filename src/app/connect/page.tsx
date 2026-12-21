import Link from "next/link";
import { ArrowLeft, Github } from "lucide-react";
import { requireSession } from "@/lib/auth/server";
import { githubAppInstallUrl } from "@/lib/codehost/github-app";
import { GitHubRepositoryPicker } from "@/components/codehost/github-repository-picker";
import { Badge } from "@/components/ui/badge";

export const dynamic = "force-dynamic";

export default async function ConnectPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requireSession("admin", "/connect");
  const params = await searchParams;
  const installation = Array.isArray(params.installation) ? params.installation[0] : params.installation;
  return (
    <div className="min-h-screen bg-canvas">
      <header className="flex h-12 items-center justify-between border-b border-line px-4">
        <div className="flex items-center gap-4">
          <Link href="/" className="flex items-center gap-1.5 text-[11px] text-faint hover:text-muted"><ArrowLeft className="size-3" /> Investigation</Link>
          <span className="flex items-center gap-1.5 text-[12px] font-medium text-ink"><Github className="size-3.5" /> GitHub App</span>
        </div>
        <Badge variant="outline">{session.sub} · {session.role}</Badge>
      </header>
      <main id="main-content" tabIndex={-1} className="mx-auto max-w-6xl p-5">
        <div className="mb-5">
          <h1 className="text-xl font-semibold tracking-[-0.02em] text-ink">Connect a repository</h1>
          <p className="mt-1 max-w-2xl text-[11px] leading-5 text-muted">Discover installations authorized to the GitHub App. Repository access is scoped by the installation, and tokens are minted only when publishing.</p>
        </div>
        <GitHubRepositoryPicker installUrl={githubAppInstallUrl()} focusInstallationId={installation} />
      </main>
    </div>
  );
}
