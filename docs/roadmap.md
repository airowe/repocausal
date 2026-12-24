# Roadmap: closing the competitive gaps

Status: architecture plan

## Product thesis

Causehound should become the **causal verification layer** between production signals and executable environments.

It should not become a full observability vendor, on-call platform, or device farm. It should ingest their signals, reason over the repository, verify the repair, identify ownership, and return an auditable result to the tools teams already use.

## Target architecture

```mermaid
flowchart LR
  subgraph Sources
    S1[Monitoring webhooks]
    S2[Mobile crash SDKs]
    S3[CI and pull requests]
    S4[Manual reports]
  end
  Sources --> I[Incident control plane]
  I --> Q[Durable investigation queue]
  Q --> A[Causehound analysis]
  A --> E[Evidence store]
  A --> G[Execution gateway]
  G --> P1[Local]
  G --> P2[OCI]
  G --> P3[CI]
  G --> P4[Mobile and device clouds]
  E --> U[Investigation UI]
  E --> R[Reports and PR comments]
  I --> N[Notification sinks]
  E --> AU[Audit and retention]
```

### Control plane

Responsibilities:

- incident intake, normalization and deduplication,
- tenant and repository mapping,
- investigation queue and retries,
- authorization and policy,
- notifications,
- audit and retention.

Current implementation: Next.js route handlers plus local filesystem stores.

Target implementation: Next.js control API or a small Go service, PostgreSQL for metadata, object storage for evidence, Redis or PostgreSQL-backed queue, and a separate worker process.

### Execution plane

Responsibilities:

- provision an isolated environment,
- materialize a pinned repository and patch,
- run trusted commands,
- collect evidence and artifacts,
- destroy the environment and reconcile leaks.

The `ExecutionGateway` remains the external seam. Provider adapters implement CLI/API details behind it.

### Evidence plane

Responsibilities:

- content-addressed artifacts,
- normalized before/after results,
- provider attestations,
- provenance and digests,
- export and replay.

Start with local JSON plus hashes. Move to object storage with per-tenant prefixes and signed URLs when the product becomes multi-user.

## Core domain objects

| Object | Purpose |
| --- | --- |
| `Tenant` | Billing and isolation boundary |
| `Repository` | Authorized source tree, provider identity and owner mapping |
| `Signal` | Raw normalized event from a monitoring, crash, CI or manual source |
| `Incident` | Deduplicated group of signals with severity and lifecycle |
| `Investigation` | A queued or completed Causehound analysis |
| `Evidence` | Verified source reference, output digest or artifact |
| `Hypothesis` | Competing explanation with status and falsification check |
| `PatchCandidate` | Proposed diff with risk and critic results |
| `VerificationRun` | Provider execution with before/after evidence |
| `OwnershipRecord` | Blame authors, CODEOWNERS and notification targets |
| `RollbackCandidate` | Commit-level reversal proposal with risk |
| `AuditEvent` | Who did what, with which credential and data scope |

## Seams to design first

1. `IncidentSource` normalizes vendor payloads into one signal contract.
2. `ExecutionGateway` routes a capability-tagged execution request.
3. `CodeHost` creates branches, draft PRs, inline comments and checks.
4. `NotificationSink` delivers Slack, Teams, email, PagerDuty or webhook messages.
5. `EvidenceStore` persists normalized evidence and artifacts.
6. `SecretResolver` maps handles to scoped credentials.
7. `TenantPolicy` enforces data classification, provider trust and retention.

## Workstreams

### 1. Inbox and incident lifecycle

**Goal:** make the existing inbox safe and operable.

Deliver:

- authentication and session handling,
- RBAC for viewer, responder, maintainer and admin,
- assignment, status transitions (`new`, `triaged`, `investigating`, `resolved`, `ignored`),
- notes and audit history,
- retention policy and deletion,
- search and grouping,
- pagination for large incident volumes.

Acceptance:

- unauthenticated users cannot read or mutate incidents,
- every transition writes an audit event,
- tenant isolation tests pass,
- retention deletes expired evidence and keeps the audit tombstone.

### 2. GitHub and GitLab workflow

**Goal:** move from a local report to a developer workflow.

Deliver:

