# Remaining gaps

Audited December 19, 2026 against the roadmap and the current test suite.

## Blocked on external credentials or infrastructure

- **Live GitHub App installation.** App JWT, token exchange, repository discovery and API publication are implemented and fake-tested. No real installation token has been used.
- **GitLab inline comments.** Merge requests and commit statuses work. GitLab requires base, start and head SHAs for a positioned diff comment, which the publication contract does not yet carry.
- **Live device-cloud execution.** Revyl and Expo adapters exist. No authorized simulator or physical-device run has happened.
- **BrowserStack.** Not adapted.
- **Live PostgreSQL.** The adapter, schema, tenant filters and runtime factory are implemented. No PostgreSQL server has executed them.
- **Live IdP.** OIDC discovery, PKCE, userinfo, group mapping and tenant claims are implemented. No identity provider has completed a real login.
- **KMS-backed customer key.** AES-256-GCM with an operator-supplied 32-byte key is implemented. Key custody, rotation and recovery are operator processes.
- **Helm/kubectl verification.** The chart is YAML-validated but has not been linted or installed with Helm.

## Product gaps

- Crashlytics, Bugsnag, Datadog, PagerDuty and OpenTelemetry still need first-party SDK or relay ingestion. The webhook adapters normalize their payloads but do not ship vendor SDK integrations.
- Alert correlation is deterministic deduplication plus operator merge. It does not learn related incidents from timing, topology, deploy events or past resolutions.
- Split covers events recorded by the current schema. Historical occurrence counts have no event identity.
- Notifications are explicit and user-triggered. Intake does not page automatically.
- The inbox uses filesystem storage or PostgreSQL. The Huse durable queue has a worker, retry and lease recovery, but the overall control plane is not highly available.
- There is no multi-region or highly available control plane.
- The tenant console exports and deletes attributable stores. Hash-chained audit records and short-lived security state remain under explicit retention.
- The GitHub App picker is admin-only and does not yet create branches from the UI.
- The causal graph lacks a cross-repository view.
- Mobile symbolication does not yet resolve iOS dSYM UUIDs with `atos`, Hermes source maps or Flutter split-debug symbols.
- The live-analysis dialog reports elapsed time and cancellation, not streamed server phases.

## Security and compliance gaps

- No signed provider manifests or signed evidence attestations.
- No SBOM publication, image signing or vulnerability-scanning gate.
- Webhook rate limits and replay keys use files locally or PostgreSQL when configured. Multi-pod deployments still depend on every security record using the shared backend.
- The evidence ledger is hash-chained with signed-attestation support. No external audit sink is implemented.
- No field-level encryption in PostgreSQL beyond application-level inbox encryption.
- No per-tenant KMS key or key-rotation workflow.
- No formal DPA, data-residency controls or customer-managed retention console.
- Docker containers are not treated as a complete hostile-code boundary. The air-gapped policy and provider trust states are design controls, not a kernel boundary.

## Testing gaps

- One opt-in live OCI test is skipped without `REPOCAUSAL_DOCKER_CONTRACT=1`.
- External provider adapters are tested with fake runners or fake HTTP.
- No load test, soak test or chaos test.
- Tenant isolation is tested in filesystem and embedded PostgreSQL stores. No live shared PostgreSQL server was available.
- No accessibility audit beyond browser smoke coverage.
- No real mobile build or device artifact in the test suite.

## Performance gaps

- The production route was measured at 273 KB compressed JS and roughly 25–30 ms warm TTFB after code splitting and dataset memoization.
- Large context tables still render every manifest row when opened. Virtualization or incremental loading would help multi-million-token repositories.
- Ingestion walks and reads files mostly sequentially. Bounded parallel reads would improve first-run latency.
- Live analysis has no server-sent progress stream.
- PostgreSQL indexes cover tenant/time and tenant/status but not source or dedupe lookups beyond the unique key.
- No bundle-size regression gate is committed.
