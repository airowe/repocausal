# Incident intake

RepoCausal accepts webhook, telemetry, issue and mobile-crash signals at one authenticated endpoint.

```text
POST /api/webhooks/incidents
```

The endpoint normalizes the vendor payload, redacts likely secrets, deduplicates repeated signals, and stores a private local incident for review. It does **not** call Savant automatically.

## Authentication

Set a server-only shared secret.

```bash
export REPOCAUSAL_WEBHOOK_SECRET="$(openssl rand -hex 32)"
```

Send it as either header.

```http
Authorization: Bearer <secret>
```

```http
x-repocausal-secret: <secret>
```

The route returns `503` when no secret is configured, `401` for a missing or wrong credential, `415` for a non-JSON body, `413` above 1 MB, and `400` for malformed JSON.

For multi-tenant ingestion, bind each tenant to one or more secrets:

```bash
export REPOCAUSAL_TENANT_WEBHOOK_SECRETS='{"acme":"acme-current-secret","beta":["beta-current","beta-previous"]}'
```

For source-scoped rotation, map the source to its own secret or array:

```json
{
  "acme": {
    "generic": "acme-generic",
    "github": ["acme-github-current", "acme-github-previous"]
  }
}
```

The credential determines the tenant and must match the authenticated source. A tenant-wide string or array remains accepted for compatibility. If `x-repocausal-tenant` is present it must match that tenant or the route returns `403`. A deployment-wide `REPOCAUSAL_WEBHOOK_SECRET` resolves only to `REPOCAUSAL_TENANT_ID`, which defaults to `default`. It cannot select another tenant with a header. Comma-separated or array values support rotation. Duplicate secrets assigned to different tenants for the same source fail closed with `503`.

Vendor HMAC signatures take precedence when present:

- GitHub sends `X-Hub-Signature-256: sha256=<hmac>`. Set `REPOCAUSAL_GITHUB_WEBHOOK_SECRET`.
- Sentry sends `Sentry-Hook-Signature`. Set `REPOCAUSAL_SENTRY_CLIENT_SECRET`.

Both signatures are HMAC-SHA256 over the exact raw request body. RepoCausal verifies them before parsing JSON. If a signature header is present but its secret is not configured, the request fails closed with `503`.

## Supported sources

Pass `?source=` or `x-repocausal-source` to pin an adapter. RepoCausal also detects common shapes.

| Source hint | Recognized input |
| --- | --- |
| `sentry` | Issue alert or event with exception frames |
| `datadog` | Monitor event or alert payload |
| `pagerduty` | v2/v3 incident event |
| `github` | Issue webhook |
| `crashlytics` | Firebase Crashlytics-style crash |
| `bugsnag` | Bugsnag event |
| `opentelemetry` | OTLP JSON resource logs |
| `generic` | Any title/description/severity/stack payload |

## Generic example

```bash
curl -X POST "http://localhost:3000/api/webhooks/incidents?source=generic" \
  -H "content-type: application/json" \
  -H "authorization: Bearer $REPOCAUSAL_WEBHOOK_SECRET" \
  -d '{
    "id": "incident-1042",
    "title": "Checkout latency above threshold",
    "description": "p95 exceeded 2s for the checkout service",
    "severity": "high",
    "service": "checkout",
    "repository": "services/checkout",
    "environment": "production",
    "tags": { "region": "us-east-1", "slo": "latency" }
  }'
```

Response:

```json
{
  "accepted": true,
  "incidentId": "0ed4c23f0201a7d9",
  "source": "generic",
  "severity": "high",
  "occurrences": 1,
  "triage": {
    "likelyMobile": false,
    "hasStackTrace": false,
    "requiresHumanReview": true,
    "signalKinds": ["report"],
    "suggestedQuery": "Checkout latency above threshold\n\np95 exceeded 2s for the checkout service\n\nRepository hint: services/checkout\n\nService: checkout",
    "dedupeConfidence": "high"
  },
  "inboxUrl": "/inbox?incident=0ed4c23f0201a7d9"
}
```

A repeated signal returns `200` with the same incident ID and an incremented occurrence count. A new signal returns `202`.

## Mobile crash example

```bash
curl -X POST "http://localhost:3000/api/webhooks/incidents?source=crashlytics" \
  -H "content-type: application/json" \
  -H "x-repocausal-secret: $REPOCAUSAL_WEBHOOK_SECRET" \
  -d '{
    "id": "ios-crash-88",
    "platform": "ios",
    "app": { "version": "4.8.1", "bundle_id": "com.example.checkout" },
    "device": { "model": "iPhone17,1" },
    "exception": {
      "name": "NSInvalidArgumentException",
      "message": "unrecognized selector sent to CartView",
      "stacktrace": "at CartViewController.render(CartView.swift:142)"
    },
    "severity": "fatal"
  }'
```

## OpenTelemetry example