- GitHub App installation with least-privilege permissions,
- repository picker and installation token exchange,
- draft PR creation with:
  - diagnosis,
  - causal graph as a Markdown summary,
  - source links,
  - proposed patch,
  - verification evidence,
  - ownership and rollback candidates,
- inline review comments tied to verified evidence,
- check run with pass/fail and artifact links,
- optional GitLab merge-request adapter behind the same `CodeHost` seam.

Acceptance:

- a verified local patch can become a draft PR without touching the user's checkout,
- every PR comment maps to a verified source range,
- a failed verification blocks the check,
- installation tokens are short-lived and never persisted in evidence.

### 3. Production signal ingestion and correlation

**Goal:** accept real telemetry without becoming an observability platform.

Deliver:

- signed webhook verification for Sentry, Datadog, PagerDuty, Crashlytics, Bugsnag and OpenTelemetry,
- per-source secret rotation,
- fingerprint and grouping rules,
- incident merge/split operations,
- Slack/Teams/PagerDuty notification sinks,
- service-to-repository mapping,
- signal retention limits.

Acceptance:

- replayed duplicate signals merge deterministically,
- a forged signature is rejected,
- a source outage does not lose queued incidents,
- a cross-tenant identifier cannot be used to read another tenant's incident.

### 4. Real execution providers

**Goal:** move from fake-runner tests to one grounded adapter per capability tier.

Priority:

1. Local checkout and hardened OCI, with a shared contract suite.
2. GitHub Actions and CircleCI artifact collection.
3. Revyl for iOS/Android device-cloud execution.
4. Expo/EAS for React Native builds and simulator handoff.
5. BrowserStack for a broad device matrix.
6. Shipyard or E2E Testing Army only after official API contracts are available.

Deliver:

- provider manifests with capabilities and isolation claims,
- artifact quarantine and hashing,
- cancellation and cleanup reconciliation,
- quota and cost controls,
- provider-specific test fixtures,
- live smoke tests gated by credentials.

Acceptance:

- every adapter passes the hostile-provider contract suite,
- a timed-out provider leaves no orphaned environment,
- no provider can self-assert a stronger isolation level,
- a device-cloud run yields before/after evidence tied to a mobile build.

### 5. Mobile crash depth

**Goal:** make mobile incidents first-class.

Deliver:

- Crashlytics and Bugsnag webhook adapters,
- dSYM, ProGuard/R8 and source-map symbolication,
- release and build-number grouping,
- device and OS metadata normalization,
- Expo/React Native and native project detection,
- reproduction template generation.

Acceptance:

- a symbolized stack resolves to repository files and lines,
- unsymbolicated frames are clearly marked,
- a mobile incident can produce a device-cloud verification request.

### 6. Ownership, rollback and notification UI

**Goal:** expose the CLI intelligence in the product.

Deliver:

- ownership panel with blame authors, CODEOWNERS and confidence,
- rollback candidate list with risk reasons and `git revert` proposal,
- notification drafts for Slack, email and incident tools,
- approval before any message is sent,
- audit of sent messages.

Acceptance:

- no notification is sent without explicit approval,
- rollback commands are proposals, never executed in the user's tree,
- owners and commits link back to the evidence.

### 7. Enterprise and self-hosted controls

**Goal:** make the product deployable to a serious customer.

Deliver:

- OIDC/SAML SSO,
- role and team mapping,
- per-tenant encryption and object-storage prefixes,
- audit export,
- customer-managed keys where required,
- Postgres metadata store,
- Helm chart and Kubernetes manifests,
- air-gapped replay mode,
- SBOM, signed images and vulnerability scanning.

Acceptance:

- tenant isolation tests cover files, database rows and artifacts,
- an admin can export or delete a tenant's data,
- the replay-only image runs without network access,
- the self-hosted install has a documented backup and restore path.

### 8. CI and release engineering

**Goal:** stop regressions like the clean-install failure.

Deliver:

- GitHub Actions workflow for typecheck, lint, unit, integration, build and E2E,
- container build and smoke test,
- Playwright artifact upload,
- benchmark replay,
- dependency and secret scanning,
- release tags and changelog generation.

Acceptance:

- a clean clone passes the documented first command,
- a broken lockfile or missing Next type file fails CI,
- the Docker image is built and health-checked in CI.

## Sequencing

### Milestone A: trustworthy baseline

