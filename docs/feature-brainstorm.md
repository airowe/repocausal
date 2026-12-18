# Feature research and implementation plan

Generated from the current product gaps. Effort is relative: S = days, M = 1–2 weeks, L = 3+ weeks.

## P1: make the causal loop autonomous

### 1. Huse incident-commander agent
**Value.** Takes a signal from triage through diagnosis, ownership, repair, verification and PR creation.

**Plan.**
- Durable investigation state machine: `received → grouped → analyzing → criticized → patching → verifying → publishing → resolved`.
- Each transition writes an audit event and a bounded artifact.
- Worker retries are idempotent by request key.
- Human approval gates external publication and notifications.
- Provider adapter handles execution; CodeHost handles publication.

**Dependencies.** Queue/worker, CodeHost, ExecutionGateway. **Effort:** L.

### 2. Causal memory
**Value.** Reuse resolved incidents and avoid rediscovering the same failure.

**Plan.**
- Store normalized root-cause summaries, evidence paths, patch hashes and verification outcomes.
- Embed only repository-relative, redacted text in PostgreSQL with `pgvector` or a pluggable vector index.
- Retrieve similar incidents before analysis and include them as clearly labeled prior context.
- Never include a prior patch as ground truth without a new verification run.

**Dependencies.** PostgreSQL, tenant isolation. **Effort:** M.

### 3. Rollback simulator
**Value.** Offer a safe fallback when the forward repair is risky.

**Plan.**
- Generate revert candidates from blame and recent deploy commits.
- Apply each candidate in an isolated environment.
- Run the failing regression and the surrounding suite.
- Rank by test outcome, conflict risk, files touched and recency.
- Export a revert PR with evidence and owner routing.

**Dependencies.** Ownership, CodeHost, environments. **Effort:** M.

## P1: deepen judge-visible evidence

### 4. Counterfactual explorer
**Value.** Let a judge remove individual evidence files and watch the diagnosis change.

**Plan.**
- Fork a packed manifest with one path removed.
- Replay only from cache or with explicit live consent.
- Show side-by-side root cause, evidence recall and patch result.
- Label cached, fixture and live output distinctly.

**Dependencies.** Context packing, replay cache. **Effort:** S.

### 5. Attested evidence ledger
**Value.** Make the audit trail tamper-evident.

**Plan.**
- Hash each evidence record and chain it to the previous record.
- Optionally sign checkpoints with an operator key.
- Export a Merkle proof with each incident.
- Add a verification command that detects altered or missing records.

**Dependencies.** CMK signing key. **Effort:** M.

### 6. Public benchmark arena
**Value.** A transparent leaderboard for repository-scale debugging.

**Plan.**
- Version fixtures and scoring.
- Require published raw provider responses and verification transcripts.
- Compare full-context, retrieval, counterfactual and prompt variants.
- Show cost, latency and validity alongside localization.

**Dependencies.** Reviewed snapshots. **Effort:** M.

## P2: broaden integrations

### 7. Native crash pipeline
**Value.** Move from normalized webhooks to real mobile signals.

**Plan.**
- Ship a small upload endpoint and signed release-artifact metadata.
- Ingest Crashlytics/Bugsnag exports through a relay.
- Resolve dSYM, ProGuard, Hermes and Flutter symbols in a worker.
- Map symbolized frames to repository evidence.

**Dependencies.** Device builds, artifact storage. **Effort:** L.

### 8. PR-native RepoCausal
**Value.** Put the evidence where review already happens.

**Plan.**
- GitHub App installation and branch creation.
- Draft PR with root cause, graph summary, tested diff and receipt.
- Inline comments only for verified ranges.
- Check run blocks merge when verification fails.
- Add GitLab positioned comments with the required SHA triple.

**Dependencies.** CodeHost adapters. **Effort:** M.

### 9. IDE and MCP client
**Value.** Bring the investigation to the developer's editor and agent.

**Plan.**
- Expose MCP tools for scan, analyze, replay, review and ownership.
- Return structured evidence and file links.
- Keep API credentials in the RepoCausal server, never the client.

**Dependencies.** Stable contracts. **Effort:** M.

### 10. Cross-repository causal graph
**Value.** Follow a failure across service, library, config and deployment repositories.

**Plan.**
- Resolve service names to repositories.
- Build a graph of package dependencies, API calls and deploy artifacts.
- Analyze each repository within its own authorization boundary.
- Show cross-boundary hops without leaking source across tenants.

**Dependencies.** Service mapping, multi-tenant policy. **Effort:** L.

## P2: harden the platform

### 11. Durable investigation worker
**Value.** Survive restarts and long provider runs.

**Plan.**
- PostgreSQL job table with `FOR UPDATE SKIP LOCKED`.
- Lease, heartbeat, retry and dead-letter states.
- SSE progress from worker events.
- Idempotent provider requests.

**Effort:** M.

### 12. Tenant administration console
**Value.** Make enterprise deployment operable.

**Plan.**
- OIDC/SAML configuration, role mapping and tenant branding.
- KMS key reference and rotation checklist.
- Retention, export and deletion controls.
- Audit export and integration health.

**Effort:** L.

### 13. Signed supply chain
**Value.** Let customers verify the deployment.

**Plan.**
- Generate SBOMs in CI.
- Scan dependencies and containers.
- Sign images with cosign.
- Publish checksums and provenance.
- Verify signatures in the Helm chart documentation.

**Effort:** M.

### 14. Notification policy engine
**Value.** Avoid noisy or unsafe paging.

**Plan.**
- Rules by severity, tenant, service, owner and duplicate count.
- Explicit approval for external delivery.
- Deduplication keys and delivery receipts.
- Dry-run mode showing the exact payload.

**Effort:** S.

## Performance roadmap

1. Add a bundle-size budget to CI.
2. Parallelize repository reads with bounded concurrency.
3. Stream worker progress over SSE.
4. Paginate or virtualize large manifest and evidence tables.
5. Add PostgreSQL indexes for source, fingerprint and merged state.
6. Benchmark cold start, 750K-token replay, webhook latency and first causal render.
7. Add a memory ceiling test for a 4M-token context package.

## Recommended sequence

1. Durable investigation worker.
2. PR-native experience with real GitHub App installation.
3. Causal memory.
4. Rollback simulator.
5. Native crash pipeline.
6. Tenant administration.
7. Cross-repository graph.
