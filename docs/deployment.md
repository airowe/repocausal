# Deployment

## Supported launch profile

The first supported launch profile is **single replica, self-hosted, token authentication, with filesystem storage by default and optional PostgreSQL**.

- Configure `CAUSEHOUND_INBOX_TOKEN` for admin access and optionally `CAUSEHOUND_VIEWER_TOKEN` for read-only access.
- Keep `CAUSEHOUND_SESSION_SECRET` at least 24 characters and inject it from a secret manager.
- Filesystem mode stores state under `/app/.causehound`, including tenant policies and the team map. Optional PostgreSQL is enabled with `CAUSEHOUND_POSTGRES_URL`.
- Local `/api/analyze` and `/api/analyze/stream` require loopback, `CAUSEHOUND_ROOT`, and a responder or admin session.
- OIDC/SAML, multiple replicas, autoscaling and shared CLI test-environment state are post-launch capabilities and are not first-launch claims.
- Keep the Helm replica guard enabled. Do not set `replicaSafety.allowUnsafeMultiReplica=true` for the supported first-launch profile.

## Docker

Build the application image from the repository root.

```bash
docker build -t causehound:local .
docker run --rm -p 3000:3000 \
  -e CAUSEHOUND_INBOX_TOKEN \
  -e CAUSEHOUND_SESSION_SECRET \
  -e CAUSEHOUND_WEBHOOK_SECRET \
  -v causehound-state:/app/.causehound \
  causehound:local
```

The container runs as non-root UID/GID `1000:1000` (`node`). The runtime image includes `git` for ownership, patch apply and local checkouts. Mount persistent storage at `/app/.causehound` for inbox records, evidence and quarantine.

For a read-only root filesystem, writable tmpfs mounts must be owned by UID/GID 1000 or readiness fails:

```bash
docker run --rm --read-only \
  --tmpfs /tmp \
  --tmpfs /app/.next/cache:uid=1000,gid=1000 \
  --tmpfs /app/.causehound:uid=1000,gid=1000 \
  -e CAUSEHOUND_INBOX_TOKEN \
  -e CAUSEHOUND_SESSION_SECRET \
  -e CAUSEHOUND_WEBHOOK_SECRET \
  -p 3000:3000 causehound:local
```

## Helm

The chart lives at `deploy/helm/causehound`.

Create the runtime Secret outside the chart so credentials never enter values or Git.

```bash
kubectl create secret generic causehound-secrets \
  --from-literal=CAUSEHOUND_INBOX_TOKEN="$(openssl rand -hex 24)" \
  --from-literal=CAUSEHOUND_SESSION_SECRET="$(openssl rand -hex 32)" \
  --from-literal=CAUSEHOUND_WEBHOOK_SECRET="$(openssl rand -hex 24)"
```

Install with the default hardened security context and persistent state.

```bash
helm upgrade --install causehound deploy/helm/causehound \
  --namespace causehound --create-namespace \
  --set image.repository=causehound \
  --set image.tag=local
```

Expose it locally.

```bash
kubectl -n causehound port-forward svc/causehound 3000:3000
```

Then open `http://localhost:3000` and sign in through `/login`.

### Air-gapped mode

Set `CAUSEHOUND_AIR_GAPPED=1` to disable external execution providers, notification sinks, live model analysis, and GitHub App repository listing. Cached and offline replay remain available.

```bash
helm upgrade --install causehound deploy/helm/causehound \
  --namespace causehound --create-namespace \
  --set env.CAUSEHOUND_AIR_GAPPED=1
```

Local checkout and local container providers remain available. A container image must already exist on the machine. No Slack, Teams, PagerDuty, device-cloud or CI provider should be selected.

### High availability

The chart defaults to one replica, which is the supported first-launch topology. When `CAUSEHOUND_POSTGRES_URL` is configured, incidents, Huse jobs, revoked sessions, rate-limit windows, webhook replay keys, queue control, the evidence ledger, causal memory, SAML request state, team mapping, tenant policy, the analysis cache, quarantined artifacts and the model request budget use PostgreSQL. Operator memory stays on the filesystem at `.causehound/memory/operator-memory.json` unless `CAUSEHOUND_OPERATOR_MEMORY_FILE` overrides it, so multi-replica deployments need a shared volume for that file. CLI-only test environments still use the mounted filesystem.

