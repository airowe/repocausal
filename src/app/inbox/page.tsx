import { IncidentInbox } from "@/lib/intake/store";
import { InboxClient } from "@/components/inbox/inbox-client";

export const dynamic = "force-dynamic";

export default async function InboxPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const initialId = Array.isArray(params.incident) ? params.incident[0] : params.incident;
  const incidents = await new IncidentInbox().list();
  return <div className="flex min-h-screen flex-col bg-canvas"><InboxClient incidents={incidents} initialId={initialId} /></div>;
}
