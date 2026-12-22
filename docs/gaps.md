# Remaining gaps

Audited December 20, 2026 against the roadmap and the current test suite.

## Blocked on external credentials or infrastructure

- **Live GitHub App installation.** App JWT, token exchange, repository discovery and API publication are implemented and fake-tested. No real installation token has been used.
- **GitLab inline comments.** Merge requests and commit statuses work. GitLab requires base, start and head SHAs for a positioned diff comment, which the publication contract does not yet carry.
- **Live device-cloud execution.** Revyl and Expo adapters exist. No authorized simulator or physical-device run has happened.
- **BrowserStack.** The Maestro adapter exists and is fake-HTTP tested. No authorized BrowserStack run has happened.
- **Managed PostgreSQL recovery.** Live PostgreSQL 13 store and control-plane tests plus a logical backup/restore have passed. Managed-service point-in-time recovery still needs provider credentials and a disposable restore target.
- **Live IdP.** OIDC discovery, PKCE, nonce, JWKS ID-token validation, userinfo, group mapping and tenant claims are implemented. A local standards-shaped issuer is tested. No external identity provider has completed a real login.
- **KMS-backed customer key.** AES-256-GCM with an operator-supplied 32-byte key is implemented. Key custody, rotation and recovery are operator processes.
- **Kubernetes installation.** Helm v4.3.3 lints and renders the chart, including fail-closed replica guards. No Kubernetes cluster is available to install it.

## Product gaps

- Crashlytics, Bugsnag, Datadog, PagerDuty and OpenTelemetry still need first-party SDK or relay ingestion. The webhook adapters normalize their payloads but do not ship vendor SDK integrations.
- Alert correlation is deterministic deduplication plus operator merge. It does not learn related incidents from timing, topology, deploy events or past resolutions.
- Split covers events recorded by the current schema. Historical occurrence counts have no event identity.
- Notifications are explicit and user-triggered. Intake does not page automatically.
- The inbox uses filesystem storage or PostgreSQL. The Huse durable queue has a worker, retry and lease recovery, but the overall control plane is not highly available.
- There is no multi-region or highly available control plane.
- The tenant console exports and deletes attributable stores. Hash-chained audit records and short-lived security state remain under explicit retention.
- The GitHub App picker is admin-only and does not yet create branches from the UI.
- The investigation graph is repository-scoped. Cross-repository exploration is a separate dependency view.
- iOS `atos`, Hermes source-map and Flutter split-debug symbol paths are implemented but have not been validated with real device artifacts.
- The live-analysis dialog reports elapsed time, cancellation and server progress events, not token-level model output.

## Security and compliance gaps

- No signed provider manifests. Signed evidence-ledger attestations are implemented.
- The release workflow defines SBOM generation, Trivy scanning and keyless Cosign signing/attestation. It has not been executed in this environment.
- Webhook rate limits and replay keys use files locally or PostgreSQL when configured. Multi-pod deployments still depend on every security record using the shared backend.
- The evidence ledger is hash-chained with signed-attestation support. No external audit sink is implemented.
- No field-level encryption in PostgreSQL beyond application-level inbox encryption.
- No per-tenant KMS key or key-rotation workflow.
- A DPA template and tenant-region routing exist. Legal review, managed residency enforcement and a complete customer-managed retention console remain incomplete.
- Docker containers are not treated as a complete hostile-code boundary. The air-gapped policy and provider trust states are design controls, not a kernel boundary.

## Testing gaps

- One opt-in live OCI test is skipped without `CAUSEHOUND_DOCKER_CONTRACT=1`.
- External provider adapters are tested with fake runners or fake HTTP.
- Load, soak and chaos harnesses exist (`pnpm load:test`, `pnpm chaos:test`) and have been run against filesystem and local PostgreSQL 13 servers. Results are in [performance](performance.md#load-soak-and-chaos-measurements). No multi-replica or managed-PostgreSQL soak exists because first launch is single replica.
- Tenant isolation is tested in filesystem, embedded PostgreSQL and live local PostgreSQL stores.
- Automated axe and structural accessibility checks cover public, authenticated and workspace pages. A manual screen-reader review is still required.
- No real mobile build or device artifact in the test suite.

## Performance gaps

- The production route was measured at 273 KB compressed JS and roughly 25–30 ms warm TTFB after code splitting and dataset memoization.
- Large context tables still render every manifest row when opened. Virtualization or incremental loading would help multi-million-token repositories.
- Ingestion uses bounded parallel file reads. Further tuning should follow a measured large-repository profile.
- Live analysis streams server progress events, but not token-level model output.
- PostgreSQL has tenant/time, tenant/status and tenant/dedupe indexes. Source-specific access still needs query-plan evidence.
- The CI workflow runs the committed bundle-budget gate.