Do not raise `replicaCount` or enable autoscaling until every shared-state component is backed by a multi-instance-safe service, or the volume is a real shared POSIX filesystem and that deployment has been tested. The default ReadWriteOnce volume cannot support zone-spread replicas safely, and independent `emptyDir` volumes would split session revocation, replay protection and rate limits per pod.

After those dependencies are addressed, enable the PDB and topology spreading explicitly.

```yaml
autoscaling:
  enabled: true
  minReplicas: 2
  maxReplicas: 8
topologySpread:
  enabled: true
  topologyKey: topology.kubernetes.io/zone
podDisruptionBudget:
  enabled: true
  minAvailable: 1
```

For multi-region operation, run independent clusters with a shared PostgreSQL service or region-specific databases and route tenants according to data-residency policy. The chart does not create a global traffic manager, and regional data routing does not make the file-backed coordination stores multi-replica-safe.

### Persistence

The chart creates a ReadWriteOnce PVC by default at `/app/.causehound`. To use an existing claim:

```yaml
persistence:
  enabled: true
  existingClaim: causehound-state
```

### Security defaults

- Non-root UID/GID 1000 with `fsGroup` 1000.
- Runtime-default seccomp profile.
- No privilege escalation.
- Read-only root filesystem.
- All Linux capabilities dropped.
- Service-account token not mounted.
- Writable mounts limited to state, `/tmp` and the Next cache.

### Health

Liveness uses `GET /api/health` and reports process posture without touching data stores. Readiness uses `GET /api/health/ready` and returns `503` unless configuration, the incident store, the Huse queue and artifact quarantine are available. In PostgreSQL mode one bounded `SELECT 1` validates the shared database for the store, queue and coordination records. In filesystem mode each configured state directory must be readable and writable. Readiness responses contain check names, status and duration, never connection strings or credentials.

PostgreSQL connection and query waits are bounded by `CAUSEHOUND_POSTGRES_CONNECT_TIMEOUT_MS` and `CAUSEHOUND_POSTGRES_QUERY_TIMEOUT_MS`.

Provider availability probes run local CLI checks and are shared by `/api/metrics` and `/admin` for `CAUSEHOUND_PROVIDER_AVAILABILITY_TTL_MS` (default `30000`, `0` disables caching).

## Audit export

The CLI exports status history, retention deletions and evidence-ledger entries from the active store. Use `--tenant <tenant>` to scope an operator export.

```bash
pnpm cli audit export --out audit.md
pnpm cli audit export --json --out audit.json
pnpm cli audit export --tenant acme --out acme-audit.md
```

In filesystem mode the inbox is stored under `CAUSEHOUND_INBOX_DIR` and retention deletions are written to `audit/deletions.jsonl` under the same root. With PostgreSQL, incident history and `causehound_audit_deletions` are read from the database.

## Security record retention

Expired session revocations, rate-limit windows, webhook replay keys and SAML request state can be pruned on demand from the CLI. Run it from cron or a Kubernetes CronJob:

```bash
pnpm cli security prune
pnpm cli security prune --json
```

It uses PostgreSQL when `CAUSEHOUND_POSTGRES_URL` is set (and also sweeps `CAUSEHOUND_SESSION_REVOCATION_FILE` when that override is configured), and otherwise sweeps the local filesystem stores.

### Evidence-ledger retention

The hash-chained evidence ledger can retain only a recent window without invalidating the remaining chain:

```bash
huse audit prune --days 90
```

The command removes the oldest contiguous prefix of entries and writes a checkpoint with the last pruned sequence and hash. Verification starts from that checkpoint, and new entries continue from it. The command refuses to prune a ledger whose chain does not verify.

## Remaining enterprise work

The Helm chart, air-gapped policy, audit export, OIDC SSO with group-to-role mapping, tenant-claim scoping, AES-256-GCM inbox encryption with an operator-supplied customer key, and a PostgreSQL control plane are implemented. A local PostgreSQL 13 server has exercised the live adapters and backup/restore path. An IdP client registration is still required to exercise SSO end to end.

## Customer-managed key

