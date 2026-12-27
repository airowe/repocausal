# Remaining gaps

Audited December 20, 2026 and updated December 23, 2026 against the roadmap and the current test suite.

## Blocked on external credentials or infrastructure

- **Live GitHub App installation.** App JWT, token exchange, repository discovery and API publication are implemented and fake-tested. No real installation token has been used.
- **Live device-cloud execution.** Revyl and Expo adapters exist. No authorized simulator or physical-device run has happened.
- **BrowserStack.** The Maestro adapter exists and is fake-HTTP tested. No authorized BrowserStack run has happened.
- **Managed PostgreSQL recovery.** Live PostgreSQL 13 store and control-plane tests plus a logical backup/restore have passed. The single-replica Helm chart was installed and smoke-tested in a disposable kind cluster (PVC bound, zero restarts, HTTP 200). Managed-service point-in-time recovery still needs provider credentials and a disposable restore target.
- **Live IdP.** OIDC discovery, PKCE, nonce, JWKS ID-token validation, userinfo, group mapping and tenant claims are implemented. A local standards-shaped issuer is tested. No external identity provider has completed a real login.
- **KMS-backed customer key.** AES-256-GCM with an operator-supplied 32-byte key is implemented, including admin key rotation from a comma-separated new/previous key. Key custody, scheduling and recovery are operator processes; there is no per-tenant KMS key.

## Product gaps

- Crashlytics, Bugsnag, Datadog, PagerDuty and OpenTelemetry still need first-party SDK or relay ingestion. The webhook adapters normalize their payloads but do not ship vendor SDK integrations.
- Alert correlation is deterministic deduplication plus operator merge. It does not learn related incidents from timing, topology, deploy events or past resolutions.
- Split covers events recorded by the current schema. Historical occurrence counts have no event identity.
- Notifications are explicit and user-triggered. Intake does not page automatically.
- The inbox uses filesystem storage or PostgreSQL. The Huse durable queue has a worker, retry and lease recovery, but the overall control plane is not highly available.
- There is no multi-region or highly available control plane.
- The tenant console exports and deletes attributable stores. Hash-chained audit records and short-lived security state follow operator retention. `huse audit prune --days <count>` removes an old ledger prefix with a verifying checkpoint.
- The GitHub App picker is admin-only and does not yet create branches from the UI.
- **Start Huse** queues a durable job. The application process claims that job unless `CAUSEHOUND_HUSE_WORKER=0`. The job still needs an analysis path, `CAUSEHOUND_HUSE_ANALYSIS_DIR`, or a cached analysis whose id matches the incident. Queue control reports `accepting` or `paused`; a live worker heartbeat is not exposed as a separate health check.
- The investigation graph is repository-scoped. Cross-repository exploration is a separate dependency view.
- iOS `atos`, Hermes source-map and Flutter split-debug symbol paths are implemented but have not been validated with real device artifacts.
- The live-analysis dialog reports elapsed time, cancellation and server progress events, not token-level model output.

## Security and compliance gaps

- No signed provider manifests. Signed evidence-ledger attestations are implemented.
- The release workflow defines SBOM generation, Trivy scanning and keyless Cosign signing/attestation. It has not been executed in this environment.
- Webhook rate limits and replay keys use files locally or PostgreSQL when configured. Multi-pod deployments still depend on every security record using the shared backend.
- The evidence ledger is hash-chained with signed-attestation support. No external audit sink is implemented.
- Field-level encryption in PostgreSQL covers sensitive fields in the incident document (`title`, `description`, `notes`, `escalations`, tags, links, triage query and status-history actors). Job payloads, evidence-ledger payloads and coordination records are not per-field encrypted.
- One deployment-wide customer key exists. Key rotation is available for incident documents (filesystem and PostgreSQL), but there is no per-tenant KMS key or automated rotation schedule.
- A DPA template and tenant-region routing exist. Legal review, managed residency enforcement and a complete customer-managed retention console remain incomplete.
- Docker containers are not treated as a complete hostile-code boundary. The air-gapped policy and provider trust states are design controls, not a kernel boundary.

## Testing gaps

- Opt-in live checks are skipped unless their environment is provided: `CAUSEHOUND_TEST_POSTGRES_URL` runs the live PostgreSQL incident-store, control-plane and shared store-contract tests, and `CAUSEHOUND_DOCKER_CONTRACT=1` runs the live OCI test.
- External provider adapters are tested with fake runners or fake HTTP.
- Load, soak and chaos harnesses exist (`pnpm load:test`, `pnpm chaos:test`) and have been run against filesystem and local PostgreSQL 13 servers. Results are in [performance](performance.md#load-soak-and-chaos-measurements). No multi-replica or managed-PostgreSQL soak exists because first launch is single replica.
- Tenant isolation is tested in filesystem, embedded PostgreSQL and live local PostgreSQL stores.
- Automated axe and structural accessibility checks cover public, authenticated and workspace pages. A manual screen-reader review is still required.
- No real mobile build or device artifact in the test suite.

## Performance gaps

- The production route was measured at 273 KB compressed JS and roughly 25–30 ms warm TTFB after code splitting and dataset memoization.
- Large context manifests render the first 100 files and load 200 more per action instead of rendering every row at once.
- Ingestion uses bounded parallel file reads. Further tuning should follow a measured large-repository profile.
- Live analysis streams server progress events, but not token-level model output.
- PostgreSQL has tenant/time, tenant/status and tenant/dedupe indexes. `/api/metrics` uses `store.counts()` for incident totals and `queue.summary()` for bounded job aggregates, so it does not load every incident or job document.
- The CI workflow runs the committed bundle-budget gate.
