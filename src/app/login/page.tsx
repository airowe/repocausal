import { redirect } from "next/navigation";
import Link from "next/link";
import { getSession } from "@/lib/auth/server";
import { LoginForm } from "@/components/auth/login-form";
import { oidcConfigFromEnv } from "@/lib/auth/oidc";
import { samlConfigFromEnv } from "@/lib/auth/saml";
import { samlLoginEnabled } from "@/lib/auth/saml-session";

export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const next = safeNext(Array.isArray(params.next) ? params.next[0] : params.next);
  if (await getSession()) redirect(next);
  return (
    <main id="main-content" tabIndex={-1} className="flex min-h-screen items-center justify-center bg-canvas p-6">
      <div className="w-full max-w-sm">
        <div className="mb-6">
          <div className="text-[10px] uppercase tracking-[0.14em] text-amber">RepoCausal</div>
          <h1 className="mt-2 text-xl font-semibold tracking-[-0.02em] text-ink">Incident inbox access</h1>
          <p className="mt-2 text-[11px] leading-5 text-muted">Enter the access token configured by the operator. The session is stored in an HTTP-only signed cookie.</p>
        </div>
        <LoginForm next={next} oidcEnabled={Boolean(oidcConfigFromEnv())} samlEnabled={samlLoginEnabled(samlConfigFromEnv())} />
        <div className="mt-3 text-center text-[10px] leading-5 text-faint">
          No token yet? <Link href="/" className="text-cyan hover:underline">Explore the offline investigation demo</Link>.
        </div>
      </div>
    </main>
  );
}

function safeNext(value: string | undefined): string {
  return value && value.startsWith("/") && !value.startsWith("//") ? value : "/inbox";
}