Set `CAUSEHOUND_CMK` to a 32-byte key encoded as base64 or 64 hexadecimal characters, or mount the key and set `CAUSEHOUND_CMK_FILE`. Inbox incident documents are encrypted with AES-256-GCM and authenticated against their filename. PostgreSQL stores queryable tenant/status columns in plaintext while encrypting sensitive incident content inside the JSONB document with the same customer key. Keep the key outside the repository and back it up separately from the inbox volume. Losing it makes encrypted incidents unrecoverable. During rotation, provide the new primary key first and the previous key second in a comma-separated `CAUSEHOUND_CMK`. The admin console can then re-encrypt inbox records under the primary key.

## PostgreSQL metadata store

Set `CAUSEHOUND_POSTGRES_URL` to activate the PostgreSQL-backed control plane. The application applies versioned migrations under an advisory lock on first use. Without that variable these components use their local implementations. The incident adapter accepts a `pg.Pool`-compatible client and includes tenant-scoped reads, atomic upsert, status history, merge, and audited retention deletion.

## PostgreSQL backup and restore

The CLI wraps `pg_dump` and `pg_restore` without placing the connection URL or password in command arguments.

```bash
CAUSEHOUND_POSTGRES_URL='postgres://…' \
  pnpm cli postgres backup --out backups/causehound-2026-12-20.dump

CAUSEHOUND_POSTGRES_URL='postgres://…' \
  pnpm cli postgres restore backups/causehound-2026-12-20.dump \
  --confirm-database causehound
```

Backup writes a custom-format archive, a `.sha256` checksum and non-secret JSON metadata with mode `0600`. Restore verifies the checksum and requires `--confirm-database` to match the target database exactly. `pg_restore` runs with `--clean --if-exists --exit-on-error`, so restore is destructive and should first be exercised against a disposable database. The PostgreSQL client tools should match or be newer than the server version.

Fake-runner tests cover command construction, target confirmation and tamper detection. A disposable local PostgreSQL 13 drill also verified the live adapter, a custom-format backup and a checksummed restore. Managed-service recovery remains a separate check.

### Managed point-in-time recovery

The local drill verifies logical backup and restore with `pg_dump`/`pg_restore`. Managed PostgreSQL point-in-time recovery is a separate operational capability. It requires continuous WAL archiving, a base backup, a retention window, encryption-key availability and a restore target large enough for the recovered database. Configure it in the database service and test it against a disposable instance.

A practical restore drill is:

1. Record the target timestamp and write a sentinel row through Causehound.
2. Let the test change or delete that row.
3. Restore the managed cluster to a new instance at the recorded timestamp.
4. Verify the sentinel, `causehound_schema_migrations`, incidents, jobs and coordination records.
5. Point a staging Causehound process at the restored instance and check `/api/health/ready`.
6. Run the tenant export and evidence-ledger verification before promoting the restore.

Define RPO and RTO before choosing a retention window. The customer-managed key must be backed up separately because PostgreSQL recovery cannot decrypt inbox content without it. Do not restore over the primary database until the restored copy has passed these checks.

Expired revocations, rate windows, webhook replay keys and SAML state can be removed from the shared coordination tables with `pnpm cli postgres prune`. Schedule it at an interval shorter than the audit-retention requirement for the deployment.

The live PostgreSQL tests are opt-in through `CAUSEHOUND_TEST_POSTGRES_URL`. Fake SQL clients and PGlite still cover query construction and rapid SQL iteration without a server.

## Tenant data controls

Administrators can export a per-store tenant bundle from `/admin`. Deletion requires typing the exact tenant name. The bundle covers incidents, quarantined artifacts, causal memory, operator memory, attributable ledger entries, team mapping, tenant policy, Huse jobs, queue control and tenant-attributed analysis cache records. Deletion archives incidents first, removes attributable stores, and reports retained security or audit records with a reason. Session revocations expire with the signed session, rate and replay records expire with their short windows, SAML state expires after validation, and the hash-chained evidence ledger remains until the operator runs `huse audit prune --days <count>` under its audit-retention policy. Legacy analysis cache records without tenant attribution are left untouched rather than guessed.

## Regional tenant routing

Set `CAUSEHOUND_REGIONS` to a JSON object describing regions and `CAUSEHOUND_TENANT_REGIONS` to map tenants into them.

