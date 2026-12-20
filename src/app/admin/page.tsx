import Link from "next/link";
import { ArrowLeft, BarChart3, Database, Inbox, KeyRound, LockKeyhole, ServerCog, ShieldCheck, Workflow } from "lucide-react";
import { requireSession } from "@/lib/auth/server";
import { oidcConfigFromEnv } from "@/lib/auth/oidc";
import { samlConfigFromEnv } from "@/lib/auth/saml";
import { DataCipher } from "@/lib/security/data-cipher";
import { getIncidentStore } from "@/lib/intake/store-factory";
import { collectAuditEntries } from "@/lib/audit/export";
import { createDefaultGateway } from "@/lib/execution/adapters";
import { isAirGapped } from "@/lib/runtime/policy";
import { Badge } from "@/components/ui/badge";
import { TenantDataControls } from "@/components/admin/tenant-data-controls";
import { TeamMapEditor } from "@/components/admin/team-map-editor";
import { TenantPolicyEditor } from "@/components/admin/tenant-policy-editor";
import { loadTeamMap, teamMapForTenant } from "@/lib/auth/team-map";
import { getJobQueue } from "@/lib/jobs/queue-factory";
import { getQueueControl } from "@/lib/jobs/control";
import { HuseControl } from "@/components/admin/huse-control";
import { HuseApprovals, type HuseApproval } from "@/components/admin/huse-approvals";
import { HuseActivity, type HuseActivityItem } from "@/components/admin/huse-activity";
import { getTenantPolicy } from "@/lib/tenants/policy";
import { EvidenceLedger } from "@/lib/audit/evidence-ledger";
import { SetupChecklist, type SetupCheck } from "@/components/admin/setup-checklist";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const session = await requireSession("admin", "/admin");
  const store = await getIncidentStore(session.tenant);
  const [providers, auditEntries, incidents] = await Promise.all([
    createDefaultGateway().providers(),
    collectAuditEntries(),
    store.list(1_000, { tenant: session.tenant })
  ]);
  const archives = "listTenantArchives" in store && typeof store.listTenantArchives === "function"
    ? await (store as { listTenantArchives: (tenant: string) => Promise<Array<{ id: string; archivedAt: string; documentCount: number }>> }).listTenantArchives(session.tenant)
    : [];
  const [teamMap, tenantPolicy] = await Promise.all([loadTeamMap().then((map) => teamMapForTenant(map, session.tenant)), getTenantPolicy(session.tenant)]);
  const [jobs, queueControl] = await Promise.all([(await getJobQueue()).list(), getQueueControl(session.tenant)]);
  const queueCounts = jobs.filter((job) => job.tenant === session.tenant).reduce<Record<string, number>>((counts, job) => { counts[job.status] = (counts[job.status] ?? 0) + 1; return counts; }, {});
  const huseActivity: HuseActivityItem[] = jobs
    .filter((job) => job.tenant === session.tenant)
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
    .slice(0, 20)
    .map((job) => {
      const payload = job.payload && typeof job.payload === "object" ? job.payload as { stage?: string } : {};
      return { id: job.id, stage: payload.stage ?? job.type, status: job.status, attempts: job.attempts, updatedAt: job.updatedAt, lastError: job.lastError, payload: job.payload, result: job.result, availableAt: job.availableAt, leaseUntil: job.leaseUntil, lockedBy: job.lockedBy, priority: job.priority };
    });
  const approvals: HuseApproval[] = jobs.flatMap((job) => {
    const payload = job.payload && typeof job.payload === "object" ? job.payload as { stage?: string; incidentId?: string; tenant?: string } : {};
    return payload.stage === "awaiting-approval" && payload.incidentId && payload.tenant === session.tenant && job.status !== "dead"
      ? [{ incidentId: payload.incidentId, tenant: payload.tenant, jobId: job.id, updatedAt: job.updatedAt }]
      : [];
  });
  const ledger = await new EvidenceLedger().verify().catch((error) => ({ valid: false, entries: 0, errors: [error instanceof Error ? error.message : "Ledger unavailable"] }));
  const postgres = Boolean(process.env.REPOCAUSAL_POSTGRES_URL);
  const cmk = Boolean(DataCipher.fromEnvironment());
  const oidc = Boolean(oidcConfigFromEnv());
  const saml = samlConfigFromEnv();
  const webhook = Boolean(process.env.REPOCAUSAL_WEBHOOK_SECRET || process.env.REPOCAUSAL_TENANT_WEBHOOK_SECRETS || process.env.REPOCAUSAL_GITHUB_WEBHOOK_SECRET);
  const retention = Number(process.env.REPOCAUSAL_INBOX_RETENTION_DAYS ?? 0);
  const readyProviders = providers.filter((provider) => provider.available).length;
  const setupChecks: SetupCheck[] = [
    { label: "Access control", detail: "An admin session, role check and signed session secret are active.", status: "ready" },
    { label: "Intake credentials", detail: webhook ? "Webhook credentials are configured." : "Configure a tenant-bound or deployment webhook credential before sending incidents.", status: webhook ? "ready" : "recommended" },
    { label: "Durable metadata", detail: postgres ? "PostgreSQL backs incidents and shared coordination." : "Filesystem mode is suitable for one replica only.", status: postgres ? "ready" : "recommended" },
    { label: "Customer encryption", detail: cmk ? "A customer-managed key is loaded." : "Add a customer-managed key if incident content must be encrypted at rest.", status: cmk ? "ready" : "recommended" },
    { label: "Single sign-on", detail: oidc || Boolean(saml) ? "OIDC or SAML configuration is present." : "Token login works. Configure SSO for managed identities.", status: oidc || Boolean(saml) ? "ready" : "recommended" },
    { label: "Retention", detail: retention >= 1 ? `${retention}-day inbox retention is configured.` : "Set tenant or environment retention before collecting production incidents.", status: retention >= 1 ? "ready" : "recommended" },
    { label: "Metrics", detail: process.env.REPOCAUSAL_METRICS_TOKEN ? "The Prometheus bearer token is configured." : "Add a metrics token to scrape queue, incident and provider gauges.", status: process.env.REPOCAUSAL_METRICS_TOKEN ? "ready" : "recommended" },
    { label: "Execution provider", detail: readyProviders > 0 ? `${readyProviders} provider(s) report available.` : "No execution provider is available in this environment.", status: readyProviders > 0 ? "ready" : "recommended" },
    { label: "Replica posture", detail: postgres ? "Keep one replica until the remaining file-backed stores are shared or excluded." : "Use one replica. File-backed replay, session and inbox state cannot coordinate across pods.", status: "recommended" }
  ];

  return (
    <div className="min-h-screen bg-canvas">
      <header className="flex h-12 items-center justify-between border-b border-line px-4">
        <div className="flex items-center gap-4">
          <Link href="/" className="flex items-center gap-1.5 text-[11px] text-faint hover:text-muted"><ArrowLeft className="size-3" /> Investigation</Link>
          <span className="flex items-center gap-1.5 text-[12px] font-medium text-ink"><ServerCog className="size-3.5" /> Administration</span>
        </div>
        <Badge variant="outline">{session.sub} · {session.role}</Badge>
      </header>

      <main className="mx-auto max-w-6xl space-y-5 p-5">
        <section>
          <div className="text-[10px] uppercase tracking-[0.12em] text-amber">Tenant administration</div>
          <h1 className="mt-1 text-2xl font-semibold tracking-[-0.03em] text-ink">{session.tenant}</h1>
          <p className="mt-1 max-w-3xl text-[12px] leading-5 text-muted">Deployment posture, identity, storage, execution and audit controls. Only configuration state is shown; secret values never leave the server.</p>
        </section>

        <div className="grid gap-3 md:grid-cols-4">
          <Card icon={<ShieldCheck />} label="Session" value={`${session.role}`} detail={`tenant ${session.tenant}`} good />
          <Card icon={<Database />} label="Metadata store" value={postgres ? "PostgreSQL" : "Filesystem"} detail={postgres ? "REPOCAUSAL_POSTGRES_URL configured" : "local durable JSON files"} good={postgres} />
          <Card icon={<LockKeyhole />} label="Customer key" value={cmk ? "Configured" : "Not configured"} detail="AES-256-GCM inbox encryption" good={cmk} />
          <Card icon={<KeyRound />} label="SSO" value={oidc ? "OIDC configured" : "Token login"} detail={oidc ? "group mapping enabled" : "REPOCAUSAL_INBOX_TOKEN"} good={oidc} />
          <Card icon={<Inbox />} label="Incidents" value={`${incidents.length}`} detail="visible to this tenant" good />
          <Card icon={<Workflow />} label="Providers" value={`${readyProviders}/${providers.length}`} detail="available in this environment" good={readyProviders > 0} />
          <Card icon={<LockKeyhole />} label="Air-gapped" value={isAirGapped() ? "Enforced" : "Off"} detail={isAirGapped() ? "external providers blocked" : "external providers require consent"} good={isAirGapped()} />
          <Card icon={<ShieldCheck />} label="Audit" value={`${auditEntries.length}`} detail={retention >= 1 ? `${retention}-day inbox retention` : "retention not configured"} good={auditEntries.length > 0} />
        </div>

        <SetupChecklist checks={setupChecks} />

        <section className="panel rounded-lg p-4">
          <div className="flex items-center justify-between"><h2 className="text-[12px] font-medium text-ink">Execution providers</h2><Link href="/connect" className="text-[10px] text-cyan hover:underline">Repository connection</Link></div>
          <div className="mt-3 grid gap-2 md:grid-cols-2">
            {providers.map((provider) => (
              <div key={provider.id} className="flex items-start gap-2 rounded border border-line bg-[#0a0d12] p-2.5">
                <span className={provider.available ? "mt-1 size-1.5 rounded-full bg-green" : "mt-1 size-1.5 rounded-full bg-faint"} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2"><span className="text-[10px] font-medium text-ink">{provider.label}</span><Badge variant="outline">{provider.isolation}</Badge></div>
                  <div className="mono mt-1 truncate text-[8px] text-faint">{provider.capabilities.join(", ")}</div>
                  {provider.unavailableReason && <div className="mt-1 text-[8px] text-amber">{provider.unavailableReason}</div>}
                </div>
              </div>
            ))}
          </div>
        </section>

        <div className="grid gap-4 md:grid-cols-3">
          <QuickLink href="/inbox" icon={<Inbox />} title="Incident inbox" detail="Triage, split, merge, notify and export." />
          <QuickLink href="/benchmarks" icon={<BarChart3 />} title="Benchmark arena" detail="Inspect measured context comparisons." />
          <QuickLink href="/connect" icon={<Workflow />} title="Code host" detail="GitHub App installations and repositories." />
        </div>

        <TenantDataControls tenant={session.tenant} archives={archives} keyCount={DataCipher.fromEnvironment()?.keyCount ?? 0} ledger={ledger} canAttest={Boolean(process.env.REPOCAUSAL_LEDGER_SIGNING_KEY)} />

        <TenantPolicyEditor tenant={session.tenant} initial={tenantPolicy} />

        <HuseControl initial={queueControl} />

        <HuseApprovals initial={approvals} />

        <HuseActivity items={huseActivity} counts={queueCounts} />

        <TeamMapEditor initial={teamMap} />

        <section className="panel rounded-lg p-4">
          <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-[12px] font-medium text-ink">SSO posture</h2><div className="flex gap-1"><Badge variant={oidc ? "green" : "outline"}>OIDC {oidc ? "configured" : "off"}</Badge><Badge variant={saml ? "cyan" : "outline"}>SAML metadata {saml ? "configured" : "off"}</Badge></div></div>
          <p className="mt-2 text-[10px] leading-4 text-faint">OIDC supports PKCE login, group mapping and federated logout. SAML assertion login requires the IdP SSO URL, signing certificate and issuer identity. A live identity-provider exchange is still an external verification gap.</p>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            {saml && <a href="/api/auth/saml/metadata" className="text-[9px] text-cyan hover:underline">Download SP metadata</a>}
            <span className="text-[9px] text-amber">SAML signature, audience, issuer, replay and time-window checks are delegated to the installed node-saml validation path and covered by unit tests, but have not completed a live IdP login.</span>
          </div>
        </section>

        <section className="rounded border border-amber/20 bg-amber/[0.04] p-3 text-[10px] leading-4 text-amber">
          Webhook authentication is {webhook ? "configured" : "not configured"}. Configure a shared or vendor-specific secret before exposing the intake endpoint publicly.
        </section>
      </main>
    </div>
  );
}

function Card({ icon, label, value, detail, good }: { icon: React.ReactNode; label: string; value: string; detail: string; good?: boolean }) {
  return (
    <div className="panel rounded-lg p-3">
      <div className="flex items-center justify-between text-faint"><span className="text-[9px] uppercase tracking-[0.08em]">{label}</span><span className={good ? "text-green" : "text-faint"}>{icon}</span></div>
      <div className="mono mt-2 text-[14px] text-ink">{value}</div>
      <div className="mt-0.5 text-[9px] text-faint">{detail}</div>
    </div>
  );
}

function QuickLink({ href, icon, title, detail }: { href: string; icon: React.ReactNode; title: string; detail: string }) {
  return <Link href={href} className="panel rounded-lg p-3 transition-colors hover:border-line-strong hover:bg-white/[0.02]"><div className="flex items-center gap-2 text-[11px] font-medium text-ink">{icon}{title}</div><p className="mt-1 text-[9px] leading-4 text-faint">{detail}</p></Link>;
}
