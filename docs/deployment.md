# Deployment

## Supported launch profile

The first supported launch profile is **single replica, self-hosted, token authentication, with filesystem storage by default and optional PostgreSQL**.

- Configure `REPOCAUSAL_INBOX_TOKEN` for admin access and optionally `REPOCAUSAL_VIEWER_TOKEN` for read-only access.
- Keep `REPOCAUSAL_SESSION_SECRET` at least 24 characters and inject it from a secret manager.
- Filesystem mode stores state under `/app/.repocausal`. Optional PostgreSQL is enabled with `REPOCAUSAL_POSTGRES_URL`.
- OIDC/SAML, multiple replicas, autoscaling and shared CLI test-environment state are post-launch capabilities and are not first-launch claims.
- Keep the Helm replica guard enabled. Do not set `replicaSafety.allowUnsafeMultiReplica=true` for the supported first-launch profile.

## Docker

Build the application image from the repository root.

```bash
docker build -t repocausal:local .
docker run --rm -p 3000:3000 \
  -e REPOCAUSAL_INBOX_TOKEN \
  -e REPOCAUSAL_SESSION_SECRET \
  -e REPOCAUSAL_WEBHOOK_SECRET \
  -v repocausal-state:/app/.repocausal \
  repocausal:local
```

The container runs as non-root UID/GID `1000:1000` (`node`). Mount persistent storage at `/app/.repocausal` for inbox records, evidence and quarantine.

## Helm

The chart lives at `deploy/helm/repocausal`.

Create the runtime Secret outside the chart so credentials never enter values or Git.

```bash
kubectl create secret generic repocausal-secrets \
  --from-literal=REPOCAUSAL_INBOX_TOKEN='replace-me' \
  --from-literal=REPOCAUSAL_SESSION_SECRET='replace-with-at-least-24-random-characters' \
  --from-literal=REPOCAUSAL_WEBHOOK_SECRET='replace-me'
```

Install with the default hardened security context and persistent state.

```bash
helm upgrade --install repocausal deploy/helm/repocausal \
  --namespace repocausal --create-namespace \
  --set image.repository=repocausal \
  --set image.tag=local
```

Expose it locally.

```bash
kubectl -n repocausal port-forward svc/repocausal-repocausal 3000:3000
```

Then open `http://localhost:3000` and sign in through `/login`.

### Air-gapped mode

Set `REPOCAUSAL_AIR_GAPPED=1` to disable external execution providers and notification sinks.

```bash
helm upgrade --install repocausal deploy/helm/repocausal \
  --namespace repocausal --create-namespace \
  --set env.REPOCAUSAL_AIR_GAPPED=1
```

Local checkout and local container providers remain available. A container image must already exist on the machine. No Slack, Teams, PagerDuty, device-cloud or CI provider should be selected.

### High availability

The chart defaults to one replica, which is the supported first-launch topology. When `REPOCAUSAL_POSTGRES_URL` is configured, incidents, Huse jobs, revoked sessions, rate-limit windows, webhook replay keys, queue control, the evidence ledger, causal memory, SAML request state, team mapping, tenant policy, the analysis cache, quarantined artifacts and the Savant request budget use PostgreSQL. CLI-only test environments still use the mounted filesystem.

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

The chart creates a ReadWriteOnce PVC by default at `/app/.repocausal`. To use an existing claim:

```yaml
persistence:
  enabled: true
  existingClaim: repocausal-state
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

PostgreSQL connection and query waits are bounded by `REPOCAUSAL_POSTGRES_CONNECT_TIMEOUT_MS` and `REPOCAUSAL_POSTGRES_QUERY_TIMEOUT_MS`.

## Audit export

The CLI exports status history and retention deletions.

```bash
pnpm cli audit export --out audit.md
pnpm cli audit export --json --out audit.json
```

The inbox is stored under `REPOCAUSAL_INBOX_DIR`. The audit file is `audit/deletions.jsonl` under the same root.

## Remaining enterprise work

The Helm chart, air-gapped policy, audit export, OIDC SSO with group-to-role mapping, tenant-claim scoping, AES-256-GCM inbox encryption with an operator-supplied customer key, and a PostgreSQL control plane are implemented. A local PostgreSQL 13 server has exercised the live adapters and backup/restore path. An IdP client registration is still required to exercise SSO end to end.

## Customer-managed key

Set `REPOCAUSAL_CMK` to a 32-byte key encoded as base64 or 64 hexadecimal characters, or mount the key and set `REPOCAUSAL_CMK_FILE`. Inbox incident documents are encrypted with AES-256-GCM and authenticated against their filename. PostgreSQL stores queryable tenant/status columns in plaintext while encrypting sensitive incident content inside the JSONB document with the same customer key. Keep the key outside the repository and back it up separately from the inbox volume. Losing it makes encrypted incidents unrecoverable. During rotation, provide the new primary key first and the previous key second in a comma-separated `REPOCAUSAL_CMK`. The admin console can then re-encrypt inbox records under the primary key.

## PostgreSQL metadata store

Set `REPOCAUSAL_POSTGRES_URL` to activate the PostgreSQL-backed control plane. The application applies versioned migrations under an advisory lock on first use. Without that variable these components use their local implementations. The incident adapter accepts a `pg.Pool`-compatible client and includes tenant-scoped reads, atomic upsert, status history, merge, and audited retention deletion.

## PostgreSQL backup and restore

The CLI wraps `pg_dump` and `pg_restore` without placing the connection URL or password in command arguments.

```bash
REPOCAUSAL_POSTGRES_URL='postgres://…' \
  pnpm cli postgres backup --out backups/repocausal-2026-12-20.dump