```json
{
  "defaultRegion": "us",
  "regions": {
    "us": { "inboxDir": "/app/.causehound/us", "postgresUrlEnv": "CAUSEHOUND_POSTGRES_URL_US" },
    "eu": { "label": "EU", "inboxDir": "/app/.causehound/eu", "postgresUrlEnv": "CAUSEHOUND_POSTGRES_URL_EU" }
  }
}
```

`CAUSEHOUND_TENANT_REGIONS` accepts `{"acme":"eu"}`. Each regional PostgreSQL URL gets its own pool, and filesystem fallback uses the region's inbox directory. Unknown tenants use `defaultRegion`.

## Edge host routing

`src/proxy.ts` can redirect aliased hostnames to canonical regional hosts. It is disabled unless `CAUSEHOUND_REGION_ROUTING=redirect`.

```bash
CAUSEHOUND_REGION_ROUTING=redirect
CAUSEHOUND_REGION_HOSTS='{"us":"us.example.com","eu":"eu.example.com"}'
CAUSEHOUND_HOST_REGION_ALIASES='{"app.example.com":"eu"}'
```

Only `GET` and `HEAD` are redirected. Health checks and Next.js assets are excluded, and a canonical host is never redirected again. Tenant data routing remains separate.

## Huse worker

The production server claims queued Huse jobs in-process. **Start Huse** on `/admin` and the inbox enqueues work, and the application worker advances it until human approval. Provide the analysis with the start form, `CAUSEHOUND_HUSE_ANALYSIS_DIR/<incidentId>.json`, or a cached analysis whose id matches the incident.

Set `CAUSEHOUND_HUSE_WORKER=0` to disable the application worker. Then claim jobs with a separate process:

```bash
huse worker --analysis /path/to/incident.json
```

Queue control reports `accepting` or `paused`. Pause stops new claims.

## Live PostgreSQL contract test

Start the pinned local service:

```bash
docker compose -f deploy/docker-compose.postgres.yml up -d
```

Run the opt-in test:

```bash
CAUSEHOUND_TEST_POSTGRES_URL='postgres://causehound:causehound-local@localhost:5432/causehound' pnpm test
```

Without the environment variable the test is skipped. With it, the test runs migration, tenant isolation, status update, export and archive deletion against a real PostgreSQL server.

## Metrics scraping

The Helm chart adds Prometheus pod annotations when `metrics.enabled` is true. For Prometheus Operator installations, enable the ServiceMonitor:

```yaml
metrics:
  enabled: true
  serviceMonitor:
    enabled: true
    bearerTokenSecret:
      name: causehound-secrets
      key: CAUSEHOUND_METRICS_TOKEN
```

The ServiceMonitor is disabled by default because it requires the `monitoring.coreos.com` CRDs. The bearer token must exist in the referenced Secret.

## Network isolation

The chart can render a default-deny NetworkPolicy with same-namespace ingress to port 3000 and DNS egress. It is disabled by default.

```yaml
networkPolicy:
  enabled: true
```

Override `networkPolicy.ingress` and `networkPolicy.egress` for an ingress controller, PostgreSQL, external webhooks or device-cloud endpoints. Enabling the policy with restrictive egress can intentionally block those integrations.

## Namespace resource governance

The chart can render a ResourceQuota and LimitRange. Both are disabled by default.

```yaml
resourceQuota:
  enabled: true
  hard:
    requests.cpu: "4"
    requests.memory: 8Gi
    limits.cpu: "8"
    limits.memory: 16Gi
limitRange:
  enabled: true
  default:
    cpu: "1"
    memory: 1Gi
  defaultRequest:
    cpu: 250m
    memory: 256Mi
```

Quota values apply to the whole namespace, so adjust them when other workloads share it. LimitRange defaults affect new containers that omit resources.

## Embedded PostgreSQL verification

`@electric-sql/pglite` is a test-only embedded PostgreSQL engine. `tests/integration/postgres-pglite.test.ts` runs the real SQL schema and incident-store flow without Docker: migration, tenant isolation, status updates, tenant export and archive-first deletion.

This complements the Docker harness. PGlite verifies SQL semantics in-process; a real server test is still useful for connection pooling, extensions and production PostgreSQL configuration.