```json
{
  "resourceLogs": [{
    "resource": {
      "attributes": [
        { "key": "service.name", "value": { "stringValue": "payments" } },
        { "key": "deployment.environment", "value": { "stringValue": "production" } }
      ]
    },
    "scopeLogs": [{
      "logRecords": [
        { "severityText": "ERROR", "body": { "stringValue": "charge failed: upstream timeout" } }
      ]
    }]
  }]
}
```

## What is stored

Incidents live under `REPOCAUSAL_INBOX_DIR`, defaulting to `.repocausal/inbox`.

- One JSON file per deduplicated incident, written atomically with mode `0600`.
- Directories are created with mode `0700`.
- The raw vendor payload is **not** stored. Only its SHA-256 hash is retained.
- Titles, descriptions, stack traces, links and tags are normalized and passed through the existing secret redaction.
- Repeated events merge into the first record with occurrence counts, the highest severity seen, merged tags and deduplicated links.
- Retention and deletion are operator responsibilities.
- Incidents move through `new`, `triaged`, `investigating`, `resolved` and `ignored` through the authenticated inbox. Status changes retain actor history.

Open the local [incident inbox](/inbox) to inspect a signal, copy an investigation brief, or hand it to the analysis dialog.

The inbox requires authentication. Set `REPOCAUSAL_INBOX_TOKEN` for an admin session, optionally `REPOCAUSAL_VIEWER_TOKEN` for read-only access, and a `REPOCAUSAL_SESSION_SECRET` of at least 24 characters. Sessions are HTTP-only, SameSite=Lax signed cookies with an eight-hour lifetime. Responders and admins can change incident status; viewers cannot. `REPOCAUSAL_INBOX_RETENTION_DAYS` prunes old incidents and writes a deletion audit record.

The webhook and inbox are both authenticated. Keep server-only credentials out of browser code and put public deployments behind HTTPS.

## Handoff to analysis

The inbox is intentionally a staging area. Selecting **Investigate** opens the workspace with the normalized report and repository hint prefilled in the analysis dialog.

Automatic analysis is not enabled by a webhook. A live analysis still requires:

1. a repository path inside `REPOCAUSAL_ROOT`,
2. explicit authorization to send that repository to SubQ,
3. available API access and request budget.

## CI and deployment

The webhook route and inbox run anywhere the Node.js server runs, including CI and containers.

- In CI, set a tenant-bound webhook credential or a deployment-wide `REPOCAUSAL_WEBHOOK_SECRET` and a temporary `REPOCAUSAL_INBOX_DIR`, then post fixture payloads to the route or call the handler directly.
- The Docker image creates a writable inbox and sets `REPOCAUSAL_INBOX_DIR=/app/.repocausal/inbox`.
- Mount a persistent volume at that path if incidents must survive container replacement.
- Put the service behind HTTPS and set the secret through the platform's secret manager.
- Serverless deployments need durable storage if the inbox must survive instance recycling. The current store is local filesystem based.

No committed GitHub Actions workflow currently exercises the endpoint, but the integration test suite does.

## Per-source signatures and rotation

Vendor-native GitHub and Sentry signatures are handled as described above. Other sources can use:

```http
x-repocausal-source: datadog
x-repocausal-signature: sha256=<hmac-sha256-hex>
```

The secret comes from `REPOCAUSAL_<SOURCE>_WEBHOOK_SECRET`, for example `REPOCAUSAL_DATADOG_WEBHOOK_SECRET`. Comma-separate the current and previous secret during rotation; either is accepted until the old value is removed. Entries in `REPOCAUSAL_TENANT_WEBHOOK_SECRETS` are also accepted for HMAC verification and determine the tenant. The shared-secret header remains a fallback when no signature header is present.

## Service mapping

`REPOCAUSAL_SERVICE_MAP` accepts a JSON object or `data/service-map.json` can hold one:

```json
{ "checkout": "apps/checkout", "checkout-api": "services/checkout-api" }
```

Exact service names are matched case-insensitively. The longest matching `service/...` or `service-...` prefix is used otherwise.

## Correlation and notifications

Incidents deduplicate by source, external ID, fingerprint, service and title. Responders can merge a duplicate into a target incident through `POST /api/inbox/merge`; merged sources remain auditable but leave the active list. Splitting is not implemented because the inbox stores occurrence counts rather than an event-level timeline.

`src/lib/notifications/sinks.ts` provides Slack, Teams and PagerDuty Events API v2 sinks plus a parallel dispatcher. Sink URLs and routing keys come from server-only environment variables. Tests use fake HTTP and send nothing externally.

## Slack `/rca`

Create a Slack slash command named `/rca` pointing to:

```text
POST /api/integrations/slack/commands
```

Set `SLACK_SIGNING_SECRET` from the Slack app. Optionally map Slack workspaces to tenants with `REPOCAUSAL_SLACK_TEAM_TENANTS`, for example `{"T0123":"acme"}`. Without a mapping the configured default tenant is used.

Example command:

```text
/rca Checkout crashes when rotating the device repo:mobile/checkout service:checkout
```

RepoCausal verifies the timestamped Slack signature, creates a normalized inbox incident, and returns an ephemeral acknowledgement with a link to the investigation. It does not call Savant or send repository content externally from the Slack command itself.
