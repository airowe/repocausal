import { getIncidentStore } from "@/lib/intake/store-factory";
import type { IncidentCount } from "@/lib/intake/store";
import { getJobQueue } from "@/lib/jobs/queue-factory";
import { getQueueControl } from "@/lib/jobs/control";
import { isAirGapped } from "@/lib/runtime/policy";
import { formatPrometheus, type MetricSample } from "@/lib/metrics/prometheus";
import { jobMetricsFromSummary } from "@/lib/metrics/job-metrics";
import { providerAvailability, providerAvailabilitySamples } from "@/lib/metrics/provider-metrics";
import { tenantPauseSamples } from "@/lib/metrics/control-metrics";
import { loadTenantPolicies } from "@/lib/tenants/policy";
import { metricsSettings } from "@/lib/runtime/settings";
import { createHash, timingSafeEqual } from "node:crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const token = metricsSettings().metricsToken;
  if (!token) return new Response("Metrics are not configured.\n", { status: 503 });
  if (!bearerMatches(request.headers.get("authorization"), token)) return new Response("Unauthorized.\n", { status: 401 });
  const [store, queue, control, providers, policies] = await Promise.all([getIncidentStore(), getJobQueue(), getQueueControl(), providerAvailability.load(), loadTenantPolicies()]);
  const tenantControls = Object.fromEntries(await Promise.all(Object.keys(policies).map(async (tenant) => [tenant, await getQueueControl(tenant)] as const)));
  const [incidentCounts, jobSummary] = await Promise.all([store.counts(), queue.summary()]);
  const jobMetrics = jobMetricsFromSummary(jobSummary);
  const samples: MetricSample[] = [
    { name: "causehound_build_info", help: "Build information.", type: "gauge", labels: { version: "0.1.0" }, value: 1 },
    { name: "causehound_air_gapped", help: "Whether air-gapped mode is enabled.", type: "gauge", value: isAirGapped() ? 1 : 0 },
    { name: "causehound_huse_queue_paused", help: "Whether the Huse queue is paused globally.", type: "gauge", value: control.paused ? 1 : 0 },
    ...Object.entries(countIncidents(incidentCounts, (incident) => [incident.tenant, incident.status])).map(([key, value]) => {
      const [tenant, status] = key.split("\0");
      return { name: "causehound_incidents", help: "Stored incidents.", type: "gauge" as const, labels: { tenant, status }, value };
    }),
    ...Object.entries(jobSummary.countsByTenant).flatMap(([tenant, statuses]) => Object.entries(statuses).map(([status, value]) => ({
      name: "causehound_huse_jobs", help: "Durable Huse jobs.", type: "gauge" as const, labels: { tenant, status }, value
    }))),
    ...Object.entries(countIncidents(incidentCounts, (incident) => [incident.tenant, incident.source])).map(([key, value]) => {
      const [tenant, source] = key.split("\0");
      return { name: "causehound_incidents_by_source", help: "Stored incidents by intake source.", type: "gauge" as const, labels: { tenant, source }, value };
    }),
    ...Object.entries(jobMetrics.oldestJobAge).map(([tenant, value]) => ({
      name: "causehound_huse_oldest_job_age_seconds", help: "Age of the oldest queued or running job.", type: "gauge" as const, labels: { tenant }, value
    })),
    ...Object.entries(jobMetrics.approvalCounts).map(([tenant, value]) => ({
      name: "causehound_huse_approval_waiting", help: "Jobs waiting for human approval.", type: "gauge" as const, labels: { tenant }, value
    })),
    ...Object.entries(jobMetrics.approvalOldestSeconds).map(([tenant, value]) => ({
      name: "causehound_huse_oldest_approval_age_seconds", help: "Age of the oldest job waiting for approval.", type: "gauge" as const, labels: { tenant }, value
    })),
    ...providerAvailabilitySamples(providers).map((sample) => ({
      name: "causehound_provider_available", help: "Whether an execution provider is available.", type: "gauge" as const, labels: { provider: sample.provider, isolation: sample.isolation }, value: sample.available
    })),
    ...tenantPauseSamples(tenantControls).map((sample) => ({
      name: "causehound_huse_tenant_queue_paused", help: "Whether a tenant Huse queue is paused.", type: "gauge" as const, labels: { tenant: sample.tenant }, value: sample.paused
    }))
  ];
  return new Response(formatPrometheus(samples), {
    headers: { "Content-Type": "text/plain; version=0.0.4; charset=utf-8", "Cache-Control": "no-store" }
  });
}

function bearerMatches(header: string | null, token: string): boolean {
  const provided = header?.startsWith("Bearer ") ? header.slice("Bearer ".length) : "";
  const left = createHash("sha256").update(provided).digest();
  const right = createHash("sha256").update(token).digest();
  return timingSafeEqual(left, right);
}

function countIncidents(items: IncidentCount[], key: (item: IncidentCount) => [string, string]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const item of items) {
    const [first, second] = key(item);
    const composite = `${first}\0${second}`;
    counts[composite] = (counts[composite] ?? 0) + item.count;
  }
  return counts;
}