**Status: implemented for the single-replica self-hosted launch profile. Live OIDC/SAML IdP interoperability, multi-replica HA and managed point-in-time recovery remain post-launch.**

- Inbox authentication and lifecycle.
- CI workflow.
- Shared provider contract suite.
- Docker contract test.
- Documentation claims reconciled.

Exit: a public deployment is safe to expose, and CI catches install/build regressions.

### Milestone B: developer workflow

- GitHub App.
- Draft PR creation.
- Inline evidence comments.
- Check run.
- Ownership and rollback panel.

Exit: a developer can go from incident to reviewed draft PR without leaving Causehound.

### Milestone C: production signals

**Status: partially implemented.** Per-source signatures and rotation, service mapping, incident merge and split, UI grouping and notification sinks are present. Native SDKs, automatic alert correlation and live notification delivery remain.

- Signed telemetry sources.
- Incident grouping.
- Slack/Teams/PagerDuty notifications.
- Service-to-repository mapping.

Exit: a real monitoring alert can create an investigation and return a verified result.

### Milestone D: real mobile execution

**Status: partially implemented.** Stack parsing, ProGuard mapping, artifact quarantine and Revyl evidence collection are present. Real device-cloud runs, native dSYM resolution, Hermes/Flutter source lookup and BrowserStack remain.

- Revyl adapter live.
- Expo build/simulator path.
- Artifact quarantine.
- Crash symbolication.

Exit: one mobile crash reproduces on a device cloud with before/after evidence.

### Milestone E: enterprise deployment

**Status: implemented at the application layer.** Air-gapped policy, audit export, hardened Helm deployment, persistence, OIDC SSO with group mapping, tenant-claim scoping, customer-managed inbox encryption, and a PostgreSQL incident store are present. Live PostgreSQL and IdP deployments still require operator credentials.

- SSO, RBAC, audit.
- Postgres and object storage.
- Helm chart.
- Signed images and SBOM.

Exit: a customer can self-host with tenant isolation and auditable retention.

## Priority matrix

| Priority | Scope | Why |
| --- | --- | --- |
| P0 | Inbox auth, CI, contract suite, Docker test | Prevents an unsafe or broken public demo |
| P1 | GitHub PR workflow, ownership UI, real Revyl or Expo run | Most visible product gap |
| P1 | Signed telemetry intake and notification sinks | Connects the product to real incidents |
| P2 | Crash symbolication, BrowserStack, more device clouds | Mobile depth |
| P2 | SSO, RBAC, audit, Postgres, Helm | Enterprise readiness |
| P3 | Cross-repository graph, IDE clients, learning from feedback | Platform expansion after the wedge is proven |

## Effort shape

For one experienced full-stack engineer, the credible sequence is:

- Milestone A: 3–5 days.
- Milestone B: 1–2 weeks.
- Milestone C: 1–2 weeks.
- Milestone D: 1–3 weeks depending on provider credentials and mobile tooling.
- Milestone E: 2–4 weeks.

These are planning ranges, not commitments. External provider approval, credentials and security review are the main uncertainty.

## Metrics

- Time from signal to normalized incident.
- Time from incident to first causal hypothesis.
- Root-cause accuracy against reviewed real incidents.
- Evidence precision and recall.
- Percentage of patches verified red-to-green.
- Provider success, timeout and cleanup-failure rates.
- Cost and tokens per verified incident.
- Percentage of investigations that result in an accepted PR.
- Mean time to first owner notification.
- Tenant-isolation and secret-leak test failures, target zero.

## Explicit non-goals

- Building a metrics, logs or tracing backend.
- Replacing PagerDuty on-call.
- Owning a global device farm.
- Sending notifications or creating PRs without approval.
- Claiming a provider is supported before contract and live tests pass.
- Rewriting the product in Go or Rust before profiling shows a CPU-bound bottleneck.

## Next action

Milestone A is implemented for the single-replica self-hosted profile. The real-bug investigation loop (`huse investigate`, patch export, workspace **Open JSON**), tenant-scoped MCP cache discovery, actionable first-run setup and the admin/inbox **Start Huse** path are implemented. Remaining product work is live external provider verification where credentials are authorized, plus the open scope decision for first-party telemetry adapters and inbox-to-PR creation.
