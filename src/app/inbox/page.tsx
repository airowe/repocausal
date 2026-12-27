import { getIncidentStore } from "@/lib/intake/store-factory";
import { requireSession } from "@/lib/auth/server";
import { InboxClient } from "@/components/inbox/inbox-client";
import { getTenantPolicy } from "@/lib/tenants/policy";
import { huseWorkerEnabled } from "@/lib/commander/huse-worker";
import { authSettings } from "@/lib/runtime/settings";

export const dynamic = "force-dynamic";

export default async function InboxPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const initialId = Array.isArray(params.incident) ? params.incident[0] : params.incident;
  const session = await requireSession("viewer");
  const inbox = await getIncidentStore(session.tenant);
  const policy = await getTenantPolicy(session.tenant);
  const retentionDays = policy.retentionDays ?? Number(authSettings().inboxRetentionDays ?? 0);
  if (Number.isFinite(retentionDays) && retentionDays >= 1) await inbox.prune(retentionDays, session.tenant);
  const incidents = await inbox.list(200, { tenant: session.tenant });
  const total = await inbox.count({ tenant: session.tenant });
  return <div className="flex min-h-screen flex-col bg-canvas"><InboxClient incidents={incidents} total={total} initialId={initialId} role={session.role} actor={session.sub} huseWorker={huseWorkerEnabled()} /></div>;
}