REPOCAUSAL_POSTGRES_URL='postgres://…' \
  pnpm cli postgres restore backups/repocausal-2026-12-20.dump \
  --confirm-database repocausal
```

Backup writes a custom-format archive, a `.sha256` checksum and non-secret JSON metadata with mode `0600`. Restore verifies the checksum and requires `--confirm-database` to match the target database exactly. `pg_restore` runs with `--clean --if-exists --exit-on-error`, so restore is destructive and should first be exercised against a disposable database. The PostgreSQL client tools should match or be newer than the server version.

Fake-runner tests cover command construction, target confirmation and tamper detection. A disposable local PostgreSQL 13 drill also verified the live adapter, a custom-format backup and a checksummed restore. Managed-service recovery remains a separate check.

### Managed point-in-time recovery

The local drill verifies logical backup and restore with `pg_dump`/`pg_restore`. Managed PostgreSQL point-in-time recovery is a separate operational capability. It requires continuous WAL archiving, a base backup, a retention window, encryption-key availability and a restore target large enough for the recovered database. Configure it in the database service and test it against a disposable instance.

A practical restore drill is:

1. Record the target timestamp and write a sentinel row through RepoCausal.
2. Let the test change or delete that row.
3. Restore the managed cluster to a new instance at the recorded timestamp.
4. Verify the sentinel, `repocausal_schema_migrations`, incidents, jobs and coordination records.
5. Point a staging RepoCausal process at the restored instance and check `/api/health/ready`.
6. Run the tenant export and evidence-ledger verification before promoting the restore.

Define RPO and RTO before choosing a retention window. The customer-managed key must be backed up separately because PostgreSQL recovery cannot decrypt inbox content without it. Do not restore over the primary database until the restored copy has passed these checks.

Expired revocations, rate windows, webhook replay keys and SAML state can be removed from the shared coordination tables with `pnpm cli postgres prune`. Schedule it at an interval shorter than the audit-retention requirement for the deployment.

The live PostgreSQL tests are opt-in through `REPOCAUSAL_TEST_POSTGRES_URL`. Fake SQL clients and PGlite still cover query construction and rapid SQL iteration without a server.

## Tenant data controls

Administrators can export a per-store tenant bundle from `/admin`. Deletion requires typing the exact tenant name. The bundle covers incidents, quarantined artifacts, causal memory, attributable ledger entries, team mapping, tenant policy, Huse jobs and queue control. Deletion archives incidents first, removes attributable stores, and reports retained security or audit records with a reason. Session revocations expire with the signed session, rate and replay records expire with their short windows, SAML state expires after validation, and the hash-chained evidence ledger remains until the operator's audit-retention policy removes it. The local analysis cache has no tenant attribution and is reported as unsupported rather than guessed.

## Regional tenant routing

Set `REPOCAUSAL_REGIONS` to a JSON object describing regions and `REPOCAUSAL_TENANT_REGIONS` to map tenants into them.

```json
{
  "defaultRegion": "us",
  "regions": {
    "us": { "inboxDir": "/app/.repocausal/us", "postgresUrlEnv": "REPOCAUSAL_POSTGRES_URL_US" },
    "eu": { "label": "EU", "inboxDir": "/app/.repocausal/eu", "postgresUrlEnv": "REPOCAUSAL_POSTGRES_URL_EU" }
  }
}
```

`REPOCAUSAL_TENANT_REGIONS` accepts `{"acme":"eu"}`. Each regional PostgreSQL URL gets its own pool, and filesystem fallback uses the region's inbox directory. Unknown tenants use `defaultRegion`.

## Edge host routing

`src/proxy.ts` can redirect aliased hostnames to canonical regional hosts. It is disabled unless `REPOCAUSAL_REGION_ROUTING=redirect`.

```bash
REPOCAUSAL_REGION_ROUTING=redirect
REPOCAUSAL_REGION_HOSTS='{"us":"us.example.com","eu":"eu.example.com"}'
REPOCAUSAL_HOST_REGION_ALIASES='{"app.example.com":"eu"}'
```

Only `GET` and `HEAD` are redirected. Health checks and Next.js assets are excluded, and a canonical host is never redirected again. Tenant data routing remains separate.

## Live PostgreSQL contract test

Start the pinned local service:

```bash
docker compose -f deploy/docker-compose.postgres.yml up -d
```

Run the opt-in test:

```bash
REPOCAUSAL_TEST_POSTGRES_URL='postgres://repocausal:repocausal-local@localhost:5432/repocausal' pnpm test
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
      name: repocausal-secrets
      key: REPOCAUSAL_METRICS_TOKEN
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
