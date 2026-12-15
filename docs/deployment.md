# Deployment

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

The container runs as the non-root `node` user. Mount persistent storage at `/app/.repocausal` for inbox records, evidence and quarantine.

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

Both probes use `GET /api/health`. A successful response returns `{"status":"ok",...}` without exposing credentials.

## Audit export

The CLI exports status history and retention deletions.

```bash
pnpm cli audit export --out audit.md
pnpm cli audit export --json --out audit.json
```

The inbox is stored under `REPOCAUSAL_INBOX_DIR`. The audit file is `audit/deletions.jsonl` under the same root.

## Remaining enterprise work

The Helm chart, air-gapped policy, audit export, OIDC SSO with group-to-role mapping, and tenant-claim scoping are implemented. Customer-managed keys and a PostgreSQL metadata store remain future work. An IdP client registration is required to exercise OIDC.
