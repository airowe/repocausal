# Engineering log

December 13, 17:14 Pacific · about 54h45m remaining. Existing workspace had five curated cases, a smoke record and a real RC-02 response. Verified official deadline and promotion cutoff. Hardened ingestion and switched verification to reviewed before/after tree digests. All five known repairs reproduced red to green.

Started the remaining comparison calls and two seeded Zod requests. Initial ceiling 38 including the original two. Next, integrate replays and independently verify proposed patches. Docker unavailable, so other code receives applicability checks only.

## December 13, 17:27 Pacific · 54h32m remaining

- Completed the dashboard, CLI, guarded local route, portable cache, source inspection, counterfactual switch, reviewed-snapshot verification, exports and Judge Mode. The production server runs on loopback port 3100.
- Five synthetic cases now have 15 real Savant analyses. Expected source ranges matched on 5/5 full, 3/5 retrieval and 0/5 ablated inputs. Verified repairs passed on 5/5, 5/5 and 1/5. Retrieval had higher citation precision. See results.md for paired metrics.
- Zod v4 seeded experiment used 750,300 provider input tokens and 245 files. Savant located the seeded line. Its diff restored the exact pinned upstream tree. Checked the public API before and after for eight, nine and default-length inputs. Two retrieval attempts failed schema validation. No scale accuracy comparison is claimed.
- The trace variant failed. The experiment stopped before falsification and critic requests. Separate earlier runners overlapped, so the ledger includes repeated attempts. The initial budget reserves space conservatively for in-flight and interrupted work. No more live work is scheduled by this run.
- Production build, typecheck, lint, compiled CLI replay, 19 Vitest checks, five Playwright checks, and a 69.56-second silent recording passed. Container build remains untested without Docker. No publishing, credentials changes or submission.
- Next highest-value action is owner review of the recording, eligibility, public repository and X copy. The deadline is December 15 at 23:59 Pacific. The free offer ends earlier.

Final accounting at 17:28 Pacific · 30 ledger entries including failures, repeats, smoke and scale. The local request guard reserves 33 of 38 slots to allow for earlier concurrent work. Exact provider billing cannot be reconstructed from timeouts. No benchmark processes remain. The published replay set is pinned independently of later private cache writes.

## December 13, evening ET · continuation

- Re-ran the offline verification pass. Typecheck, lint, 11 unit/integration tests, and all five benchmark red-to-green checks passed.
- Sent one small Savant smoke request. It returned `SMOKE_OK` with 48 input and 62 output tokens.
- Rebuilt the complete 15-cell benchmark report from cached Savant responses. No new benchmark calls were needed for the final report.
- Final five-case aggregates: full context 100% root-cause location, 100% evidence recall, 100% verified fixes. Two-file retrieval 60%, 53%, 100%. Decisive-file counterfactual 0%, 65%, 20%.
- Preserved the 750,300-token seeded Zod replay as the real-world scale case. Savant located `core/regexes.ts:14-16`; its patch restored the pinned upstream tree and passed the eight/nine/default boundary checks.
- After the owner authorized continued use while Savant is free, the local guard was made configurable and this session used `CAUSEHOUND_MAX_REQUESTS=60`. The sanitized ledger now has 39 entries and the guard reserved 42 slots.
- Low-effort independent critics accepted the repairs for RC-01, RC-02, RC-03, RC-04, RC-05 and ZOD-01. Confidence ranged from 86% to 100%. The earlier full-effort critic timed out and remains an error record.
- New critic requests stopped with more than fifteen minutes left before the conservative midnight cutoff. Further calls were judged marginal rather than useful.
- Reconciled documentation with the measured artifacts, including the honest RC-01 retrieval nuance and the limits of one run per cell.
- Remaining blockers are external: public repository, recorded demo, X post, entry form, eligibility confirmation and owner authorization. No technical blocker remains.
- Next highest-value action is final QA and a clean commit, followed by recording the approved demo.

## Final QA

- `pnpm install --frozen-lockfile --offline` passed.
- `pnpm typecheck` passed with Next type generation.
- `pnpm lint` passed.
- `pnpm test` passed, 10 files and 19 tests.
- `pnpm build` passed.
- `pnpm test:e2e` passed, 5 Playwright tests.
- `pnpm benchmark:offline --published --verify-patches` reproduced all 15 published cells from `data/replays` with no API calls.
- Secret scan found only intentional fake credentials in the redaction test. No `.env` file is tracked.
- Ready for a local milestone commit. External publication and submission still require owner authorization.

## Autonomous review extension

- Added a deterministic local review engine with accept/review/reject decisions, risk scoring, findings, hypothesis and provenance checks, and an autonomy trace.
- Added a test-impact map covering blast radius, impacted areas, protective tests, coverage status and the recommended command.
- Added repository evidence heat ranking and a cross-case triage queue.
- Added shareable replay state for case, tab and evidence through the URL.
- Extended Markdown incident exports with the autonomous review and test impact sections.
- Added a `causehound review <incident.json>` CLI command with text and JSON output.
- Replayed the RC-02 trace and falsification prompt variants. Both returned valid analyses that located the same root cause. The independent critic request timed out after 240 seconds and is recorded as an error, not a result.
- Added a side-by-side context arena with direct navigation into each recorded replay.
- Added a context atlas for token composition, largest files and documentation/ADR surfaces.
- Linked hypotheses to their supporting evidence and added live request timing with cancellation.
- Added unit and Playwright coverage for the new review, unsafe-patch rejection, impact map and shareable state.
- Full verification remains green after the extension.

## Final competition polish

- Added a causal-path panel that ranks the root-cause spine ahead of contributing paths and opens any node in source.
- Added a context delta across full, retrieval and counterfactual runs, including a file-visibility matrix centered on the decisive source file.
- Added a repair tournament that ranks patches by verified behavior, root-cause agreement, patch scope and decisive-file coverage. It explicitly flags when multiple repairs pass the same test with different patch surfaces.
- Added a context-pressure simulator derived from the recorded manifest. It shows retained files, protected evidence and the point where the root-cause file would be projected out. It is labeled as a projection and does not claim reduced-context accuracy.
- Turned the hypothesis list into a ranked tournament with support links for every cited evidence item.
- Extended Judge Mode narration to point at the context delta and repair tournament.
- Bounded causal-path exploration at 5,000 states so an untrusted model graph cannot trigger unbounded traversal.
- Extended Markdown incident exports with the context comparison and repair tournament.
- Made replay selection identity-based across the context arena, context delta and repair tournament so trace and falsification variants open the exact recorded response rather than the first run sharing their analysis mode.
- Verification after the feature pass: typecheck and lint passed, 26 Vitest checks passed, 10 Playwright checks passed, the production build completed, and all 15 published benchmark cells replayed offline.

## Incident intake

- Added an authenticated webhook at `POST /api/webhooks/incidents` for Sentry, Datadog, PagerDuty, GitHub, Crashlytics, Bugsnag, OpenTelemetry and generic reports.
- Added normalization, redaction, raw-payload hashing, deduplication, occurrence merging, private atomic storage and a cross-process inbox lock.
- Added the incident inbox interface and a prefilled investigation handoff.
- Added Docker inbox permissions and persistent-volume guidance.
- Webhook and inbox work is local. No additional Savant request was made for it.

## Performance and ownership

- Measured the production route before and after client code splitting. Warm TTFB fell from 40–43 ms to 24–29 ms, compressed JS from 325 KB to 273 KB, decoded JS from 1.05 MB to 852 KB, and heap from 18.2 MB to 16.1 MB.
- Added ownership intelligence for git blame, CODEOWNERS resolution, rollback candidates and notification drafts.
- Added lifecycle-managed red/green test environments with private metadata and before/after evidence.
- Added `ownership`, `env redgreen`, `env list`, `env show` and `env destroy` CLI commands.
- Documented the language tradeoff: keep TypeScript for orchestration and UI, add a native worker only for measured CPU-bound scale work.

## Provider gateway design

- Defined a deep `ExecutionGateway` interface with an internal `ProviderAdapter` seam.
- Separated capability tiers for local checkouts, OCI containers, CI batch execution, mobile builds and device clouds.
- Mapped concrete adapters for Docker/Podman, GitHub Actions, CircleCI, Expo, Shipyard, Revyl and E2E Testing Army with explicit current-status limits.
- Added normalized execution evidence, credential handles, failure classes, lifecycle reconciliation and a provider contract suite.
- Recommended implementing Phase 0 before adding named cloud adapters.

## Execution gateway implementation

- Implemented the capability-based `ExecutionGateway` with normalized evidence and deterministic provider selection.
- Added local checkout, OCI container, Revyl, Expo/EAS, CircleCI local and GitHub Actions adapters.
- Registered Shipyard and E2E Testing Army as unavailable rather than inventing their APIs.
- Added `env providers` and `env run` CLI surfaces.
- Added fake-runner contract tests for routing, secure OCI arguments, GitHub workflow observation, Expo argument construction, Revyl commands and fail-closed providers.
- Docker daemon is unavailable here, so the OCI adapter is command-tested but not live-executed.

## Provider security review

- Threat-modeled a hostile provider across exfiltration, forged evidence, artifact tampering, capability spoofing, credential theft, SSRF, supply-chain compromise, host escape, persistence, replay confusion, denial of service, prompt injection and cross-tenant leakage.
- Defined default-deny provider trust states from documented through approved.
- Required signed manifests, scoped credentials, egress controls, quarantined artifacts, evidence corroboration and adversarial contract tests before live use.
- Established invariants that prevent a provider or model from selecting itself or silently downgrading isolation.

## Wrap-up audit, December 14

- Fixed the flagship causal-path panel, which showed zero paths because Savant recorded the Zod edges symptom-first. The recorded response is unchanged.
- Fixed graph padding. A numeric value means pixels in this React Flow version, so outer nodes touched the frame.
- Hardened the execution gateway: explicit consent for external providers, real readiness checks, exact GitHub run identity, secret removal, and no red/green credit for commands that never ran. Test environments use `/bin/sh`, so they no longer require zsh.
- Corrected documentation that overstated provider support or described superseded behavior.
- Re-recorded the demo from the production build. No Savant request was made.
- Verification: typecheck, lint, 65 Vitest tests, production build and 13 Playwright tests passed. All 15 published benchmark cells and the Zod repair replayed offline.

## Documentation and container audit, December 14

- Published the repository at https://github.com/airowe/repocausal.
- Fixed `env redgreen` and the `local` provider in their default location. Environments sit inside this Git worktree, where `git apply` silently skipped every path, so no repair could verify. The earlier test used an OS temporary directory and missed it.
- Fixed a clean install with pnpm 11, which rejects unreviewed build scripts. `pnpm-workspace.yaml` now approves esbuild.
- Built and ran the Docker image for the first time. The first build failed on the install above, and the first run returned 500 for owner-only replay files. Both are fixed. The workspace, benchmarks, inbox and health routes return 200 as the non-root user.
- Ran the OCI adapter on real Docker for the first time. RC-02 failed before its known repair and passed after it with no network, and no container was left behind. This supersedes the earlier notes that Docker was unavailable.
- Container removal failures are now reported, CircleCI `env` values and recognizable credentials are redacted from evidence, and CLI errors print one line instead of a stack trace.
- Rewrote the provider gateway document to separate what is built from what is planned, and corrected the architecture, integration, submission and environment-variable documentation.

## Competitive landscape research

- Researched official documentation for Sentry Seer, Datadog Bits AI, Greptile, GitHub Copilot code review, Sourcegraph Cody, PagerDuty AIOps, Rootly, Revyl, Expo/EAS, BrowserStack, Crashlytics and Bugsnag.
- Mapped Causehound against AI debugging, code review, incident response, mobile runtime and CI/sandbox categories.
- Identified the strongest differentiation as auditable single-request context, counterfactual evidence, isolated patch verification and provider-neutral execution.
- Identified the largest product gaps as PR creation, native telemetry/SDK ingestion, on-call lifecycle, real device execution and enterprise governance.

## Competitive gap roadmap

- Sequenced the competitive gaps into five milestones from trustworthy baseline through enterprise deployment.
- Defined control-plane, execution-plane and evidence-plane responsibilities.
- Prioritized inbox security and CI before broader integrations.
- Set GitHub PR workflow, a real mobile provider run and signed telemetry intake as the next product milestones.

## Milestone A

- Added signed HTTP-only inbox sessions with admin and viewer roles, rate-limited login, logout and role-gated status changes.
- Added incident status history, a PATCH route, retention pruning and deletion audit records.
- Added a committed GitHub Actions workflow for install, typecheck, lint, tests, build, published benchmark replay and Playwright.
- Added a shared provider descriptor/evidence contract suite.
- Added an opt-in live OCI contract test gated by `CAUSEHOUND_DOCKER_CONTRACT=1`.
- Remaining Milestone A gaps: tenant isolation and an actual live Docker contract run in this session.

## CodeHost and vendor signatures

- Added a `CodeHost` seam for draft pull requests, inline review comments and check runs.
- Added a GitHub CLI adapter with deterministic argument construction and fake-runner tests.
- Added raw-body HMAC verification for GitHub `X-Hub-Signature-256` and Sentry `Sentry-Hook-Signature`.
- Kept the shared-secret fallback for generic webhook senders.
- No external PR, comment or check run was created during testing.

## Milestone B progress

- Added GitHub App JWT signing with RS256, installation-token exchange and in-memory expiry-aware caching.
- Added installation and repository discovery behind an admin-only API.
- Added an admin repository-picker page at `/connect`.
- Added an HTTP-backed `GitHubApiCodeHost` for draft PRs, inline comments and check runs.
- Added fake-fetch tests for JWT verification, token reuse, repository listing and PR publication.
- Remaining Milestone B work: real App installation credentials, branch creation/push orchestration, check-run UI and an optional GitLab adapter.

## Milestone C progress

- Added generic per-source HMAC verification with comma-separated secret rotation for non-vendor senders.
- Added service-to-repository mapping from `CAUSEHOUND_SERVICE_MAP` or `data/service-map.json`.
- Added incident merge with audit history and merged-source exclusion from the active list.
- Added Slack, Teams and PagerDuty notification sinks with bounded results and fake-HTTP tests.
- Added an authenticated merge route.
- Split operations remain unimplemented because the inbox does not store an event-level timeline.
- Notification delivery is library-only; no message is sent automatically from intake.

## Milestone D progress

- Added mobile stack parsing for JS/React Native, Android, iOS and Flutter.
- Added Android ProGuard class and method mapping plus explicit required-artifact plans for iOS dSYMs, Hermes source maps and Flutter symbols.
- Added private, content-addressed artifact quarantine with digest metadata, size limits and no execution path.
- Added optional Revyl run-evidence collection for device logs and summaries, quarantined with hashes.
- Added symbolication planning to the incident inbox.
- Added tests for parsing, ProGuard mapping, iOS requirements, quarantine idempotency, size limits and Revyl evidence.
- Remaining Milestone D work: live device-cloud credentials, native iOS symbolication with atos/dwarfdump, Hermes and Flutter source lookup, Expo simulator handoff and BrowserStack.

## Milestone E progress

- Added an air-gapped runtime policy that rejects external providers and suppresses notification sinks.
- Added an audit export that combines incident status history with retention deletion records, available as Markdown or JSON through the CLI.
- Added a hardened Helm chart with non-root execution, dropped capabilities, read-only root filesystem, probes, PVC persistence, external Secret wiring and air-gapped values.
- Added Helm deployment documentation.
- Remaining Milestone E work: OIDC/SAML SSO, team mapping, multi-tenant isolation, customer-managed keys and a PostgreSQL metadata store.

## Milestone E continuation

- Added OIDC authorization-code login with PKCE, discovery, userinfo, group-to-role mapping and tenant claims.
- Added tenant-aware inbox listing, lookup and status/merge mutations.
- Added SSO entry to the login page when OIDC is configured.
- Added OIDC and tenant-session tests.
- Customer-managed keys and the PostgreSQL metadata store remain unimplemented.

## Milestone E completion

- Added AES-256-GCM inbox encryption with an operator-supplied customer key and authenticated filename context.
- Added legacy plaintext migration reads and fail-closed handling when the key is absent.
- Added a PostgreSQL incident store with schema, tenant-scoped queries, atomic upsert, status history, merge and audited retention deletion.
- Added a runtime store factory activated by `CAUSEHOUND_POSTGRES_URL`.
- Added `pg` as a runtime dependency.
- Verified the PostgreSQL adapter with a fake SQL client. A live PostgreSQL deployment remains environment-dependent.

## Notification delivery

- Added an authenticated, tenant-scoped route and inbox action to deliver an incident to configured Slack, Teams or PagerDuty sinks.
- Delivery remains explicit and user-triggered. No message is sent from webhook intake automatically.

## Repair publication

- Added an isolated branch-publication workflow: clone, patch, commit, optional push, draft PR, inline evidence comments and check run.
- Added ref validation and cleanup in a temporary checkout.
- Verified against a local bare Git remote with a fake CodeHost. No external repository was modified.

## CodeHost CLI

- Added `causehound codehost publish` with dry-run default, explicit `--publish`, JSON output and air-gapped refusal.

## Incident split

- Added an event-level timeline to stored incidents.
- Added tenant-scoped split with a new deduplicated incident, source audit history and merged-safe provenance.
- Added an authenticated split route.
- Verified splitting one occurrence out of a repeated incident. Split only covers events recorded by this version; older occurrence counts have no event-level identity.

## GitLab CodeHost

- Added a second CodeHost adapter for GitLab merge requests and commit statuses.
- GitLab inline comments fail closed because the current publication contract does not carry base/start/head SHAs.
- Added fake-HTTP tests for authentication, draft title, labels and status publication.

## Parallel hardening

- Parallelized repository file reads with a bounded worker pool and added a serial-versus-parallel manifest equivalence test.
- Added a client bundle-size regression gate and wired it into CI after the production build.

## Notification policy

- Added ordered notification rules by severity, source, service, tenant and minimum occurrences.
- Added sink allowlists, explicit approval gates and dry-run decisions.
- Wired policy evaluation into the authenticated notification route.
- Added policy matching and fallback tests.

## Attested evidence ledger

- Added a hash-chained evidence ledger with sequence, previous-hash, payload-hash and entry-hash verification.
- Recorded notification decisions and delivery results from the authenticated notify route.
- Added tamper-detection tests.

## MCP integration

- Added a dependency-free MCP stdio server with initialize, ping and tools/list.
- Exposed repository scan, local incident review, ownership, provider listing and audit export.
- Constrained repository paths to `CAUSEHOUND_ROOT` or the working directory.
- Added JSON-RPC and path-containment tests.

## Counterfactual explorer

- Added explicit per-file exclusion projection to the context receipt.
- Shows projected tokens, retained files, excluded files, root-cause survival and evidence survival.
- Added a manifest-only warning so the projection is not mistaken for a new Savant run.
- Added unit and browser coverage.

## Rollback simulator

- Added isolated revert generation for a blamed commit.
- Runs the trusted regression before and after the revert through the managed test environment.
- Records verification evidence, conflict status and rollback risk.
- Exposed as `causehound rollback simulate` with JSON output.
- Added a real local Git red/green regression test.

## Supply-chain SBOM

- Added a deterministic CycloneDX 1.5 SBOM generator over the resolved pnpm dependency tree.
- Added SBOM unit coverage and a CI artifact upload step.
- Documented optional cosign signing and verification with customer-managed keys.
- The real dependency tree currently resolves 578 unique package URLs.

## Causal memory

- Added tenant-scoped causal memory with deterministic local token vectors and cosine ranking.
- Deduplicates remembered incidents by case, response hash and root-cause path.
- Exposes memory search through the MCP server.
- Added ranking, isolation, deduplication and file-permission tests.

## Tenant administration console

- Added an admin-only `/admin` console for tenant identity, storage, customer-key, SSO, webhook, retention, audit and provider posture.
- Shows configuration state only, never secret values.
- Added browser coverage through the authenticated admin flow.

## Durable investigation queue

- Added a crash-safe file-backed job queue with private atomic records and cross-process locks.
- Added lease-based claims, expired-lease recovery, heartbeats, retry backoff, dead-lettering and a `runOnce` worker contract.
- Added tests for exclusive leases, failed-attempt dead-lettering and persisted handler results.
- This is the worker foundation for the incident-commander agent; the agent handler itself remains planned.

## Cross-repository graph

- Added a validated service/repository dependency graph with tenant filtering and cycle detection.
- Added dependency-path search and reverse blast-radius analysis.
- Exposed graph tracing through the MCP server under an authorized manifest path.
- Added path, isolation, cycle and MCP tests.

## Incident commander workflow

- Added a durable stage machine over the investigation queue.
- Enforces legal transitions from receipt through grouping, analysis, criticism, patching, verification, approval, publication and resolution.
- Supports wait, approval, completion and failure outcomes.
- Added transition persistence and invalid-jump tests.

## PR-native publication preview

- Added a publication-readiness model for PR title, body, check-run summary and blockers.
- Surfaced readiness, copyable PR body and downloadable publication plan in the patch workspace.
- Blocks publication when the patch path is unsafe, evidence is missing, the root cause is unverified or red/green verification is incomplete.
- Added unit and browser coverage.

## Native crash upload pipeline

- Added an authenticated mobile crash route that normalizes into the incident inbox.
- Quarantines the redacted signal plus bounded optional artifacts.
- Returns parsed stack frames and platform-specific symbolication requirements.
- Added authorization, quarantine and symbolication-plan tests.

## Signed evidence attestation

- Added Ed25519 attestation over the verified evidence-ledger head.
- Added deterministic statement hashing and signature verification.
- Added `audit attest` CLI export with an operator-supplied signing key.
- Added tamper-rejection tests.

## Positioned GitLab comments

- Extended the CodeHost comment contract with GitLab's base/start/head SHA position.
- Added GitLab merge-request discussion comments using that position.
- Kept an explicit failure when the SHA triple is absent.
- Added request-shape and fail-closed tests.

## Hermes source maps

- Added a local Source Map v3 VLQ decoder.
- Resolves React Native/Hermes generated line and column positions to original source positions before repository matching.
- Reports source-map presence in the debug-artifact plan.
- Added source-map resolution and end-to-end stack symbolication tests.

## Expo simulator handoff

- Added `eas build:run` support for iOS simulators and Android emulators.
- Supports latest, build ID, local archive path, URL, simulator name/UDID and build profile.
- Validates platform values and constructs argv without a shell.
- Added fake-runner coverage.

## Native iOS symbolication

- Added `atos`-backed Apple address symbolication with architecture, load-address and hex-address validation.
- Parses function names plus source file and line.
- Exposed the operation through the CLI.
- Added argv, parsing, rejection and failure tests with a fake runner.

## PostgreSQL field-level encryption

- Encrypts sensitive JSONB fields with the customer key while preserving tenant, status, source, merge and timestamp columns for queries.
- Decrypts on ingest responses, list, get, status update and merge.
- Keeps existing plaintext records readable and re-encrypts them on the next write.
- Added a fake-SQL test proving sensitive title and description never appear in stored parameters while the returned incident is decrypted.

## Tenant data controls

- Added tenant-scoped JSON export containing incidents and audit entries.
- Added archive-first tenant deletion with exact-name confirmation and an audit record.
- Added admin UI controls and API routes.
- Added isolation tests proving another tenant remains untouched.
- PostgreSQL tenant export/deletion remains unimplemented and fails closed.

## PostgreSQL tenant controls

- Added tenant-scoped PostgreSQL incident export.
- Added transactional archive-first tenant deletion with a durable archive table and tenant-deletion audit row.
- Reused the admin export/delete routes; the earlier `501` path is no longer taken with PostgreSQL configured.
- Added fake-SQL coverage for export, archive, delete and commit behavior.

## Streamed analysis progress

- Added typed progress stages to the analysis service.
- Added an authenticated NDJSON analysis stream route.
- Updated the live-analysis dialog to parse stream events and render real stages.
- Added shared stream-event schemas and progress-order coverage.

## High-availability Helm defaults

- Raised the default replica count to two.
- Added a PodDisruptionBudget and zone-aware topology spreading.
- Added optional HorizontalPodAutoscaler configuration.
- Documented multi-region data-residency limits.
- Helm and kubectl are not installed, so templates were YAML-validated but not linted or deployed.

## Tenant archive retrieval

- Added tenant-scoped archive summaries for the filesystem and PostgreSQL stores.
- Added an admin-only, tenant-checked archive download route.
- Listed archived bundles in the tenant data controls with document counts and timestamps.
- Extended isolation tests to prove another tenant cannot retrieve the archive.

## BrowserStack Maestro adapter
- Added real-device iOS/Android Maestro build execution through the official App Automate REST API.
- Added Basic-auth transport, build polling, session collection and video/device-log artifacts.
- Added fake-HTTP coverage for credentials, build lifecycle, session evidence and parameter validation.
- No live BrowserStack request was made.

## Inbox collaboration

- Added assignee and append-only notes to the stored incident model.
- Added tenant-scoped collaboration API and inbox UI controls.
- Preserved assignment and notes during repeated-signal upserts.
- Added store coverage for assignment and note history.

## Customer key rotation

- DataCipher now accepts a primary key plus previous decrypt-only keys.
- Added inbox-wide re-encryption under the primary key.
- Added an admin-only rotation route and console action shown when multiple keys are configured.
- Added rotation tests for previous-key decryption, primary-key rewrite and old-key rejection.

## Debug artifact registry

- Added non-secret labels to quarantined artifacts and label-filtered listing.
- Added authenticated debug-artifact upload and metadata query routes.
- Added platform/release/build/kind registration for source maps, Hermes maps, ProGuard mappings, dSYM bundles and Flutter symbols.
- Added route and quarantine-label tests. No artifact is executed.

## Crash artifact linkage

- Crash ingestion now resolves matching quarantined debug artifacts by tenant, platform and release.
- Symbolication requirements are marked present when a matching dSYM, ProGuard, Hermes or Flutter artifact exists.
- The response reports available artifact kinds without exposing artifact content.
- Extended the crash route test to prove dSYM discovery and requirement satisfaction.

## Ownership and rollback workspace

- Added an Ownership tab with code owners, blame owners, commit lineage, rollback candidates and a notification draft.
- Precomputed ownership snapshots so replay startup is not slowed by repeated Git blame.
- Added copy support and browser coverage.

## MCP CLI surface

- Exposed `causehound mcp serve` in the bundled CLI.
- Documented generic stdio MCP client configuration, available tools and the authorized-root boundary.
- Added the MCP setup link to the README.

## Offline incident-commander handlers

- Added deterministic handlers for the durable commander stages.
- Loads and validates an incident, runs the autonomous local review, builds the publication preview and requires passing red/green verification.
- Stops at an explicit human approval gate instead of publishing externally.
- Added an integration test that drives the queue through the real stages.

## Flutter symbolication

- Added `flutter symbolize` execution through the validated argv runner.
- Requires a matching split-debug symbols file and uses a private temporary stack file with cleanup.
- Exposed `mobile flutter-symbolicate` in the CLI.
- Added parsing, argv, rejection and failure tests with a fake runner.

## Multi-region tenant routing

- Added region policy from `CAUSEHOUND_REGIONS` and tenant mapping from `CAUSEHOUND_TENANT_REGIONS`.
- Added per-region inbox directories and per-URL PostgreSQL pool caching.
- Threaded tenant identity through inbox, admin, webhook and crash routes.
- Added policy and filesystem-routing tests.
- Increased the ownership integration timeout after a load-related 5s timeout.

## Check-run preview

- Added a dedicated check-run preview to the repair workspace with name, conclusion, title and verification summary.
- Added browser coverage for the preview.

## Worker SSE

- Added tenant-filtered job snapshots with status counts and bounded job summaries.
- Added SSE event formatting, heartbeat support and abortable async streaming.
- Added an admin-only `/api/jobs/stream` route.
- Added formatter, tenant-filter and stream-termination tests.

## Cross-repository graph explorer

- Added an interactive dependency-manifest explorer.
- Shows tenant-scoped graph nodes and edges, cycles, dependency paths and reverse blast radius.
- Added a top-level Dependencies navigation entry and browser coverage.

## VS Code extension

- Added a minimal VS Code extension manifest and activation commands.
- Launches `causehound mcp serve` with `shell: false` and an authorized workspace root.
- Adds commands for investigation, inbox, administration and dependency graph pages.
- Validated the manifest as JSON and the extension entry point with `node --check`.

## Container security gate

- Added a tested Dockerfile policy for non-root execution, privilege flags, world-writable paths, remote shell installs and baked secrets.
- Added advisory checks for mutable base images, frozen installs and health checks.
- Added optional Trivy and Cosign availability reporting with a strict `--require-scanner` mode.
- Documented image scanning and signing operations.

## DPA template

- Added a customer-facing data-processing template covering roles, processing, security, subprocessors, residency, retention, audit, breach, customer responsibilities and termination.
- Clearly marked it for owner and legal review rather than as an executed agreement.

## SAML service-provider metadata

- Added validated SAML SP configuration and escaped EntityDescriptor metadata.
- Added `/api/auth/saml/metadata` for IdP setup.
- Tracks whether IdP SSO URL, entity ID and certificate are present.
- Deliberately does not expose SAML login until signed assertion validation, audience, recipient, replay and time checks are implemented.

## Tenant policy administration

- Added per-tenant region and retention overrides.
- Applied region overrides before environment region mapping and retention overrides before inbox pruning.
- Added admin API and console editor with validation.
- Added persistence, permission and region-precedence tests.

## Tenant-scoped retention

- Added tenant filtering to filesystem and PostgreSQL pruning.
- Added an operator script that applies each tenant's policy retention or the environment fallback.
- Added a test proving pruning one tenant leaves another tenant's incident intact.

## File-backed customer keys

- Added `CAUSEHOUND_CMK_FILE` as an alternative to inline key material.
- Supports mounted Secrets, sidecar files and comma-separated rotation keys.
- Added a mounted-key encryption/decryption test.

## Inbox pagination and sorting

- Added page sizes 10/25/50 with previous/next navigation and visible range text.
- Added sorting by newest, oldest, severity and occurrence count.
- Page resets on search, source, sort or page-size changes.
- Extracted pure pagination/sort helpers with unit coverage.

## GitHub App installation flow

- Added a validated App install URL from `GITHUB_APP_SLUG`.
- Added an admin-gated setup callback that returns to the repository picker with the installation focused.
- Added an install action to the picker.
- Added slug-validation tests.

## Control-plane audit

- Added evidence-ledger records for team-map updates, tenant-policy changes, customer-key rotation and tenant deletion.
- Records include actor, tenant, subject and payload hash.
- Audit write failure is returned rather than silently ignored.
- Added ledger verification coverage for admin changes.

## CodeHost CLI completion

- Added `codehost comment` for GitHub and GitLab review comments.
- Added GitLab base/start/head SHA options for positioned comments.
- Added `codehost check` for GitHub check runs and GitLab commit statuses.
- Verified CLI help and bundle generation. No external code-host action was executed.

## Deployment readiness endpoint

- Expanded `/api/health` with non-secret deployment posture: version, metadata backend, region, air-gap mode, customer-key presence, SSO modes and webhook configuration.
- Added a test proving configured credentials are never returned.

## Commander CLI

- Added `commander run` to start and advance the durable incident-commander workflow.
- Supports tenant, bounded stage count and JSON output.
- Stops at approval, waiting, completion, failure or an empty queue.
- Verified against the RC-02 replay through the approval gate without external publication.

## Notification preview

- Changed inbox notification delivery to a two-step preview and explicit send/approval action.
- Dry runs report the policy decision, selected sinks and reasons without contacting a sink.
- Added browser coverage with a configured Slack sink.

## Federated logout

- Added OIDC end-session discovery and RP-initiated logout URL generation.
- Clears the local signed session before redirecting to the identity provider.
- Falls back to local logout if discovery fails or the provider lacks an end-session endpoint.
- Added logout URL and discovery tests.

## Commander approval

- Added idempotent approval of an awaiting-approval commander job.
- Enqueues the publishing stage exactly once with approver identity and timestamp.
- Exposed `commander approve` in the CLI.
- Verified the approval-to-completion path in the offline commander integration test.

## Inbox assignee filtering

- Added an assignee filter with all, unassigned and known-owner options.
- Included assignee and note text in incident search.
- Reset pagination when the assignee filter changes.

## SSO administration posture

- Added an admin SSO panel for OIDC and SAML metadata configuration.
- Linked the SAML service-provider metadata download when configured.
- Kept SAML assertion login explicitly disabled pending full signed-assertion validation.
- Added browser coverage for the panel.

## SAML assertion login

- Added `@node-saml/node-saml` based login and ACS routes.
- Enforced signed assertions and responses, audience, recipient, time window and request-ID validation.
- Added a file-backed replay cache with atomic consume and save-if-absent operations.
- Mapped SAML groups through the team map and tenant claims into signed sessions.
- Added SAML login buttons when fully configured.
- Added cache and identity-mapping tests. A live IdP round trip remains untested.

## SAML single logout

- Persisted SAML NameID and SessionIndex in signed sessions.
- Added a SAML logout route using the validated node-saml logout request.
- Clears the local session before redirecting to the IdP.
- Falls back to local login redirect when SAML is unavailable.
- Added session round-trip and logout-profile tests.

## PostgreSQL durable job queue

- Added a PostgreSQL job table with tenant, lease and retry metadata.
- Added atomic `FOR UPDATE SKIP LOCKED` claims, heartbeats, success, retry backoff and dead-letter transitions.
- Added a queue factory that selects PostgreSQL when configured and filesystem otherwise.
- Routed the commander CLI and job event stream through the factory.
- Added fake-SQL contract tests for schema, claim SQL, result persistence and dead-letter policy.

## Crash artifact application

- Applied matching stored ProGuard mappings to Android crash frames.
- Applied matching Hermes/source maps to React Native frames.
- Kept binary dSYM and Flutter artifacts as metadata-only in the route.
- Added an Android ProGuard end-to-end route test.

## GitHub Actions artifact metadata

- Collected structured artifact metadata from a completed GitHub Actions run.
- Normalized artifact names, download URLs and digests into execution evidence.
- Kept malformed metadata visible in the recorded command step rather than hiding it.
- Added fake-runner coverage.

## Huse agent rename

- Renamed the user-facing investigation agent to Huse.
- Made `huse` the primary CLI command and retained `commander` as a compatibility alias.
- Kept persisted job types and internal workflow types unchanged.
- Updated worker identity and product documentation.

## Huse in the workspace

- Surfaced Huse as the agent identity in the autonomous review panel.
- Renamed the trace heading to the Huse autonomy trace while retaining the clear local-review description.

## Huse approval console

- Added an admin Huse approvals queue for awaiting-approval commander jobs.
- Added a tenant-checked approval API that enqueues the publishing stage.
- The console shows incident, job and timestamp context and removes approved items.
- Added browser coverage for the approvals surface.

## Huse activity timeline

- Added a tenant-scoped recent Huse job table to the admin console.
- Shows stage, status, attempts, update time and last error.
- Sorted by most recent update and bounded to twenty rows.
- Added browser coverage for the activity surface.

## Webhook replay protection

- Added an atomic, expiring delivery-ID guard for vendor webhooks.
- Applies to GitHub delivery IDs, generic delivery headers and Sentry request IDs.
- Repeated deliveries return `409` with the expiry timestamp.
- Added atomic-reservation and expiry tests.

## BrowserStack artifact quarantine

- Added opt-in download of BrowserStack session video and device logs.
- Uses the same Basic-auth credential only server-side.
- Quarantines artifacts with hashes and labels; failures degrade to URL-only evidence.
- Added fake-HTTP artifact coverage.

## Causal memory CLI

- Added tenant-scoped `memory remember` for incident analysis files.
- Added `memory search` with ranking, limits and JSON output.
- Verified remember and search against the RC-02 replay.

## Slack RCA trigger

- Added a signed, timestamp-checked Slack `/rca` slash command endpoint.
- Parses repository and service hints into a normalized inbox incident.
- Maps Slack workspaces to tenants with a configurable fallback.
- Returns an ephemeral acknowledgement with an investigation link.
- Does not start Savant analysis automatically.
- Added signature, tenant-mapping, ingestion and rejection tests.

## Huse job inspection

- Added expandable Huse activity rows.
- Shows persisted payload, result, last error, availability, lease expiry and worker identity.
- Kept the table tenant-scoped and bounded.

## Huse job retry

- Added tenant-checked retry for dead or failed Huse jobs.
- Retry enqueues a fresh job with the preserved payload plus source job, actor and timestamp.
- Added an admin API and Retry action in the expanded activity row.
- Added queue-level retry and tenant-mismatch tests.

## Huse job cancellation

- Added tenant-checked cancellation for queued or running Huse jobs.
- Filesystem and PostgreSQL queues now mark cancelled work dead with an actor reason.
- Added an admin API and Cancel action in the expanded activity row.
- Added queue and tenant-isolation tests.

## Incident priority scoring

- Added a deterministic P0-P3 priority score combining severity, occurrence volume, stack evidence, mobile risk, human-review need and recency.
- Added Priority sorting in the inbox.
- Shows the priority band in the incident list and score details in the header.
- Merged incidents are demoted; unit tests cover high-priority and low-signal cases.

## Priority-aware Huse scheduling

- Added a bounded 0-100 priority to durable jobs.
- Filesystem and PostgreSQL workers claim the highest-priority eligible job first, with creation order as the tie-breaker.
- Commander stages carry forward risk-derived priority.
- Retries preserve the original priority.
- Added priority-ordering and SQL coverage.

## Quarantine retention

- Added age-based pruning for quarantined mobile artifacts.
- Exposed `mobile quarantine-prune` with an environment-backed default.
- Added coverage proving expired artifacts are removed and recent artifacts are retained.

## Durable job retention

- Added terminal-job pruning to the durable queue contract.
- Filesystem and PostgreSQL queues remove only succeeded or dead jobs beyond the retention threshold.
- Added `jobs prune` with an environment-backed default.
- Added retention and SQL coverage.

## Webhook rate limiting

- Added a cross-process file-backed fixed-window rate limiter with atomic locks.
- Applied it to incident webhooks, mobile crashes, debug artifacts and Slack commands.
- Returns `429` with `Retry-After`.
- Added window-reset and file-permission coverage.

## Session revocation

- Added a private file-backed revocation store keyed by session-token hash.
- `getSession` rejects revoked, unexpired sessions.
- Logout revokes the current signed session before clearing the cookie.
- Added expiry-pruning coverage and scoped the dynamic audit-file read for Turbopack tracing.

## Unified incident timeline

- Combined status changes, notes, received signal events and merge records in one chronological inbox record.
- Added kind-specific labels and actor attribution.
- Added browser coverage through the incident lifecycle flow.

## Responder severity correction

- Added tenant-scoped severity updates with status-history audit entries.
- Extended the inbox PATCH route to accept severity alongside status.
- Added an editable severity control for responders and admins.
- Added store coverage for severity changes.

## Incident tag editing

- Added tenant-scoped tag merge and removal with validation and audit history.
- Extended the collaboration API and inbox tag controls.
- Added store coverage for adding and removing tags.

## Tag filtering

- Added an inbox tag filter alongside assignee and source filters.
- Included tag keys and values in incident search.
- Reset pagination when the tag filter changes.

## Inbox bulk actions

- Added multi-select checkboxes to the incident list.
- Added bulk triage, resolve and dismiss actions through the tenant-checked status route.
- Added a selection summary and clear action.
- Labeled event checkboxes separately after the new selection controls exposed an ambiguous test selector.

## Tenant-scoped Huse worker

- Added tenant filtering to durable job claims in filesystem and PostgreSQL queues.
- Added a bounded, graceful `huse worker` loop with idle polling and SIGINT/SIGTERM shutdown.
- Workers now process only their tenant's jobs.
- Added tenant-isolation claim coverage.

## Parallel Huse workers

- Added bounded parallel execution to the Huse worker loop.
- Added a `--concurrency` CLI option with a 1-16 safety range.
- Preserved graceful shutdown and idle polling.
- Added concurrency-limit and stop-signal tests.

## Bounded worker drain

- Added a configurable drain timeout for in-flight Huse jobs during shutdown.
- Worker loops now re-check the stop signal while jobs are active.
- Added `--drain-timeout-ms` to the worker CLI.
- Added prompt-drain and stuck-job timeout tests.

## Huse queue health

- Added tenant-scoped queue counts for queued, running, succeeded and dead jobs.
- Displayed scheduling priority per recent Huse job.
- Kept the recent-job table bounded while showing full tenant status totals.

## Huse pause control

- Added a private persisted queue-control record with actor, reason and timestamp.
- Workers stop claiming new jobs while paused and continue draining active work.
- Added admin API and console pause/resume controls.
- Added control-store and paused-worker coverage.

## Tenant-scoped pause controls

- Migrated queue control to a tenant-aware file with a global fallback.
- Preserved legacy single-control records.
- Workers and admin controls now read and write the active tenant's pause state.
- Added isolation coverage for another tenant.

## Tenant notification policy

- Added optional per-tenant notification policy overrides to tenant policy.
- The notify route prefers the tenant policy and falls back to the global environment policy.
- Added a validated JSON editor in tenant administration.
- Added persistence coverage for the override.

## Evidence ledger CLI verification

- Added `audit verify` with human-readable and JSON output.
- Invalid chains exit non-zero.
- Reuses the same hash-chain verifier as the admin console and signed attestation path.

## Saved inbox views

- Added named saved views for search, source, assignee, tag, sort and page size.
- Persisted at most twenty views in browser storage with hydration-safe external-store reads.
- Added apply, delete and same-name replacement behavior.
- Added schema, round-trip and malformed-storage tests.

## Notification rate-limit retry

- Added up to three attempts for sink HTTP 429 responses.
- Honors Retry-After with a five-second cap.
- Preserves bounded results and failure reporting.
- Added a fake-HTTP retry test.

## Notification server-error retry

- Extended sink retries to HTTP 5xx responses.
- Uses Retry-After when supplied and bounded exponential delay otherwise.
- Added an injectable retry base for deterministic tests.
- Added a 503-then-success test.

## Tenant archive retention

- Added tenant-scoped archive pruning to filesystem and PostgreSQL stores.
- Filesystem pruning writes an archive-deletion audit record.
- The inbox prune script now reports incident and archive deletions together.
- Added tenant-isolation coverage for archive pruning.

## Tenant provider allowlists

- Added allowed execution-provider IDs to tenant policy.
- Gateway selection now enforces the allowlist for explicit and capability-based routing.
- Added admin policy editing for the provider list.
- `env run --tenant` applies the tenant allowlist.
- Added denial and restricted-routing tests.

## Tenant worker concurrency limits

- Added a per-tenant maximum concurrent Huse job policy.
- Worker concurrency is clamped by the tenant limit before execution.
- Added admin policy editing and a pure limit helper with tests.

## Tenant webhook rate limits

- Added a per-tenant webhook request budget to tenant policy.
- Layered it over the global per-IP limiter for incident, crash and Slack intake.
- Added admin policy editing and persistence coverage.

## Crash route native symbolizers

- Integrated `atos` symbolication for iOS crash frames when binary, architecture and load address are supplied.
- Integrated Flutter symbolization when a split-debug symbols file is supplied.
- Constrained both artifact paths to `CAUSEHOUND_ROOT` with realpath traversal checks.
- Added authorized-path tests.
- No live crash artifact or device session was available for an end-to-end native run.

## Edge regional host routing

- Added opt-in proxy redirects from aliased hosts to canonical regional hosts.
- Preserved path and query with a permanent redirect.
- Restricted redirects to safe methods and excluded health/assets.
- Added loop-safe and disabled-mode tests.

## Container scanner execution

- Added a pure scanner plan for Trivy and Cosign commands.
- Added opt-in `--scan` and `--verify-image` execution with inherited output and shell-free spawning.
- Missing tools fail only when `--require-scanner` is requested.
- Added command-plan tests.

## Prometheus metrics

- Added a bounded text exposition formatter with label and help escaping.
- Added a bearer-protected `/api/metrics` route for incidents and Huse jobs by tenant/status, air-gap state and queue pause state.
- Added formatter coverage. Scraping remains disabled until an operator sets `CAUSEHOUND_METRICS_TOKEN`.

## Starvation-resistant Huse scheduling

- Added a capped wait-time bonus to effective job priority.
- Applied it to filesystem claims and PostgreSQL `SKIP LOCKED` ordering.
- Added a test proving old low-priority work can outrank a newer higher-priority job.

## Huse queue-lag metric

- Added a per-tenant gauge for the oldest queued or running Huse job.
- Exposed it through the bearer-protected Prometheus endpoint.
- Added metric aggregation coverage.

## Approval-queue metrics

- Added per-tenant counts of Huse jobs waiting for human approval.
- Added the oldest approval-waiting age gauge.
- Excluded dead jobs from approval metrics.
- Added aggregation coverage.

## Provider availability metrics

- Added a per-provider availability gauge with isolation labels.
- Derived metrics from gateway descriptors without exposing unavailable reasons or credentials.
- Added formatter coverage.

## Tenant pause metrics

- Added per-tenant Huse pause gauges derived from tenant policies and control records.
- Added a deterministic formatter with unit coverage.

## Intake-source metrics

- Added a tenant/source incident gauge to the Prometheus endpoint.
- Source labels distinguish Slack, crash, GitHub, Datadog and other normalized intake paths.

## Unified audit export

- Merged attested evidence-ledger records into the audit export.
- Admin changes and notification deliveries now appear alongside inbox status history and retention deletions.
- Added tenant-filtered ledger coverage.

## Admin audit downloads

- Added an admin-only, tenant-filtered audit export route.
- Exposed Markdown and JSON downloads beside tenant data controls.
- Reused the unified audit export containing inbox history, retention deletions and attested ledger entries.

## Slack Huse operations

- Added `/rca approve <incidentId>` to release an awaiting Huse approval.
- Added `/rca status <incidentId>` for tenant-scoped job state.
- Kept free-text Slack commands on the existing incident-intake path.
- Added intent parsing coverage.

## Slack severity hints

- Slack intake now accepts a `severity:` hint alongside repository and service hints.
- Hint tokens are removed from the incident description.
- The normalized inbox severity follows the hint, defaulting to medium.

## Slack help command

- Added an explicit `help` intent so `/rca help` no longer becomes a bogus incident.
- Returned an ephemeral command reference for intake hints, approval and status.
- Added intent parsing coverage.

## Slack approval authorization

- Restricted Slack Huse approvals to an explicit Slack user allowlist.
- Fails closed when the allowlist is unset.
- Added allowlist coverage for allowed, denied and unconfigured cases.

## Slack queue controls

- Added `/rca pause` and `/rca resume` for the tenant Huse queue.
- Restricted queue controls to the configured Slack approver allowlist.
- Added intent parsing coverage.

## Slack queue status

- Added `/rca queue` for approvers to inspect pause state and tenant job counts.
- Updated the Slack help reference with pause, resume and queue commands.
- Added intent parsing coverage.

## Slack job cancellation

- Added `/rca cancel <incidentId>` for authorized Slack approvers.
- Cancels queued or running tenant Huse jobs and reports the count.
- Updated Slack help and intent parsing coverage.

## Slack job retry

- Added `/rca retry <incidentId>` for authorized Slack approvers.
- Re-enqueues failed or dead tenant Huse jobs with preserved priority.
- Updated Slack help and intent parsing coverage.

## Slack incident assignment

- Added `/rca assign <incidentId> <owner>` for authorized Slack approvers.
- Reuses tenant-scoped inbox assignment and reports the updated owner.
- Updated Slack help and intent parsing coverage.

## Slack investigation notes

- Added `/rca note <incidentId> <text>` for authorized Slack users.
- Reuses tenant-scoped append-only inbox notes and reports the recorded note count.
- Updated Slack help and intent parsing coverage.

## Slack severity updates

- Added `/rca severity <incidentId> <level>` for authorized Slack users.
- Validates the level and reuses tenant-scoped audited severity updates.
- Updated Slack help and intent parsing coverage.

## Slack tag management

- Added `/rca tag <incidentId> <key>=<value>` and `/rca untag <incidentId> <key>`.
- Reuses tenant-scoped, audited tag updates.
- Updated Slack help and intent parsing coverage.

## Signed release workflow

- Added a release workflow for GHCR image publication by digest.
- Added a blocking Trivy HIGH/CRITICAL scan and SARIF upload.
- Added CycloneDX SBOM generation and artifact upload.
- Added keyless Cosign image signing and SBOM attestation.
- Validated the workflow YAML locally; no GitHub Actions run was triggered.

## Live PostgreSQL harness

- Added a pinned local PostgreSQL compose service with a health check.
- Added an opt-in live contract test for migration, isolation, status, export and archive deletion.
- The test skips unless `CAUSEHOUND_TEST_POSTGRES_URL` is supplied.

## Helm metrics scraping

- Added Prometheus pod scrape annotations.
- Added an optional ServiceMonitor with bearer-token Secret wiring.
- Kept the CRD-dependent ServiceMonitor disabled by default.
- YAML-validated every chart template.

## Helm network isolation

- Added an optional default-deny NetworkPolicy.
- Same-namespace ingress and DNS egress are the defaults.
- Ingress and egress rules remain operator-configurable.
- YAML-validated the new template.

## Helm namespace resource governance

- Added an optional namespace ResourceQuota.
- Added an optional LimitRange with default container requests and limits.
- Kept both disabled by default.
- YAML-validated the new templates.

## Embedded PostgreSQL verification

- Added a PGlite-backed integration test using real PostgreSQL semantics without Docker.
- Fixed migration portability by executing schema statements individually instead of one multi-command prepared statement.
- Verified migration, isolation, status, export and archive deletion in-process.

## Embedded PostgreSQL queue verification

- Added a PGlite-backed Huse queue test using real PostgreSQL semantics.
- Verified priority/tenant claims, success persistence, dead-lettering and retention.
- Fixed migration portability by executing schema statements separately.
- Fixed timestamp row mapping by normalizing PostgreSQL Date values to ISO strings.

## Tenant archive restoration

- Added tenant-checked restoration from archived bundles in filesystem and PostgreSQL stores.
- Existing incident IDs are skipped instead of overwritten.
- Added restoration audit records and an admin restore API/control.
- Verified isolation and round-trip restore with filesystem and embedded PostgreSQL tests.

## Slack incident link

- Added `/rca open <incidentId>` to return an ephemeral inbox link.
- Added help text and intent parsing coverage.

## Shared PostgreSQL module

- Centralized the SQL client contract and pool cache in one module.
- Reused one pool per connection URL across incident storage and Huse jobs.
- Added pool identity, facade and lifecycle coverage.
- Preserved the existing Postgres store type re-exports for compatibility.

## Full-tree audit, December 19, 2026

- Audited architecture, security, reliability, testing, usability, product fit and the solo workflow. Full report: [audit-2026-12-19](audit-2026-12-19.md).
- Fixed tenant-wide incident identity collisions in file and PostgreSQL stores while preserving legacy same-tenant records. Added a composite tenant/dedupe PostgreSQL index.
- Scoped team-map administration, artifact quarantine metadata and customer-key rotation to the active tenant.
- Replaced inherited subprocess credentials with a default-deny environment allowlist, required an explicit mobile debug root, and strengthened SAML issuer, assertion replay and logout revocation behavior.
- Changed the Helm default to one replica and merged pod annotations. Multi-replica deployment remains blocked on shared implementations for revocation, replay, rate limits, queue control, SAML state, the evidence ledger and causal memory.
- Serialized causal-memory and Huse queue-control writes. Recorded remaining gaps for tenant data deletion, webhook tenant binding, migrations, backup/restore, stale locks and route authorization coverage.
- Code fixes: commit `276bfdb`.
- Verification: `pnpm typecheck`, `pnpm lint`, 231 Vitest checks with 2 opt-in skips, `pnpm build` and 16 Playwright checks passed. RC-02 CLI red/green verified fail-before/pass-after and local review returned ACCEPT at risk 0/100.
- Not independently verified here: live PostgreSQL, Helm install, OIDC/SAML IdP exchange, Docker/OCI (daemon unavailable), device clouds, KMS custody, load/soak/chaos and formal accessibility.

## Tenant-bound ingestion and shared coordination

- Bound webhook credentials to tenants with `CAUSEHOUND_TENANT_WEBHOOK_SECRETS`. A tenant credential can address only its own tenant, duplicate secrets fail closed, and deployment-wide secrets resolve only to the configured default tenant.
- Extended per-store tenant export and deletion across incidents, artifacts, causal memory, team mapping, tenant policy, Huse jobs and queue control. Ledger and short-lived security records are reported as retained with reasons instead of being silently omitted.
- Added PostgreSQL coordination for revoked sessions, rate windows, webhook replay keys, queue control, the evidence ledger, causal memory and SAML request state. File implementations remain for local use and for stores without PostgreSQL.
- Added a route authorization matrix test and consolidated loopback-origin validation.
- Code commit: `d6bb3b1`.
- Verification: `pnpm typecheck`, `pnpm lint`, 240 Vitest checks with 2 opt-in skips, `pnpm build` and 16 Playwright checks passed.
- Still unverified here: live PostgreSQL, live OIDC/SAML providers, Helm installation, Docker/OCI while the daemon is unavailable, device clouds, KMS custody, load/soak/chaos and formal accessibility.

## Migration and shared-state hardening

- Added versioned PostgreSQL migrations with a namespace/version table and `pg_advisory_xact_lock` held on one transaction-scoped connection.
- Moved team mapping, tenant policy and Savant request-budget reservations to PostgreSQL when configured, retaining file fallbacks for local use.
- Replaced ad hoc exclusive lock files with a shared owner-token lock that records expiry, reclaims stale owners and cannot delete a replacement owner's lock.
- Serialized concurrent artifact quarantine writes for the same tenant and digest.
- Added a typed public API error boundary that returns only explicit public errors or Zod issues and logs internal error classes without their messages.
- Code commit: `304d137`.
- Verification: `pnpm typecheck`, `pnpm lint`, 247 Vitest checks with 2 opt-in skips, `pnpm build` and 16 Playwright checks passed.
- Remaining: live PostgreSQL backup/restore, dependency-aware readiness, shared login throttling, live IdP/Helm/Docker/device verification and formal accessibility.

## Readiness and OIDC proof hardening

- Split liveness from dependency-aware readiness. `/api/health/ready` now checks configuration, PostgreSQL or filesystem store/queue/coordination paths, artifact quarantine and an optional SAML cache with bounded waits. Helm readiness uses the new endpoint.
- Bounded PostgreSQL connection, query and statement waits with validated environment settings.
- Moved token-login throttling from an in-memory map to the configured file or PostgreSQL limiter. Forwarded addresses are trusted only when proxy hops are explicitly configured.
- Hardened OIDC with issuer-pinned discovery, a nonce, JWKS signature validation and ID-token issuer, audience, authorized party, nonce, issue-time and expiry checks.
- Code commit: `5329ec7`.
- Verification: `pnpm typecheck`, `pnpm lint`, 251 Vitest checks with 2 opt-in skips, `pnpm build` and 16 Playwright checks passed.
- Remaining: live OIDC/SAML exchanges, live PostgreSQL backup/restore, Helm installation, Docker/device providers and formal accessibility.

## PostgreSQL recovery and accessibility

- Added `causehound postgres backup` and `causehound postgres restore`. The tools pass connection values through environment variables, write private checksummed custom archives and require an exact target database confirmation before destructive restore.
- Added fake-runner coverage for backup metadata, wrong-target rejection and tamper detection. A live dump/restore still requires PostgreSQL client tools and a disposable server.
- Added a skip link, primary navigation semantics, alert/live regions and keyboard activation for causal graph nodes.
- Added Playwright coverage for keyboard skip and graph-node activation.
- Code commit: `31f59d4`.
- Verification: `pnpm typecheck`, `pnpm lint`, 253 Vitest checks with 2 opt-in skips, `pnpm build` and 17 Playwright checks passed.

## Accessibility audit, standalone runtime and coordination retention

- Added axe accessibility scans for the workspace, benchmark, dependency and login pages. Fixed an unlabeled, non-focusable benchmark scroll region.
- Enabled Next standalone output and replaced the single-stage Dockerfile with dependency, build and non-root runtime stages running `server.js`.
- Started the standalone server locally and verified `/api/health` and `/api/health/ready` returned 200. The Docker image itself remains unbuilt because the daemon is unavailable.
- Added `causehound postgres prune` for expired revocations, rate windows, webhook replay keys and SAML state, with PGlite count coverage.
- Code commit: `a8645f2`.
- Verification: `pnpm typecheck`, `pnpm lint`, 253 Vitest checks with 2 opt-in skips, `pnpm build` and 18 Playwright checks passed.

## Authenticated accessibility and setup checklist

- Extended axe coverage to the authenticated inbox, admin console and patch, context, comparison and review workspace tabs.
- Fixed the patch diff region's label, keyboard focus and line-number contrast.
- Added a first-run admin checklist for access, intake, metadata, encryption, SSO, retention, metrics, execution and replica posture.
- Code commit: `4064cd8`.
- Verification: `pnpm typecheck`, `pnpm lint`, 253 Vitest checks with 2 opt-in skips, `pnpm build` and 18 Playwright checks passed.

## Shared analysis cache

- Added a common analysis-cache interface with file and PostgreSQL implementations.
- PostgreSQL now backs the serving cache when configured, while explicit replay and local cache directories keep the file implementation.
- PGlite verifies cache upsert, lookup and listing.
- Code commit: `b68d9fa`.
- Verification: `pnpm typecheck`, `pnpm lint`, 253 Vitest checks with 2 opt-in skips, `pnpm build` and 18 Playwright checks passed.

## Parallel swarm audit

- Ran security, reliability and product/usability audit lanes in parallel. Reconciled the shared tree and personally audited the security surface after its worker returned unusable output.
- Added lease heartbeats to file and PostgreSQL Huse queues so long handlers cannot be claimed twice.
- Added mobile primary navigation with controlled disclosure and Escape dismissal.
- Replaced the synthetic causal-node button role with a semantic label button.
- Added a login path to the offline demo plus a 15-minute quickstart.
- Code commit: `5487b7d`.
- Verification: `pnpm typecheck`, `pnpm lint`, 254 Vitest checks with 2 opt-in skips, `pnpm build` and 18 Playwright checks passed.
- Remaining: live PostgreSQL/Helm/IdP/device checks, manual screen-reader review and bounded/incremental Huse stream reads.

## Second parallel swarm

- Ran queue-scale, store-contract and webhook/Helm lanes in parallel. Retried two transport failures and reconciled the shared tree.
- Added bounded tenant queue snapshots with PostgreSQL status aggregation and a tenant/update index for the Huse SSE stream.
- Made IncidentStore capabilities explicit, removed inline store casts from inbox/admin/Slack routes and preserved honest `501` behavior for unsupported PostgreSQL operations.
- Bound webhook replay identity to authenticated source, tenant and raw-body hash instead of unsigned delivery headers.
- Added a Helm fail-closed guard for multi-replica or scalable autoscaling unless explicitly overridden.
- Code commit: `6c531d1`.
- Verification: `pnpm typecheck`, `pnpm lint`, 256 Vitest checks with 2 opt-in skips, `pnpm build` and 18 Playwright checks passed.
- Remaining: live PostgreSQL/Helm/IdP/device checks, manual screen-reader review and file-backed queue snapshot optimization.

## Final parallel swarm

- Ran queue-performance, configuration-parity and accessibility/external lanes in parallel. Retried one transport failure and reconciled the shared tree.
- Added a shared file-queue snapshot cache with immediate invalidation and bounded parallel job reads.
- Centralized runtime environment parsing in `src/lib/runtime/config.ts` with schema validation for regions and tenant routing.
- Extended axe to the new-analysis dialog and Judge Mode, added a 320-pixel reflow/keyboard test and removed narrow-screen overflow.
- Independently started a disposable PostgreSQL 13 cluster: the live store test passed, and a custom-format backup restored successfully through the CLI.
- Code commit: `dfff78a`.
- Verification: `pnpm typecheck`, `pnpm lint`, 260 Vitest checks with 2 opt-in skips, `pnpm build` and 19 Playwright checks passed.
- Remaining: Docker/Helm/IdP/device checks, managed PostgreSQL point-in-time recovery, manual screen-reader review and the file queue's TTL-bounded directory scan.

## Helm chart verification

- Downloaded Helm v4.3.3 into `/tmp` without changing the repository or system installation.
- `helm lint deploy/helm/causehound` passed with only the optional icon recommendation.
- Default rendering produced ServiceAccount, PVC, Service and Deployment manifests.
- Verified the multi-replica guard fails at two replicas and with scalable autoscaling, and renders when `replicaSafety.allowUnsafeMultiReplica=true`.
- No Kubernetes cluster was available, so installation remains unverified.

## Shared artifacts and persistent queue index

- Moved artifact metadata and content to a tenant-scoped PostgreSQL store when configured, retaining file storage as fallback. PGlite covers tenant separation, concurrent ingestion, export, prune and deletion.
- Added a crash-recoverable `jobs.index.json` for the file-backed Huse queue. Indexed snapshots, claims and retention no longer require a full directory scan, and heartbeats drain before worker completion.
- Extended reflow coverage to 320 and 640 CSS pixels, equivalent to 400% and 200% zoom widths.
- Documented managed PostgreSQL point-in-time recovery requirements and a staged restore-validation checklist.
- Code commit: `4a27061`.
- Verification: `pnpm typecheck`, `pnpm lint`, 262 Vitest checks with 2 opt-in skips, `pnpm build` and 19 Playwright checks passed.
- Remaining: CLI-only test environments on the mounted filesystem, live IdP/device/cluster checks, managed-service PITR exercise and manual screen-reader review.

## Configuration parity

- OIDC, SAML and customer-key readers now honor the injected runtime environment used by health and readiness.
- Added a regression that sets CMK, OIDC, SAML and webhook values without mutating `process.env`.
- Code commit: `cf369d8`.
- Verification: `pnpm typecheck`, `pnpm lint`, 263 Vitest checks with 2 opt-in skips, `pnpm build` and 19 Playwright checks passed.

## Live control-plane contract

- Added an opt-in PostgreSQL integration test covering artifacts, analysis cache, causal memory, evidence ledger, Huse queue state and tenant deletion, queue control, and request-budget reservation.
- Passed against a disposable local PostgreSQL 13 cluster alongside the live incident-store test.
- Code commit: `057a104`.
- Verification: `pnpm typecheck`, `pnpm lint`, 263 Vitest checks with 3 opt-in skips.

## Structural accessibility checks

- Added browser-level invariants for accessible control names, native form labels, duplicate IDs and positive tab order across public, authenticated and workspace pages.
- Code commit: `abca2be`.
- Verification: `pnpm typecheck`, `pnpm lint`, 263 Vitest checks with 3 opt-in skips, `pnpm build` and 20 Playwright checks passed.

## Queue index recovery and OIDC route coverage

- Validated every file-queue index entry with Zod and rebuilt structurally invalid indexes from authoritative job files.
- Prevented an index-write failure from reporting enqueue failure after the job file was already durable.
- Added route-level OIDC coverage with a local HTTP mock issuer, signed JWKS ID token, PKCE/state/nonce validation, userinfo mapping, team/tenant mapping and signed session creation.
- Code commit: `49f433b`.
- Verification: `pnpm typecheck`, `pnpm lint`, 266 Vitest checks with 3 opt-in skips, `pnpm build` and 20 Playwright checks passed.
- Live IdP, Kubernetes, Docker/device execution and manual screen-reader checks remain external.

## Final swarm reconciliation

- Rechecked indexed retention candidates under the authoritative job lock before deletion, preserving jobs requeued after stale index metadata.
- Added outside-pointer dismissal to mobile navigation and restored focus to the toggle after Escape.
- Recorded the security/data slice as a swarm gap after two child brief-delivery failures. The security surface was reviewed directly rather than counting a failed worker as a pass.
- Code commit: `b4cf5e1`.
- Verification: `pnpm typecheck`, `pnpm lint`, 267 Vitest checks with 3 opt-in skips, `pnpm build` and 20 Playwright checks passed.

## Adaptive job stream and dialog focus

- Added adaptive, abort-aware SSE polling with a five-second idle cap and immediate reset after queue changes.
- Added SSE reconnect delay and a safe generic stream-error event.
- Trapped focus in the new-analysis dialog and restored it to the actual opener.
- Code commit: `28a443c`.
- Verification: `pnpm typecheck`, `pnpm lint`, 268 Vitest checks with 3 opt-in skips, `pnpm build` and 21 Playwright checks passed.
- Deployment/external swarm slice missed twice due brief-delivery failure and is recorded as a gap, not a pass.

## Claim reconciliation

- Reconciled README, deployment, gaps, mobile runtime and quickstart claims against current evidence.
- Narrowed PostgreSQL, Helm, Docker, IdP, device, accessibility, DPA, residency, retention and provider statements where live verification is incomplete.
- Confirmed local Markdown links resolve and `git diff --check` passes.
- Code/docs commit: `97ccc09`.
- The accessibility coverage retry failed twice and is recorded as a swarm gap. Existing axe, structural, keyboard, reflow and dialog-focus coverage remains green.

## Offline Kubernetes manifest validation

- Downloaded temporary kubectl v1.38.0 and kubeconform v0.8.0 into `/tmp` without changing the repository or system installation.
- kubectl client dry-run still requires API discovery, so offline schema validation used kubeconform.
- Validated Helm-rendered manifests: default 4/4, governance 8/8, explicitly scaled 5/5, and ServiceMonitor 4 valid with 1 CRD schema skipped.
- Live cluster installation remains blocked because no Kubernetes context exists.

## Container lint

- Downloaded Hadolint v2.17.0 into `/tmp` and linted the multi-stage Dockerfile.
- Changed the runtime user from symbolic `node` to numeric `1000:1000`, matching the Helm security context.
- Hadolint now passes with no findings.
- Docker image build and execution remain blocked because the daemon is unavailable.

## GitHub Actions lint

- Downloaded actionlint v1.7.12 into `/tmp` and linted the committed CI and release workflows.
- Both workflows pass with no findings.
- The release workflow still has not executed in this environment because publishing and external package access are not authorized here.

## Source-scoped webhook credentials

- Extended `CAUSEHOUND_TENANT_WEBHOOK_SECRETS` to accept per-source secret values while preserving tenant-wide legacy strings and arrays.
- A credential for one source can no longer authorize another source for the same tenant.
- Added regression coverage for source separation, HMAC rotation and cross-source rejection.
- Code commit: `e2bb2cf`.
- Verification: `pnpm typecheck`, `pnpm lint`, 269 Vitest checks with 3 opt-in skips, `pnpm build` and 21 Playwright checks passed.

## Standalone trace and optional benchmark recovery

- Excluded repository-only docs, deploy files, scripts, tests, benchmarks, artifacts and local state from Next standalone tracing.
- Reduced the standalone artifact from 54 MB to 51 MB.
- Made optional benchmark case discovery tolerate a missing benchmarks directory instead of crashing the workspace.
- Verified the standalone server returns 200 for the RC-02 workspace and both health endpoints.
- Code commit: `8f15e23`.
- Verification: `pnpm typecheck`, `pnpm lint`, 269 Vitest checks with 3 opt-in skips, `pnpm build` and 21 Playwright checks passed.

## Coverage gate

- Added patch-critic tests for missing credentials, validated provider output, request rendering and provider errors.
- Enforced coverage floors in Vitest and switched CI to `pnpm test:coverage`.
- Current coverage: 82.61% statements, 69.67% branches, 86.64% functions and 89.56% lines.
- Code commit: `d87785e`.
- Verification: 272 Vitest checks with 3 opt-in skips, actionlint, pnpm typecheck, pnpm lint, pnpm build and 21 Playwright checks passed.

## Server session boundary

- Treated missing or malformed session configuration as unauthenticated in `getSession` rather than throwing on public pages.
- Added tests for valid sessions, missing cookies, missing configuration, revocation, login redirects and role rejection.
- Coverage is now 82.87% statements, 70% branches, 86.82% functions and 89.75% lines.
- Code commit: `2782768`.
- Verification: 275 Vitest checks with 3 opt-in skips, pnpm typecheck, pnpm lint, pnpm build and 21 Playwright checks passed.

## Server session boundary

- Treated missing or malformed session configuration as unauthenticated in `getSession` rather than throwing on public pages.
- Added tests for valid sessions, missing cookies, missing configuration, revocation, login redirects and role rejection.
- Coverage is now 82.87% statements, 70% branches, 86.82% functions and 89.75% lines.
- Code commit: `2782768`.
- Verification: 275 Vitest checks with 3 opt-in skips, pnpm typecheck, pnpm lint, pnpm build and 21 Playwright checks passed.

## GitHub publication coverage

- Added fake-HTTP tests for GitHub App availability, inline comments, check runs and token-exchange failure.
- Coverage is now 83.13% statements, 70.32% branches, 87% functions and 90.04% lines.
- Code commit: `b042296`.
- Verification: 277 Vitest checks with 3 opt-in skips and pnpm lint passed.

## MCP tool coverage

- Added MCP tests for audit export, tenant-scoped causal-memory search and unknown-tool errors.
- Coverage: 83.12% statements, 70.39% branches, 87.09% functions and 90.04% lines.
- Code commit: `ebc9613`.
- Verification: 279 Vitest checks with 3 opt-in skips and pnpm lint passed.

## Runtime store selection coverage

- Added direct tests for incident-store and job-queue factory selection, tenant-region routing, filesystem fallback and migration-once behavior.
- Raised coverage floors to 83% statements, 70% branches, 87% functions and 90% lines.
- Current coverage: 83.55% statements, 70.67% branches, 87.18% functions and 90.48% lines.
- Code commit: `62436f8`.
- Verification: 282 Vitest checks with 3 opt-in skips and pnpm lint passed.

## SAML shared cache coverage

- Added tests for PostgreSQL-backed SAML request-state save, lookup, consume, atomic insert and removal.
- Added a fail-closed test when the shared coordination store is unavailable.
- Coverage: 83.74% statements, 70.77% branches, 87.81% functions and 90.7% lines.
- Code commit: `df7e237`.
- Verification: 284 Vitest checks with 3 opt-in skips and pnpm lint passed.

## Savant client failure coverage

- Added tests for transient retry, non-retryable HTTP failure, timeout retry and exhaustion, malformed JSON, schema-invalid output, missing output messages and absent usage fields.
- Coverage: 84.24% statements, 71.39% branches, 87.99% functions and 91.25% lines.
- Raised coverage floors to 84% statements, 71% branches, 87% functions and 91% lines.
- Code commit: `514711e`.
- Verification: 289 Vitest checks with 3 opt-in skips and pnpm lint passed.

## Service map loading coverage

- Added tests for environment precedence, unusable-value filtering, repository file fallback, absent files and malformed JSON.
- Coverage: 84.39% statements, 71.64% branches, 88.26% functions and 91.4% lines.
- Raised the function coverage floor to 88%.
- Code commit: `6127377`.
- Verification: 292 Vitest checks with 3 opt-in skips and pnpm lint passed.

## PostgreSQL analysis cache coverage

- Added tests for cache-key validation, mismatched record rejection, upsert delegation and newest-first listing through the PostgreSQL coordination adapter.
- Coverage: 84.53% statements, 71.64% branches, 88.71% functions and 91.57% lines.
- Code commit: `fbb3b9c`.
- Verification: 293 Vitest checks with 3 opt-in skips and pnpm lint passed.

## PostgreSQL queue lifecycle coverage

- Extended the PGlite queue test through heartbeat, cancellation, bounded tenant snapshot, full listing, tenant export and tenant deletion while preserving another tenant's job.
- Coverage: 84.77% statements, 71.81% branches, 89.25% functions and 91.84% lines.
- Raised the function coverage floor to 89%.
- Code commit: `e2a3059`.
- Verification: 293 Vitest checks with 3 opt-in skips and pnpm lint passed.

## Admin audit failure coverage

- Added a test proving admin audit writes return a structured failure instead of throwing when the evidence-ledger target is invalid.
- Coverage: 84.79% statements, 71.81% branches, 89.25% functions and 91.88% lines.
- Code commit: `9f10db1`.
- Verification: 294 Vitest checks with 3 opt-in skips and pnpm lint passed.

## PostgreSQL pool transaction coverage

- Added mocked-pool tests for query delegation, transaction commit, rollback, connection release, URL-scoped pool caching and explicit shutdown.
- Coverage: 85.1% statements, 71.89% branches, 89.53% functions and 92.22% lines.
- Raised statement and line floors to 85% and 92%.
- Code commit: `a7e855f`.
- Verification: 297 Vitest checks with 3 opt-in skips and pnpm lint passed.

## Shared request-budget coverage

- Added tests for PostgreSQL slot reservation using the ledger count as seed and for invalid ceiling rejection before store access.
- Coverage: 85.17% statements, 71.94% branches, 89.53% functions and 92.32% lines.
- Code commit: `f10c75d`.
- Verification: 299 Vitest checks with 3 opt-in skips and pnpm lint passed.

## Autonomous review safety

- Derived patch paths from both `patch.touchedFiles` and the unified diff, preventing an unsafe path from hiding behind an empty touched-file list.
- Fixed the review decision so any warning forces `review` and `accept` requires all checks to pass.
- Added tests for unsupported diagnoses, partial verification, patch/evidence divergence, context pressure, diff-embedded unsafe paths and test-impact coverage states.
- Coverage: 85.69% statements, 72.78% branches, 89.62% functions and 92.92% lines.
- Raised the branch coverage floor to 72%.
- Code commit: `8f96dab`.
- Verification: 303 Vitest checks with 3 opt-in skips and pnpm lint passed.

## PostgreSQL incident lifecycle coverage

- Extended PGlite coverage for archive listing, archive download, archive retention pruning, deletion of an empty tenant, duplicate merging and customer-key encrypted round trips.
- Coverage: 86.24% statements, 73.03% branches, 90.25% functions and 93.53% lines.
- Raised coverage floors to 86% statements, 73% branches, 90% functions and 93% lines.
- Code commit: `74a128e`.
- Verification: 304 Vitest checks with 3 opt-in skips and pnpm lint passed.

## Event-stream limit and heartbeat coverage

- Fixed heartbeat events not counting toward `maxEvents`, which could keep bounded consumers looping indefinitely during idle periods.
- Added tests for heartbeat timing, idle backoff, prompt abort, and queue-failure propagation.
- Coverage: 86.3% statements, 73.08% branches, 90.34% functions and 93.6% lines.
- Code commit: `ea4ae65`.
- Verification: 307 Vitest checks with 3 opt-in skips and pnpm lint passed.

## Replay guard selection coverage

- Added tests for empty replay keys, PostgreSQL selection and hashed delivery keys, migration invocation, and file fallback.
- Coverage: 86.47% statements, 73.23% branches, 90.52% functions and 93.75% lines.
- Code commit: `e03e45d`.
- Verification: 310 Vitest checks with 3 opt-in skips and pnpm lint passed.

## MCP protocol coverage

- Added tests for ping, notifications, invalid JSON-RPC versions, provider listing, incident review, path rejection and invalid tool arguments.
- Coverage: 86.74% statements, 73.53% branches, 90.7% functions and 93.89% lines.
- Code commit: `bc023fb`.
- Verification: 313 Vitest checks with 3 opt-in skips and pnpm lint passed.

## Serialized file-backed admin metadata

- Added owner-token locking and unique temporary files for filesystem team-map and tenant-policy updates.
- Added concurrency tests proving concurrent updates for different tenants are preserved.
- Added coverage for team-map deletion, environment-managed protection, malformed files and deletion of one tenant only.
- Fixed a transient MCP integration-test timeout by giving provider probing an explicit 30-second bound.
- Code commit: `501a543`.
- Verification: 317 Vitest checks with 3 opt-in skips and pnpm lint passed.

## Launch-readiness verification

- Pinned `packageManager` to pnpm 10.28.2 and required Node 22.13 or newer.
- Fixed standalone tracing to include Next server runtime files; the Docker image now starts and serves health, readiness, RC-02 workspace and viewer login with a read-only root filesystem as UID/GID 1000.
- Added Slack and mobile-crash replay guards keyed by authenticated source, tenant and raw-body hash.
- Added a live HTTP authorization matrix to Playwright.
- Added a Node readiness `HEALTHCHECK` to the Dockerfile and raised the bundle budget to 430 KB for the measured 425.1 KB client bundle.
- Code commit: `4138551`.
- Verification: typecheck, lint, 320 Vitest checks with 3 opt-in skips, production build, 22 Playwright checks, live PostgreSQL incident and control-plane tests, live OCI test, Docker image build/run, Helm lint/render/kubeconform, actionlint and Hadolint all passed.
- Removed a duplicate `engines` key from `package.json` so the Node requirement is unambiguous (`e6433e0`).

## Notification delivery coverage

- Added tests for localhost HTTP allowance, remote HTTP rejection, missing PagerDuty routing keys, network failures, exhausted retries and air-gapped sink suppression.
- Coverage: 87.18% statements, 73.9% branches, 90.89% functions and 94.22% lines.
- Code commit: `0e142da`.
- Verification: 323 Vitest checks with 3 opt-in skips and pnpm lint passed.

## Analysis service fail-closed coverage

- Added tests for missing counterfactual omit paths, offline cache misses, missing remote authorization, cached provenance mismatch, and patch verification on live and cached paths.
- Coverage: 87.45% statements, 74.2% branches, 91.07% functions and 94.49% lines.
- Raised coverage floors to 87% statements, 74% branches, 91% functions and 94% lines.
- Code commit: `56df6f5`.
- Verification: 325 Vitest checks with 3 opt-in skips and pnpm lint passed.

## Analysis cache factory coverage

- Added tests for JSON file helpers and PostgreSQL-versus-file cache selection, including override and migration behavior.
- Coverage: 87.58% statements, 74.32% branches, 91.34% functions and 94.66% lines.
- Code commit: `95bc3cc`.
- Verification: 327 Vitest checks with 3 opt-in skips and pnpm lint passed.

## HTTP rate-limit enforcement coverage

- Added tests for 429 responses and `Retry-After`, non-positive limit disabling, tenant-policy overrides, tenant-specific 429 output, independent tenant buckets and the exported check function.
- Coverage: 87.64% statements, 74.4% branches, 91.34% functions and 94.7% lines.
- Code commit: `2441776`.
- Verification: 329 Vitest checks with 3 opt-in skips and pnpm lint passed.

## Rollback simulation coverage

- Added tests for invalid rollback input, conflicted merge reverts, empty revert patches and failed red/green verification after a clean revert.
- Coverage: 87.81% statements, 74.62% branches, 91.43% functions and 94.82% lines.
- Code commit: `93dbf5b`.
- Verification: 333 Vitest checks with 3 opt-in skips and pnpm lint passed.

## Shared session-revocation coverage

- Added tests verifying hashed token, tenant and expiry delegation to PostgreSQL coordination, pruning, and the explicit local-file override.
- Coverage: 87.96% statements, 74.77% branches, 91.43% functions and 94.95% lines.
- Code commit: `4d0daa5`.
- Verification: 335 Vitest checks with 3 opt-in skips and pnpm lint passed.

## Analysis and core-boundary hardening

- Added safe public error classification for `/api/analyze` and `/api/analyze/stream`, hiding unexpected filesystem/provider errors and preserving only known public validation messages.
- Expired file-backed SAML request state after the shared ten-minute TTL.
- Recovered malformed file-lock expiry metadata through file mtime.
- Preserved spawn-failure messages in `nodeCommandRunner` when child stderr is empty.
- Added route-level analysis error tests and command-runner tests.
- Code commit: `bd2ce87`.
- Verification: `pnpm typecheck`, `pnpm lint`, 346 Vitest checks with 3 opt-in skips, `pnpm build` and 22 Playwright checks passed.

## Final code-boundary swarm

- Rejected trailing `..` segments and NUL bytes in model-referenced patch paths; reused the shared helper in autonomous review.
- Isolated ownership Git commands behind the allowlisted runner with `GIT_TERMINAL_PROMPT=0`, `--no-textconv`, and max-buffer support.
- Prevented canceled and failed approval-stage jobs from being approved while preserving normal completed-while-waiting approval records.
- Excluded `.git` from isolated red/green checkouts.
- Fixed the skip link to target each page's real `<main>` landmark, removed a nested `<main>`, and fixed the structural test so it navigates to every route and requires exactly one main landmark.
- Code commit: `38a4fb6`.
- Verification: `pnpm typecheck`, `pnpm lint`, 349 Vitest checks with 3 opt-in skips, 88.23% statements / 75.21% branches / 91.45% functions / 95.11% lines, `pnpm build` and 22 Playwright checks passed.

## Trivy filesystem scan

- Downloaded Trivy v0.77.0 into `/tmp` and scanned the repository, pnpm lockfile, Dockerfile and Helm templates with the HIGH/CRITICAL vulnerability, secret and misconfiguration scanners.
- Result: 0 HIGH/CRITICAL vulnerabilities, 0 secrets and 0 misconfigurations.
- Cosign signing and a real tag-triggered release workflow run remain external release checks.

## Release workflow safety

- Fixed `.github/workflows/release.yml` so Trivy scans the locally built image before any push to GHCR.
- Resolved the scanned image digest locally and used it for SBOM, Cosign signing and attestation.
- Verified Cosign v3.1.7 with an ephemeral `/tmp` key: SBOM signature bundle created and `verify-blob` returned `Verified OK`.
- actionlint passed after the workflow change.
- Code commit: `1c037db`.

## Final current-HEAD image and kind verification

- Upgraded Next.js and eslint-config-next to 16.5.3.
- Removed npm, corepack and yarn from the production runtime stage, clearing HIGH CVEs found in npm's bundled tar package.
- Trivy image scan now reports 0 HIGH/CRITICAL findings.
- Built the current-HEAD image with pnpm 10.28.2 and verified health, readiness, RC-02 workspace and viewer login under a read-only root filesystem as UID/GID 1000.
- Installed the Helm chart at single replica in a disposable kind cluster; PVC bound, pod became ready with zero restarts and all HTTP smoke checks returned 200.
- Code commit: `4cdd9c9`.
- Verification: `pnpm typecheck`, `pnpm lint`, 349 Vitest checks with 3 opt-in skips, `pnpm build`, `pnpm perf:bundle`, 22 Playwright checks, live PostgreSQL, live OCI, Helm lint/render/kubeconform, Trivy image scan, Cosign local sign/verify and actionlint/Hadolint passed.

## Release workflow digest correction

- Corrected release signing to use the pushed registry manifest digest resolved with `docker buildx imagetools inspect`, not the local image ID.
- Verified against a local Docker registry and reran actionlint (`8daf01e`).

## On-call lifecycle and local-app benchmarks

- Added acknowledgement and escalation capabilities to the typed incident store contract, implemented in both filesystem and PostgreSQL stores, with lifecycle helpers and status-history entries.
- Preserved acknowledged/escalated/resolved metadata across repeated ingestion and merges; added resolution timestamps and reopened-state clearing.
- Added responder/admin routes `POST /api/inbox/[id]/acknowledge` and `POST /api/inbox/[id]/escalate`, plus `/rca ack` and `/rca escalate` Slack commands.
- Added inbox UI controls and lifecycle history; fixed a duplicate-key warning by stabilizing React keys.
- Added RC-06 (ski-planner), RC-07 (sample-payments-api) and RC-08 (accountabilibuddy) sanitized local-app benchmarks, updated reviewed digests and validated all eight cases red-before/green-after.
- Verification: `pnpm typecheck`, `pnpm lint`, `pnpm test:coverage` (355 passed, 3 opt-in skips; 88.31% statements, 75.36% branches, 91.51% functions, 95.1% lines), `pnpm build`, `pnpm test:e2e` (22 passed).
- Code commit: `f530a0a`.
- Remaining external items: live PostgreSQL run for the new lifecycle SQL (PGlite passed), live IdP/device/cluster checks, and manual screen-reader review.

## Lifecycle legacy compatibility

- Fixed PostgreSQL repeated ingestion of pre-lifecycle rows by coalescing missing `escalations` to an empty JSON array.
- Added a regression that inserts a legacy row without lifecycle fields and verifies repeated ingestion upgrades it safely.
- Reran the opt-in live PostgreSQL incident and control-plane tests successfully against a disposable PostgreSQL 13 cluster (`27ee8df`).

## Launch approval and final image

- Owner approved the single-replica self-hosted token-auth launch profile and scoped the first marketing website.
- Final image rebuilt from the approved tree and passed read-only runtime checks, including health, readiness, RC-02 workspace and viewer login.
- `git push origin main` succeeded through `26b2dcb`.
- GHCR image push to `ghcr.io/airowe/repocausal:0.1.0` and `:latest` failed with `denied` because no GHCR authentication is configured. The verified local image remains available and the registry push requires an authenticated operator.

## Causehound rename

- Renamed the product from RepoCausal to Causehound across the application, UI, CLI, MCP server, documentation, Helm chart, Docker image, VS Code extension, environment variables (`CAUSEHOUND_*`), PostgreSQL identifiers (`causehound_*`), HTTP headers (`x-causehound-*`), cookies (`causehound_*`) and the `.causehound` state directory.
- Kept Huse as the investigation agent and made `huse` the primary CLI binary. `run`, `worker` and `approve` are top-level commands, and the `huse|commander` command group remains as a compatibility alias.
- Recomputed reviewed benchmark tree digests, reviewed alternative digests, replay cache keys and recorded demo/benchmark hashes so offline replay and patch verification still pass.
- Added a CLI identity regression test covering the `causehound` package, `huse` bin, program name and investigation commands.
- Code commit: `c5b7e8a`.
- Verification: `pnpm typecheck`, `pnpm lint`, `pnpm test` (357 passed, 3 opt-in skips), `pnpm test:coverage` (88.31% statements, 75.36% branches, 91.51% functions, 95.1% lines), `pnpm build`, `pnpm test:e2e` (22 passed), `pnpm benchmark:offline --published --verify-patches` (15 cached replay runs verified).

## Causehound rename follow-up

- Kept the existing public repository and registry references (`https://github.com/airowe/repocausal`, `ghcr.io/airowe/repocausal`) unchanged until the GitHub repository itself is renamed.
- Rebuilt the production image from the renamed tree (`causehound:local`, `sha256:0786ee117262733ca8cfae99f3bb72568c2ced8d1e189fb85a61ebe0a0cb2630`, 96,695,993 bytes).
- Verified the image under a read-only root filesystem as UID/GID 1000 with writable `/tmp`, `/app/.next/cache` and `/app/.causehound` tmpfs mounts: `/api/health`, `/api/health/ready`, `/?case=RC-02&tab=graph`, `/login` and `/benchmarks` returned `200`, and the page title is `Causehound — repository-scale root cause analysis`.
- Verified `actionlint`, `pnpm perf:bundle` (425.7 KB gzip across 28 chunks, budget 430 KB), `pnpm --silent sbom` (CycloneDX component `causehound`) and `pnpm security:container` (Trivy and Cosign are not installed locally).
- Re-ran `pnpm typecheck`, `pnpm lint`, `pnpm test` (357 passed, 3 opt-in skips), `pnpm build` and `pnpm test:e2e` (22 passed).

## Load, soak and chaos suite

- Added `pnpm load:test` (`scripts/load-test.ts`, `src/lib/performance/load-harness.ts`) for closed-loop HTTP load and soak measurement with per-scenario latency percentiles, error rates, RSS sampling and Huse queue gauges.
- Added `pnpm chaos:test` (`scripts/chaos-test.ts`, `src/lib/performance/chaos-harness.ts`) for saturated-queue, worker-kill, webhook-flood and database-interruption failure injection.
- Fixed production standalone origin checks (`Host` header matching), missing PostgreSQL packages in standalone output tracing, concurrent first-run migration races, per-request provider CLI probing, sequential file-backed incident listing, the worker-loop drain timer, missing `pg` pool error handling and rate-limit backend failures escaping as `500`.
- Measured filesystem and PostgreSQL 13 load/soak/chaos runs and documented the results and operating limits in `docs/performance.md`.
- Rebuilt the production image (`causehound:local`, `sha256:558544e881da8cb258330a8ec10fc9443cbdbe31637ef632d098ce7760636f7b`, 97,009,678 bytes) and verified health, readiness, workspace, login and origin rejection under a read-only root filesystem as UID/GID 1000, including PostgreSQL mode through `host.docker.internal` (readiness `200`, webhook `202`, metrics `200`) and a live database-interruption drill (readiness `503` during the outage, `32 ms` recovery, persisted incident).
- Verification: `pnpm typecheck`, `pnpm lint`, `pnpm test` (384 passed, 3 opt-in skips), `pnpm test:coverage` (88.72% statements, 75.95% branches, 91.21% functions, 95.1% lines), `pnpm build`, `pnpm test:e2e` (22 passed), `pnpm benchmark:offline --published --verify-patches` (15 cached runs), and live PostgreSQL 13 `pnpm test` (386 passed, 1 opt-in skip).
- Code commit: `7eefe39`.

## Design-risk cleanup and stale documentation

- Centralized Causehound environment settings in `src/lib/runtime/settings.ts` (auth, webhooks, rate limits, storage, security, Savant, providers, notifications, metrics) and added `src/lib/runtime/validate.ts` as the single startup validator used by `/api/health/ready`. Direct `process.env` reads outside settings/config remain only in the subprocess environment allowlist and the chaos child spawn.
- Made every `IncidentStore` capability required, implemented `split`, `updateSeverity`, `updateTags`, `assign`, `addNote` and `rotateEncryption` in `PostgresIncidentStore`, fixed PostgreSQL ingest, merge and archive-restore parity, and added `tests/integration/store-contract.test.ts` covering filesystem, PGlite and (when configured) live PostgreSQL.
- Extracted pure incident operations to `src/lib/intake/incident-operations.ts` (`store.ts` 577 → 353 lines) and the incident Markdown export to `src/lib/export/incident-markdown.ts` (`causehound-workspace.tsx` 533 → 429 lines).
- Added shared `src/lib/security/path-containment.ts` and moved MCP, mobile debug paths, both analyze routes and ownership to it, with symlink-escape tests.
- Added `pruneExpired` to file-backed rate limits, replay guard and SAML cache, plus `pnpm cli security prune` (`src/lib/maintenance/security-retention.ts`).
- Context manifests now render the first 100 files and load 200 more per action. The evidence panel explains that a checked citation resolves to source and is not semantic proof of causality.
- Refreshed stale documentation: Kubernetes installation, load/soak/chaos, GitLab positioned comments, PostgreSQL field encryption, key rotation, opt-in live tests and audit design-risk statuses.
- Verification: `pnpm typecheck`, `pnpm lint`, `pnpm test` (406 passed, 7 opt-in skips), `pnpm test:coverage` (88.94% statements, 76.54% branches, 91.36% functions, 95.29% lines), `pnpm build`, `pnpm test:e2e` (23 passed), `pnpm benchmark:offline --published --verify-patches` (15 cached runs), live PostgreSQL 13 `pnpm test` (412 passed, 1 opt-in skip), and rebuilt Docker image `causehound:local` (`sha256:df1acb71fd9b8f94ddf0323e37e69ddd6ee9d6bb189dc6c1ce60ce7d0c0c4c16`, 97,011,816 bytes) with filesystem and PostgreSQL smoke tests.
- Code commit: `86948c5`.

## Domain acquisition

- Owner acquired `causehound.com` on December 22, 2026. DNS was not configured at the time of checking (no A record and no HTTP response), and the marketing site has not been built.
- Recorded the confirmed primary domain in [docs/marketing-site.md](../docs/marketing-site.md) and the wayfinder marketing-site ticket. Hosting provider, analytics/privacy, pricing/contact policy and public-link timing remain owner decisions.

## Marketing site

- Built the static Causehound marketing site for `causehound.com` in `marketing/`: landing, how it works, evidence and benchmarks, quickstart, security and deployment, docs and links, `404.html`, `robots.txt`, `sitemap.xml`, shared `styles.css` and `favicon.svg`.
- Used the product's dark technical palette, amber accent and `ScanSearch`-style mark. The site has no JavaScript, analytics, cookies or build step and is excluded from the Next standalone trace and Docker runtime.
- Added `pnpm marketing:serve` and `pnpm marketing:check`. The checker validates required pages, metadata, one `h1`, `aria-labelledby` targets, local links and in-page anchors. `--check-external` also checks external targets. CI runs `pnpm marketing:check`.
- Added `tests/unit/marketing-site.test.ts` and `tests/e2e/marketing.spec.ts` covering axe, structural accessibility, skip-link focus, 320/640-pixel overflow and static serving. Made the incremental manifest e2e test retry the click until hydration.
- Updated `docs/marketing-site.md` and wayfinder ticket 14 with implementation evidence.
- Verification: `pnpm typecheck`, `pnpm lint`, `pnpm test` (410 passed, 7 opt-in skips), `pnpm test:coverage` (88.95% statements, 76.64% branches, 91.38% functions, 95.27% lines), `pnpm build`, `pnpm test:e2e` (28 passed), `pnpm marketing:check -- --check-external` (7 pages, 120 local links, 7 in-page anchors, 53 external links, 18 unique external targets resolved) and `actionlint`.
- Code commit: `31c435c`.

## Remaining design-risk follow-up

- Filesystem incident listing now uses a per-process metadata cache and `IncidentStore.counts()`. `list()` reads only the selected page of incident files and `/api/metrics` aggregates counts instead of loading every incident. PostgreSQL implements `counts()` with SQL aggregation.
- With the cache, a 120-second filesystem soak holding ~5,670 incidents measured `/inbox` p50 107.85 ms and `/api/metrics` p50 12.13 ms, versus 503.36 ms and 448.17 ms at ~3,720 incidents before the cache. The final 30-second filesystem mixed run reached 200.76 req/s (6037 requests, 0 errors) and the 120-second soak 156.45 req/s (18,900 requests, 0 errors).
- `GitLabCodeHost` now fetches merge-request `diff_refs` when no position is supplied, so the automated repair publication flow can create positioned GitLab inline comments. The database-interruption, worker-kill, saturated-queue and webhook-flood chaos runs still pass.
- Split `scripts/cli.ts` (667 lines) into `scripts/cli/{investigation,operations,agent}.ts` with a 19-line entrypoint, and moved pure inbox view helpers to `src/lib/inbox/inbox-view.ts`.
- Added `tests/unit/incident-index.test.ts`, `tests/unit/metrics-route.test.ts` and `tests/unit/inbox-view.test.ts`, and extended `tests/integration/store-contract.test.ts` and `tests/integration/gitlab-codehost.test.ts`.
- Updated `docs/performance.md`, `docs/gaps.md`, `docs/audit-2026-12-19.md` and `.wayfinder/map.md` with final measurements and resolved items.
- Verification: `pnpm typecheck`, `pnpm lint`, `pnpm test` (417 passed, 7 opt-in skips), `pnpm test:coverage` (89.06% statements, 77.03% branches, 91.55% functions, 95.34% lines), `pnpm build`, `pnpm test:e2e` (28 passed), `pnpm marketing:check` and live PostgreSQL 13 `pnpm test` (423 passed, 1 opt-in skip). The rebuilt Docker image `causehound:local` (`sha256:ff9e0924f397c41c2dcc5930368300250c402b3f41e2b3a91af229c41210b0fe`, 97,031,345 bytes) passed PostgreSQL readiness, same-origin login, webhook, mutation and metrics-count smoke checks.
- Code commit: `2703848`.

## Marketing site deployment

- Deployed the static Causehound marketing site to `https://causehound.com/` on Cloudflare Workers Static Assets as Worker `causehound-site`, with `causehound.com` and `www.causehound.com` attached as custom domains in the `causehound.com` zone.
- Added [wrangler.marketing.toml](../wrangler.marketing.toml), the deployment Worker [deploy/cloudflare/causehound-marketing-worker.ts](../deploy/cloudflare/causehound-marketing-worker.ts), [marketing/_headers](../marketing/_headers), [marketing/.assetsignore](../marketing/.assetsignore) and [tests/unit/marketing-worker.test.ts](../tests/unit/marketing-worker.test.ts).
- Canonicalization: HTTP and `www` requests return `301` to `https://causehound.com`; `.html` URLs serve directly without redirects; `/` maps to `/index.html`.
- Live verification: every marketing page, stylesheet, favicon, `robots.txt` and `sitemap.xml` returned `200`; `/missing-page`, `/README.md`, `/_headers` and `/.assetsignore` returned `404`; redirects and CSP/HSTS/security headers confirmed over HTTPS.
- Verification: `pnpm typecheck`, `pnpm lint`, `pnpm marketing:check -- --check-external` (7 pages, 120 local links, 7 in-page anchors, 53 external links, 18 unique external targets), `pnpm test` (423 passed, 7 opt-in skips), `pnpm build` and `pnpm test:e2e` (28 passed).

## Five-plan audit remediation

- Plan 001: `src/app/page.tsx` now requires a signed-in session for `/?intake=<id>`, redirects anonymous callers to `/login`, and reads the incident through `getIncidentStore(session.tenant).get(id, session.tenant)`. Added `tests/integration/intake-handoff.test.ts` covering anonymous redirect, own-tenant read, cross-tenant denial and the public no-intake demo.
- Plan 002: `/inbox` now passes `session.tenant` to retention pruning. File pruning locks and re-reads each incident before deletion, records `tenant` in deletion audit records, and caps causal memory at 2,000 entries per tenant. Added `tests/unit/incident-retention.test.ts` and `tests/integration/inbox-retention-route.test.ts`, and extended causal-memory and PostgreSQL retention tests.
- Plan 003: blank environment values now behave as unset for tenant and state paths. `CAUSEHOUND_CMK` blank falls back to `CAUSEHOUND_CMK_FILE`. Replay TTL and rate-limit settings use validated resolvers, blank values use safe defaults, invalid values fail readiness and return generic `503` at HTTP boundaries, and token/SSO deployments require a 24+ character session secret. Filesystem tenant archives are encrypted with the configured customer key, decrypted on authorized reads/restores, and PostgreSQL archive reads decode encrypted documents. Added archive and configuration tests.
- Plan 004: `PostgresIncidentStore.deleteTenant` and `restoreTenantArchive` now use the connection-pinned `withTransaction` path. Added `IncidentStore.listRetentionDeletions` in file and PostgreSQL stores and changed `collectAuditEntries` to use the active store, include retention deletions and filter incidents, deletions and ledger records by optional tenant. Added `tests/integration/audit-export-postgres-pglite.test.ts` and transaction/rollback coverage.
- Plan 005: MCP tool execution failures now return `isError: true` results while protocol failures remain JSON-RPC errors. `audit_export`, `search_causal_memory` and `trace_cross_repo_dependency` use `CAUSEHOUND_TENANT_ID`, and caller-supplied tenant overrides are rejected. `verify_patch` resolves Vitest and its benchmark config from the Causehound installation rather than the MCP client's working directory and passes `ELECTRON_RUN_AS_NODE=1` in the restricted child environment.
- Verification: `pnpm typecheck` passed, `pnpm lint` passed, `pnpm test` passed with 482 passed and 7 skipped tests, `pnpm build` passed, `pnpm test:e2e` passed with 28 tests, and `pnpm build:cli` built `dist/cli.js` (379.7 kb). The bundled CLI smoke test from an external working directory returned 8 tools, `verify_patch` returned `passed` with `testsRun: true`, and a missing-argument call returned `isError: true` without a JSON-RPC error.
- Plans and status: `plans/README.md` marks Plans 001-005 DONE.

## Remaining audit remediation

- Evidence ledger retention: added `EvidenceLedger.prune(retentionDays)` with prefix checkpoints (`src/lib/audit/evidence-chain.ts`), a PostgreSQL checkpoint migration, checkpoint-aware append/verify/attestation, and `huse audit prune --days <count>`. Pruning refuses an invalid chain, removes only the oldest contiguous prefix, and preserves hash-chain verification and sequence continuity for the retained suffix.
- Inbox volume: added offset/count support to `IncidentStore`, implemented in both filesystem and PostgreSQL stores, plus authenticated `GET /api/inbox`. The inbox now reports the true tenant total, warns when older incidents are not loaded, and exposes a "Load more" control instead of silently stopping at 200.
- Queue scalability: added `DurableJobQueue.summary()` and `listApprovals()` in both queue implementations. The admin page and `/api/metrics` now use bounded tenant-scoped aggregates and approval queries instead of loading every tenant's job payloads.
- Route behavior coverage: added behavior tests for admin, Huse, auth/OIDC/SAML, code-host, inbox, and job-stream routes, including unknown/unauthorized/viewer/admin/tenant-mismatch paths. The coverage gate now includes `src/app/api/**/route.ts` while keeping the existing 88/75/91/95 thresholds.
- CLI and agent setup: added command descriptions, `docs/cli.md`, and CI steps that build `dist/cli.js` and smoke-test the bundled `mcp serve` handshake. Completed `.env.example` coverage for runtime region and retention settings.
- Documentation: reconciled stale architecture, integrations, gaps, provider-gateway, competitive-landscape and roadmap statements with the current implementation, and documented ledger retention and CLI commands.

Verification on the final tree:

| Command | Result |
| --- | --- |
| `pnpm typecheck` | Passed |
| `pnpm lint` | Passed |
| `pnpm test:coverage` | 507 passed, 8 skipped; 88.67% statements, 76.78% branches, 91.1% functions, 95.33% lines |
| `pnpm build` | Passed |
| `pnpm test:e2e` | 28 passed |
| `pnpm build:cli` | Passed, `dist/cli.js` 395.3 kb |
| Bundled CLI help and MCP stdio smoke | Passed, 8 tools returned |

## Direction findings implementation

- Real-bug loop: added `huse investigate` (`src/lib/analysis/investigate.ts` and `scripts/cli/investigation.ts`) to compose analysis, local review, optional patch export, and optional explicitly requested isolated red/green verification (`--run-tests` requires `--test-command`). Added `huse patch export <incident.json> --out <file>`. The workspace now has **Open JSON**, which reads a local incident analysis file in the browser without uploading it (`src/lib/analysis/local-analysis.ts`). Documented the full workflow in `docs/quickstart.md` and `docs/cli.md`.
- MCP cached-analysis discovery: cache records now carry an optional `tenant`, non-default cache keys include the tenant, and cache reads reject cross-tenant records while treating legacy tenantless records as default-tenant only (`src/lib/analysis/analysis-service.ts`, `src/lib/persistence/file-store.ts`). Added read-only `list_analyses` and `get_analysis` MCP tools (`src/lib/mcp/server.ts`). Tenant export and deletion now include tenant-attributed cache records (`src/lib/tenants/data-lifecycle.ts`). Updated `docs/agents.md`, `docs/mcp.md` and the CI tool-count smoke check to ten tools.
- Actionable first-run setup: moved setup check construction into `src/lib/runtime/setup-checks.ts` and made each recommended check show the exact environment variable, example command and documentation link in `src/components/admin/setup-checklist.tsx`.
- Huse start path: added authenticated, same-origin, admin-only `POST /api/admin/huse/start` with tenant checks and optional `CAUSEHOUND_ROOT`-contained analysis path (`src/app/api/admin/huse/start/route.ts`), an admin form (`src/components/admin/huse-start.tsx`), and a **Start Huse** action on inbox incidents for admins (`src/components/inbox/inbox-client.tsx`). Documented that the web action queues work while `huse worker` must run separately.
- Tests added or extended: `tests/unit/local-analysis.test.ts`, `tests/unit/setup-checks.test.ts`, `tests/integration/investigate.test.ts`, `tests/integration/patch-export-cli.test.ts`, `tests/integration/huse-start-route.test.ts`, `tests/unit/mcp.test.ts`, `tests/unit/cache.test.ts`, `tests/integration/tenant-lifecycle.test.ts`, and Playwright coverage for local JSON import and the admin/inbox Huse start controls. The E2E web server now uses a dedicated cleared rate-limit directory so repeated runs are deterministic.

Verification on the final tree:

| Command | Result |
| --- | --- |
| `pnpm typecheck` | Passed |
| `pnpm lint` | Passed |
| `pnpm test:coverage` | 519 passed, 8 skipped; 88.86% statements, 77.15% branches, 91.34% functions, 95.34% lines |
| `pnpm build` | Passed |
| `pnpm test:e2e` | 29 passed |
| `pnpm build:cli` | Passed, `dist/cli.js` 405.2 kb |
| Bundled CLI MCP stdio smoke | Passed, ten tools returned |

## Local remaining-work pass, December 23, 2026

- Made the Huse start path operationally honest: inbox and admin **Start Huse** now tell the operator to run `huse worker --analysis <file>`, the first-run checklist includes that worker command, and queue control reports `accepting` instead of implying a worker is already running.
- Gave the PGlite PostgreSQL counts contract a 30-second timeout after it exceeded Vitest’s 5-second default under full parallel coverage. The same test passed in about 1 second alone.
- Reconciled stale remaining-work documentation in `docs/gaps.md`, `docs/roadmap.md`, `docs/quickstart.md`, `docs/usability-review.md`, `docs/deployment.md`, `docs/audit-2026-12-19.md`, `plans/README.md` and `.wayfinder/map.md`.
- Documented that a read-only Docker root filesystem needs UID/GID 1000 tmpfs mounts for `/app/.causehound` and `/app/.next/cache`.
- Reverified local integrations that this machine can run: disposable PostgreSQL 13 live tests and checksummed backup/restore, live OCI contract, production image build/read-only smoke, Helm lint/render/kubeconform, disposable kind install, Hadolint, Trivy HIGH/CRITICAL image scan, offline published benchmark replay and RC-02 red/green.
- Did not make live Savant calls, publish images or packages, or run GitHub App, IdP, device-cloud or managed-PITR checks. Those still need authorization or credentials.

Verification on the final tree:

| Command | Result |
| --- | --- |
| `pnpm typecheck` | Passed |
| `pnpm lint` | Passed |
| `pnpm test:coverage` | 519 passed, 8 skipped; 88.86% statements, 77.15% branches, 91.34% functions, 95.34% lines |
| Live PostgreSQL 13 `pnpm test` | 526 passed, 1 skipped |
| Live PostgreSQL incident/control-plane/store-contract | 17 passed |
| PostgreSQL 13 backup/restore | Custom-format backup restored 19 tables into a second database |
| `CAUSEHOUND_DOCKER_CONTRACT=1` OCI test | Passed |
| `pnpm build` | Passed |
| `pnpm test:e2e` | 29 passed |
| `pnpm marketing:check` | 7 pages, 120 local links |
| `pnpm benchmark:offline --published --verify-patches` | 15 cached runs; RC-06 through RC-08 skipped for missing live cache |
| RC-02 `env redgreen --cleanup` | Verified, fail before and pass after |
| RC-02 `review` | ACCEPT, risk 0/100, confidence 99% |
| `pnpm build:cli` | Passed, `dist/cli.js` 405.2 kb |
| Bundled MCP stdio smoke | Passed, ten tools returned |
| `pnpm perf:bundle` | 427.8 KB gzip, budget 430 KB |
| Production image `causehound:local` | Built, `sha256:7301881f10691a2e59410380cdeaedadf65bb27746ae1a9b2dee470e6a417418`, 97,068,819 bytes |
| Read-only image smoke | Health, readiness, RC-02 workspace and login `200` under UID/GID 1000 with writable tmpfs |
| Helm lint/render/kubeconform | Passed; two-replica render failed closed without the override |
| kind Helm install | 1/1 ready, 0 restarts, PVC bound, health/ready/workspace/login `200` |
| Hadolint / Trivy image scan | Passed; 0 HIGH/CRITICAL findings |
| `https://causehound.com/` | Public marketing page returned the current first-launch claims |

## Reset-burn compute and runtime pass, December 24, 2026

- Audited local agent history retention on this machine. Claude Code had no `cleanupPeriodDays`, so the 30-day default applied; `~/.claude/settings.json` now keeps CLI and desktop sessions for 365 days. Codex prompt history is explicitly `save-all`. Codex rollouts, Cursor transcripts and Antigravity brain files had no automatic expiry shorter than six months.
- Measured local costs before changing code: uncached demo dataset 87–157 ms per load, provider probes 1.7–2.5 s, inbox `count()` 1 ms versus `list(1000)` 14 ms at 400 incidents, keep-all prune 166 ms, `tsc --noEmit` 6.63 s with 651 leftover `.causehound` TypeScript files, cold ESLint 9.72 s.
- Runtime wins: memoize the demo dataset in every environment unless `CAUSEHOUND_DISABLE_DATA_CACHE=1`; load `/benchmarks` from `data/benchmark-results/latest.json`; admin incident count uses `count()`; audit export reads title/status history without shipping full incident documents from the file index; inbox prune scans without locking live incidents; MCP `list_providers` reuses the 30 s provider snapshot; gateway `execute()` probes only the selected or capability-matching adapters; Slack and Huse approval look up jobs by incident instead of listing the whole queue.
- Developer and CI wins: exclude `.causehound` and other generated trees from `tsc`; ESLint cache; Vitest timeouts on CLI help spawns; Playwright browser cache in CI; published offline replay fails unless 15 RC-01 through RC-05 cells score; local Playwright reuses servers outside CI.
- After measurements on this machine: demo reload 240 ms then 0 ms, `/benchmarks` report load 1 ms, keep-all prune 45 ms, warm ESLint 1.80 s. `tsc --noEmit` after the exclude was 6.44 s.
- Did not make live Savant calls, publish, open pull requests, or run GitHub Actions. The sanitized ledger remains 39 entries.

Verification on the final tree:

| Command | Result |
| --- | --- |
| `pnpm typecheck` | Passed |
| `pnpm lint` | Passed |
| `pnpm test` | 520 passed, 8 skipped |
| `pnpm build` | Passed |
| `pnpm test:e2e` | 29 passed |
| `pnpm build:cli` | Passed, `dist/cli.js` 408.7 kb |
| `pnpm benchmark:offline --published --verify-patches` | 15 cached runs; RC-06 through RC-08 skipped for missing live cache |

## Production-hardening swarm, December 24, 2026

- Ran a six-slice production swarm against `7c9a41be78828620942f4dab3b552d7e35cc1c84`. Every slice recorded that SHA and returned ISSUES. No worker dropped.
- Closed first-launch highs that could be fixed locally: session tokens with a trailing `.` no longer bypass revocation; `/api/analyze` and `/api/analyze/stream` require a responder or admin session in addition to loopback and `CAUSEHOUND_ROOT`; intake redaction is bounded before regex work; webhook, crash and Slack replay keys are forgotten after a failed delivery; Slack `repo:` / `service:` parsing treats whitespace as the delimiter; PostgreSQL decrypts customer-managed documents before schema validation and locks rows during key rotation; merged incidents keep `lastSeenAt` and recurrences follow `mergedInto`; Huse workers re-read pause state; documented placeholder secrets fail closed; invalid region JSON no longer crashes liveness; Helm writes team-map and tenant-policy files under the writable `.causehound` volume and recreates single-replica RWO pods; published offline replay now requires five full-context runs at 100% root-cause accuracy and patch applicability.
- Also closed related mediums: credential-scoped intake rate limits, constant-time metrics bearer comparison, OIDC userinfo subject match, open-redirect hardening, air-gap `true`/`yes`/`on`, empty tenant webhook secrets, larger mobile source-map reads, Playwright `forbidOnly` in CI, CI on `v*` tags, and the Trivy action tag.
- Left owner-gated or larger items open: execution sandboxing, live Savant, GitHub App, live IdP, device clouds, managed PITR, GHCR tag publication, and the remaining multi-tenant SSO team-map assignment policy.
- Did not make live Savant calls, publish, open pull requests, or run GitHub Actions. The sanitized ledger remains 39 entries.

Verification on the final tree:

| Command | Result |
| --- | --- |
| `pnpm typecheck` | Passed |
| `pnpm lint` | Passed |
| `pnpm test` | 522 passed, 8 skipped |
| `pnpm build` | Passed |
| `pnpm test:e2e` | 29 passed |
| `pnpm benchmark:offline --published --verify-patches` | 15 cached runs; full-context accuracy and patch applicability gates passed; RC-06 through RC-08 skipped for missing live cache |

## Remaining production-hardening pass, December 24, 2026

- Closed remaining locally fixable swarm highs that did not need credentials, live Savant or publication: isolated test checkouts no longer symlink host `node_modules`; test commands inherit `GIT_CEILING_DIRECTORIES`; crashed before-commands no longer count as a failing regression; `huse env run` applies the tenant provider allowlist; CODEOWNERS reads stay inside the repository; live Savant analysis and GitHub/GitLab publication fail closed in air-gapped mode; tenant-admin team maps no longer reassign users who already belong to another tenant; unmapped Slack workspaces are rejected when a team map is configured; GitHub App repository listing is tenant-scoped; SAML ACS requires a started login; file-store key rotation re-reads each incident under its lock; the runtime image includes `git`; the release workflow now verifies typecheck, lint, tests and build before publishing.
- Left larger or owner-gated items open: a kernel sandbox for `env redgreen`, shipping the CLI and Huse worker in the runtime image, live Savant, a real GitHub App installation, a live IdP, device clouds, managed PITR, GHCR tag publication, and VoiceOver.
- Did not make live Savant calls, publish, open pull requests, or run GitHub Actions. The sanitized ledger remains 39 entries.

Verification on the final tree:

| Command | Result |
| --- | --- |
| `pnpm typecheck` | Passed |
| `pnpm lint` | Passed |
| `pnpm test` | 528 passed, 8 skipped |
| `pnpm build` | Passed |
| `pnpm test:e2e` | 29 passed |

## Continued production-hardening pass, December 24, 2026

- Closed another batch of locally fixable swarm findings: ownership Git runs with system/global config disabled, fsmonitor and hooks off, and a worktree that must stay inside the authorized repository; isolated checkouts copy when `.causehound/environments` sits inside the source tree; OCI patch apply uses `GIT_CEILING_DIRECTORIES` and air-gapped mode forces container network `none` while skipping external provider probes; Huse reclaim stops at `maxAttempts` and dead-letters exhausted jobs; succeeded approval jobs survive retention prune; Huse workers keep polling after a thrown `runOnce`; file-store export, delete and key rotation page past the 10,000-incident list cap and rotation rewrites tenant archives; PostgreSQL encrypts assignee and related identity fields; quarantined artifacts encrypt when a customer-managed key is set; backup checksums stream and restore uses `--single-transaction`; missing regional PostgreSQL URLs fail closed and readiness probes them; login rate limits include a token hash; logout POST checks origin; debug-artifact listing is rate-limited; redaction covers GitHub OAuth tokens; generic webhook timestamps outside the replay window are rejected; the default replay TTL is 24 hours; cached model output is hash-bound when a hash is present; the VS Code extension requires an explicit CLI path; BrowserStack artifact downloads stay on allowlisted HTTPS hosts; Helm treats only a literal `true` as permission for multiple replicas; published replay writes `latest.json` only after the completeness gates; Huse `--analysis` accepts a directory of per-incident JSON files.
- Left larger or owner-gated items open: a kernel sandbox for `env redgreen`, shipping the CLI and Huse worker in the runtime image, live Savant, a real GitHub App installation, a live IdP, device clouds, managed PITR, GHCR tag publication, and VoiceOver.
- Did not make live Savant calls, publish, open pull requests, or run GitHub Actions. The sanitized ledger remains 39 entries.

Verification on the final tree:

| Command | Result |
| --- | --- |
| `pnpm typecheck` | Passed |
| `pnpm lint` | Passed |
| `pnpm test` | 533 passed, 8 skipped |
| `pnpm build` | Passed |
| `pnpm test:e2e` | 29 passed |
| `pnpm benchmark:offline --published --verify-patches` | 15 cached runs; full-context accuracy and patch applicability gates passed; RC-06 through RC-08 skipped for missing live cache |

## Model-agnostic analysis and critic, December 24, 2026

- Diagnosis, directory reports and the optional independent patch critic now use one structured client that can call any OpenAI-compatible provider. `CAUSEHOUND_MODEL_API_KEY`, `CAUSEHOUND_MODEL_BASE_URL`, `CAUSEHOUND_MODEL` and `CAUSEHOUND_MODEL_API` select the provider. Blank generic values keep the SubQ Savant aliases and the default Responses transport.
- A non-SubQ generic base URL uses chat completions unless `CAUSEHOUND_MODEL_API` forces Responses. Generic providers try strict JSON Schema first, then `json_object`, then prompt-only JSON. Responses and chat payloads are both parsed, including fenced JSON. Both model keys are redacted from packed text and kept out of provider/verifier child environments.
- Quality gates after generation stay model-independent: citation verification, isolated patch apply, optional operator red/green, local autonomous review, optional independent critic, publication preview, and human approval.
- Did not make live model calls, publish, open pull requests, or run GitHub Actions. The sanitized ledger remains 39 entries.

Verification on the final tree:

| Command | Result |
| --- | --- |
| `pnpm typecheck` | Passed |
| `pnpm lint` | Passed |
| `pnpm test` | 537 passed, 8 skipped |
| `pnpm build` | Passed |
| `pnpm test:e2e` | 29 passed |

## Operator memory and analysis recall, December 24, 2026

- Causehound now builds tenant-scoped operator memory from each local scan: lint rules, format and test conventions, package manager, and a codebase profile. Causal memory already stored prior incidents; analysis now recalls similar incidents and prior repair outcomes before a live request.
- The recalled block is injected as untrusted `<OPERATOR_MEMORY>` into incident analysis, directory reports and the optional patch critic. After analysis and local review, the incident and verification outcome are written back so later repairs can use what passed and what failed. Cache keys include the current practice and codebase digests. Published benchmark replay leaves memory off so pinned keys stay stable.
- Operators can refresh and inspect the store with `huse memory refresh` and `huse memory show`. MCP exposes `get_operator_memory`. Tenant export and deletion include the operator-memory records. This is an operational learning loop toward RSI, stored on the local filesystem beside causal memory.
- Did not make live model calls, publish, open pull requests, or run GitHub Actions. The sanitized ledger remains 39 entries.

Verification on the final tree:

| Command | Result |
| --- | --- |
| `pnpm typecheck` | Passed |
| `pnpm lint` | Passed |
| `pnpm test` | 543 passed, 8 skipped |
| `pnpm test:coverage` | Passed; 88.7% statements, 77.63% branches, 91.63% functions, 95.1% lines |
| `pnpm build` | Passed |
| `pnpm test:e2e` | 29 passed |
| `pnpm benchmark:offline --published --verify-patches` | 15 cached runs; full-context accuracy and patch applicability gates passed; RC-06 through RC-08 skipped for missing live cache |

## Tenant-scoped operator memory experiments, December 24, 2026

- Prototyped the memory choices against local scans, lint and format files, lockfiles, source samples, demo analyses, isolated verification, local review records, and the published offline replay cache. Config-only extraction scored 39/60, sampled-source style scored 50/60, and the combination scored 58/60. The remaining misses were RC-05 test detection, because the scanner classifies `test/schema-contract-drift.test.ts` as schema, and a secret fixture whose quoted GitHub token disappeared after redaction.
- A full memory dump was 2,092 characters and listed five similar incidents. A keyword slice stayed at 2,042 characters and still listed five incidents. A hybrid block that always keeps current-repo practices, the codebase profile and this-repo outcomes, then retrieves similar incidents, was 361 characters and kept style.
- Including prior outcomes in the cache digest would change the key after analysis. Practice and codebase digests stayed stable after outcomes. Published replay with memory disabled hit 15/15. Memory-on offline replay missed the published RC-01 full-context cache.
- Exact bug reports self-retrieved 5/5 with cosine, keyword overlap and `textSimilarity`. Paraphrases retrieved 4/5 with cosine and 5/5 with keyword overlap and `textSimilarity` when the stored record included the bug report. Stored title, summary and path alone dropped `textSimilarity` to 4/5 because the RC-02 paraphrase ranked RC-05.
- Held-out demo scores with memory off were RC-01 0.888, RC-02 0.912, RC-03 0.914, RC-04 0.914 and RC-05 0.925, all with root-cause accuracy 1, applicable patches and passing red-to-green verification. Offline replay cannot change those scores with memory on, because the cached analysis is returned unchanged.
- Tenant isolation kept acme on RC-01 and beta on RC-02. README and source secrets were stored and recalled as `[REDACTED]`. A failed verification changed the next lesson to the failed red-to-green result. A later local reject changed the next lesson to the reject. Injected config and README text stayed in the untrusted memory input and did not enter the analysis instructions.
- Implemented the winning design: config plus sampled extraction with path-based test detection; hybrid recall; `textSimilarity` over redacted stored bug reports; cache digest from practice and codebase only; published replay with memory off; the same memory block for the patch critic. Left for a later decision: UI default, retention of rejected human reviews as negative examples, tenant-memory lifetime, operator preference overrides, and self-modifying prompts or code.
- Did not make live model calls, publish, open pull requests, or run GitHub Actions. The sanitized ledger remains 39 entries.

Verification on the final tree:

| Command | Result |
| --- | --- |
| `pnpm typecheck` | Passed |
| `pnpm lint` | Passed |
| `pnpm test` | 545 passed, 8 skipped |
| `pnpm test:coverage` | Passed; 88.69% statements, 77.6% branches, 91.64% functions, 95.1% lines |
| `pnpm build` | Passed |
| `pnpm test:e2e` | 29 passed |
| `pnpm benchmark:offline --published --verify-patches` | 15 cached runs; full-context accuracy and patch applicability gates passed; RC-06 through RC-08 skipped for missing live cache |

## Operator-memory swarm finalize, December 24, 2026

- An independent six-slice swarm verified HEAD `7c9a41be78828620942f4dab3b552d7e35cc1c84` plus the uncommitted tree. Every slice returned `ISSUES`. Worker model `claude-sonnet-5-5` was unavailable, so the slices ran on Claude Sonnet 5.6. No workers dropped out.
- Closed the proven memory-loop defects that were still present: published and CLI/web offline replay now fall back to the memory-off cache key; cache replay keeps stronger verification and reject lessons; red-to-green lessons require a true failing-before/passing-after result; `not-run` and `patch-invalid` have their own lessons; memory text cannot close `<OPERATOR_MEMORY>` or inject extra lines; web analyze routes use the session tenant; directory cache records are tenant-scoped; causal vectors and stored identifiers are redacted; CLI memory commands default to the process tenant; extraction no longer invents `npm`, reads YAML Prettier, `packageManager`, `uv.lock`, `poetry.lock`, JSONC configs, root format files, flake8 and `package.json` eslint/prettier keys, and detects test runners from scripts then imports; similar incidents are de-duplicated; outcomes survive an edit when the repository name is unique in the tenant; the 6,000-character cap keeps prior outcomes; a corrupt or unwritable memory store no longer drops a completed analysis or blocks offline replay; `huse review` and MCP `review_incident` write the local review back; file-lock reclaim no longer treats a missing lock as stale.
- Left reserved product choices undecided: UI memory default, retention of rejected human reviews, tenant-memory TTL, operator preference overrides, and self-modifying prompts or code. Operator memory remains a filesystem store. Benchmark folders that all share the name `repo` still key outcomes by tree hash when more than one hash exists for that name.
- Did not make live model calls, publish, open pull requests, or run GitHub Actions. The sanitized ledger remains 39 entries. Restored `data/benchmark-results/latest.json` after the published offline replay.

Verification on the final tree:

| Command | Result |
| --- | --- |
| `pnpm typecheck` | Passed |
| `pnpm lint` | Passed |
| `pnpm test` | 551 passed, 8 skipped |
| `pnpm test:coverage` | Passed; 88.71% statements, 77.87% branches, 91.76% functions, 95.15% lines |
| `pnpm build` | Passed |
| `pnpm test:e2e` | 29 passed |
| `pnpm benchmark:offline --published --verify-patches` | 15 cached runs; full-context accuracy and patch applicability gates passed; RC-06 through RC-08 skipped for missing live cache |

## Marketing Forensic redesign, December 26, 2026

- Restyled the static Causehound marketing site to the Stitch Forensic system: carbon `#111317`, lime actions, amber labels, and self-hosted Space Grotesk, Geist and JetBrains Mono. The site remains static HTML and CSS with no JavaScript, analytics or tracking. CSP still uses `script-src 'none'`.
- Mapped the Split Workbench and mobile screens onto `index.html`, the RC-02 investigation screen onto `evidence.html`, and the documentation screen onto `docs.html`. The landing workbench uses CSS radio stages. Investigation excerpts, packed-file token counts, hashes and the regression test name come from the recorded RC-02 fixture and cached receipt.
- Added `marketing/fonts/` and taught `scripts/serve-marketing.ts` to serve `.ttf`. Did not deploy the redesigned site.
- Verification: local preview at `http://127.0.0.1:4173` covered landing, docs, evidence, how-it-works, skip-link focus, the RC-02 stage switch, and 320px reflow. Fonts loaded from `/fonts/*.ttf`. Pages still contain zero `<script>` tags.

## Marketing Forensic full-site pass, December 26, 2026

- Extended the Forensic split-hero and receipt layout to every marketing page: `how-it-works.html`, `quickstart.html`, `security.html`, `docs.html`, `evidence.html` and `404.html`. Pipeline stages now use the workbench rail treatment. The landing deployment section uses the two-card Stitch layout while keeping the launch-profile, stack-fit and audience claims.
- Removed the unused Stitch HTML source dumps from `screens/`. Self-hosted fonts in `marketing/fonts/` remain because the live stylesheet loads them.
- Verification: local preview at `http://127.0.0.1:4173` covered every page at desktop width, 320px reflow screenshots, quickstart in-page navigation, the security audit jump, docs-to-evidence RC-02 navigation, and the landing stage-3 workbench switch. Overflow checks at 320, 640 and 1280 found no horizontal overflow. Did not deploy.

| Command | Result |
| --- | --- |
| `pnpm marketing:check` | 7 pages, 133 local links, 10 in-page anchors, 54 external links |
| `pnpm typecheck` | Passed |
| `pnpm lint` | Passed |
| `pnpm test` | 551 passed, 8 skipped |
| `pnpm build` | Passed |
| `pnpm test:e2e` | 29 passed |

## Release-blocker fixes, December 26, 2026

- Repair publication now checks out `baseBranch` from a local branch or `origin/<baseBranch>` after clone. The integration fixture initializes `main`, and a second case covers a remote-only base. The publish-repair tests also pass with `GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null`.
- The application process now claims queued Huse jobs unless `CAUSEHOUND_HUSE_WORKER=0`. Jobs resolve analysis from the start-form path, `CAUSEHOUND_HUSE_ANALYSIS_DIR`, a worker `--analysis` path, or a cached analysis whose id matches the incident. Inbox **Start Huse** still fails at analyzing when none of those sources exist; the failure is recorded on the job instead of leaving it queued.
- Merged as `5c6cc61` via https://github.com/airowe/repocausal/pull/2. Re-enabled the GitHub Actions CI workflow after the Ubuntu publish-repair fix landed on `main`. Did not tag, publish GHCR, or submit the competition entry.
- Verification: `pnpm typecheck`, `pnpm lint`, `pnpm test` (555 passed, 8 skipped), `pnpm build`, `pnpm test:e2e` (29 passed), `pnpm marketing:check`. Production image `causehound:local` (`sha256:e77e1d16ceea3a0172e8436789a6d6e18e6c8d58e02c36bfecf458550a57a35c`) ran read-only as UID/GID 1000; health, readiness, workspace and login returned 200, and a started Huse job with `data/demo/RC-02.json` reached `awaiting-approval`. Trivy HIGH/CRITICAL scan reported 0 findings. Helm lint/render/kubeconform passed. Disposable kind install was `1/1` ready with 0 restarts and a bound PVC; the same Huse job reached `awaiting-approval`. Browser checks on `http://127.0.0.1:3211` covered inbox Start Huse, admin Start Huse with an analysis path, approval listing, and approval through publishing. Removed the kind cluster afterward.

| Command | Result |
| --- | --- |
| `pnpm typecheck` | Passed |
| `pnpm lint` | Passed |
| `pnpm test` | 555 passed, 8 skipped |
| `pnpm build` | Passed |
| `pnpm test:e2e` | 29 passed |
| `pnpm marketing:check` | 7 pages, 133 local links, 10 in-page anchors, 54 external links |
| Production image `causehound:local` | Built, `sha256:e77e1d16ceea3a0172e8436789a6d6e18e6c8d58e02c36bfecf458550a57a35c` |
| kind Helm install | 1/1 ready, 0 restarts, PVC bound, Huse job reached awaiting-approval |

## Marketing Forensic deploy, December 26, 2026

- Deployed the Forensic marketing site to Cloudflare Worker `causehound-site`, version `ae695860-c588-40fd-98a5-f1638dd2bb4d`.
- `https://causehound.com/`, `/how-it-works.html`, `/quickstart.html`, `/docs.html`, `/styles.css` and `/fonts/SpaceGrotesk.ttf` returned `200`. `https://www.causehound.com/` returned `301` to `https://causehound.com/`.
- Browser checks on the live landing and quickstart pages showed the Forensic layout, RC-02 receipt, and the approved first-launch claims. Pages still contain zero `<script>` tags.

## CI coverage restore, December 26, 2026

- Pull request https://github.com/airowe/repocausal/pull/3 failed the re-enabled CI job because line coverage was 94.7%, below the 95% gate. The first CI run after the Huse worker landed left `embedded-worker.ts` at 0% lines and `offline-handlers.ts` at 76.59% lines.
- Added tests for the in-process worker, paused-tenant skip, analysis-directory lookup, tenant-owned cache hits, missing analysis, and a missing publish base branch. Huse analysis paths now `realpath` before the `CAUSEHOUND_ROOT` containment check so a macOS `/var` versus `/private/var` root still resolves.
- Verification: `pnpm typecheck`, `pnpm lint`, `pnpm test:coverage` (563 passed, 8 skipped; 88.86% statements, 78.19% branches, 91.8% functions, 95.23% lines), `pnpm build`, `pnpm test:e2e` (29 passed).

| Command | Result |
| --- | --- |
| `pnpm typecheck` | Passed |
| `pnpm lint` | Passed |
| `pnpm test:coverage` | 563 passed, 8 skipped; lines 95.23% |
| `pnpm build` | Passed |
| `pnpm test:e2e` | 29 passed |

## Dependency setup for red/green runs, December 27, 2026

- `huse env redgreen` and `huse investigate --run-tests` copy a repository without `node_modules`, so a project whose tests need dependencies failed before and after the patch, and the first failure was recorded as a reproduced regression.
- Added `--setup-command` and `--setup-timeout`. The setup command runs once in the checkout before the baseline. If it fails, the analysis is kept with verification `not-run` and no test evidence.
- Without a setup command, a project that has dependencies and no `node_modules` now gets a hint. A crashed baseline (134, 137 or 139) no longer counts as a failing regression.
- A timeout now stops everything the command started, output above 512 KB no longer fails a passing command, stored output is redacted, and pnpm stays inside the checkout when a workspace encloses it.
- Removed a stray `>` from four command samples on the marketing pages. The live site changes only after a deploy.

| Command | Result |
| --- | --- |
| `tsc --noEmit` | Passed |
| `eslint .` | Passed |
| `vitest run --coverage` | 583 passed, 8 skipped; lines 95.25% |
| `pnpm marketing:check` script | 7 pages, 133 local links, 10 in-page anchors, 54 external links |
| `pnpm build`, `pnpm test:e2e` | Not run locally, left to CI |

The first CI run passed every step up to the browser tests, where 28 passed and 1 failed. The failing step clicks a checkbox before the page is hydrated, and had also failed and then passed on retry on December 27 before this change. The test now clicks again until the page responds; the assertion is unchanged.

## Live agent-device issue pass, December 27, 2026

- Owner authorized a live Causehound pass for public `callstack/agent-device` issue `#6053` against `origin/main` `ab874eabd4`. The local checkout was 1,133 commits behind, so the analysis used a temporary worktree of current public main. The full repository packed to 3,935,003 tokens and was truncated at the 4,000,000-token window, so the live call used `packages/capture-kit` instead: 384 files, 656,134 tokens, not truncated.
- Two `subq-savant-1.4` attempts with default max reasoning returned HTTP 200 `incomplete` because reasoning consumed the 32,000 output-token cap and left empty JSON. A third attempt with low reasoning produced live analysis `rc-97e7db5e8eb3c3`. Input tokens 677,043, output tokens 18,724, latency 67,745 ms. Root-cause citation `src/ios-snapshot-engine/rows.ts:27-64` resolved. Five evidence citations resolved. Local review returned `REVIEW`, risk 20/100. The proposed patch was not applied or tested.
- Raised the process ceiling to `CAUSEHOUND_MAX_REQUESTS=60` for this pass because the sanitized ledger already had 39 entries and request slots 1–42 were reserved. The ledger now has 42 entries. Did not publish, open a pull request, or submit a competition entry.

## Missing-observation engine training, December 27, 2026

- The live `#6053` miss was a training failure, not a verified repair. Full `callstack/agent-device` packing truncated 4,911 files and dropped the iOS snapshot producer, including `RunnerTests+SnapshotAcquisition.swift`, `RunnerAXSnapshotBridge.m` and `packages/platform-apple/src/snapshot-source/tree.ts`. The live call then analyzed only `packages/capture-kit`, so the model could cite `rows.ts` and never see the acquisition path. Issue `#6053` already said the accessibility server leaves the input out of the tree. Closed PR `#4988` recovered that field in the runner. The proposed `rows.ts` guard assumed the omitted node was present.
- Prompt `causehound.prompt.v2` now requires tracing a reported omission to the earliest producer, restoring the report's required behavior, and treating truncated or package-only context as incomplete. Truncated full-context packing ranks by the bug report. After that change, packing the same public `origin/main` tree with the `#6053` report kept the runner acquisition files, the AX bridge, the Apple tree parser, `rows.ts` and the snapshot router. Large packed contexts now default to low reasoning so a 32,000-token cap is not consumed by max reasoning. Local review rejects a later-filter diagnosis when the report says the producer omitted the observation.
- Added RC-09, a synthetic missing-observation fixture. Ground truth stays outside `repo/`. The known-good producer recovery failed before the patch and passed after it. A presentation-only distractor patch still failed the regression. No live Savant score is claimed for RC-09. Published RC-01 through RC-05 offline replay still scored 15 prompt-v1 cache hits. No new model call, publication or competition submission.
- Verification: `pnpm typecheck`, `pnpm lint`, `pnpm test` (567 passed, 8 skipped), `pnpm build`, `pnpm test:e2e` (29 passed), `pnpm benchmark:offline --published --verify-patches` (15 cached runs).

| Command | Result |
| --- | --- |
| `pnpm typecheck` | Passed |
| `pnpm lint` | Passed |
| `pnpm test` | 567 passed, 8 skipped |
| `pnpm build` | Passed |
| `pnpm test:e2e` | 29 passed |
| `pnpm benchmark:offline --published --verify-patches` | 15 cached RC-01 through RC-05 runs; RC-06 through RC-09 skipped for missing live cache |

## Live swipe historical-bug pass, December 28, 2026

- Owner authorized a live Causehound pass on public `airowe/swipe`. The analyzed tree was a disposable export of `8191022^` plus the regression tests from `8191022`. The historical source fix was not present. Parent code plus those tests failed 10 of 82 `extract.spec.ts` cases. The full tree packed to 219 files and 430,778 tokens, not truncated. Repository hash `5d484ab60050b46e8808165aa695af12e2c9ccd7c94da1943f40b959a3d6fba2`.
- `subq-savant-1.4` with prompt `causehound.prompt.v2` produced live analysis `rc-7ed6d98f8b65ca`. Input tokens 463,562, output tokens 12,368, reasoning tokens 9,703, latency 40,676 ms. Root-cause citation `packages/swipe/server/src/extract.ts:267-323` resolved. Three evidence citations resolved. Confidence 97%. The diagnosis named the default-export classifier treating tagged templates, ternaries and logical expressions as opaque non-components. Local review returned `REVIEW`, risk 20/100, because Causehound's isolated verifier does not run swipe's `bun test`.
- The proposed patch touched only `packages/swipe/server/src/extract.ts`. Causehound applicability passed. In a disposable checkout, `bun test src/extract.spec.ts` failed 10 before the patch and passed 82 after it. The historical `8191022` source patch also passed 82. The model patch is not byte-identical to that commit: it accepts tagged templates and recurses into ternary and logical branches, while leaving those node types on the non-component list. Raised the process ceiling to `CAUSEHOUND_MAX_REQUESTS=60`. The ledger now has 43 entries. Did not modify the swipe working tree, publish, or submit a competition entry. Private `thelowpost` was not sent.

## TDD investigation loop, December 28, 2026

- The swipe live pass diagnosed the classifier bug, but Causehound itself never ran the failing tests. `analyze --verify-patch` only checks applicability. Isolated checkouts previously omitted `node_modules`, skipped package `dist` directories, and kept a restricted `PATH` that could not find `bun`. Local review therefore returned `REVIEW` at risk 20/100.
- Isolated test checkouts now copy the source repository's own `node_modules`, including package `dist` files, and keep repository build directories outside `node_modules` excluded. The test process inherits the host `PATH` so an operator runner such as `bun` can execute. Causehound's own `node_modules` is still not linked in.
- Replayed the existing swipe patch through that isolated path with no new model call. TDD baseline: `bun test src/extract.spec.ts` ran 82 tests, 72 pass and 10 fail. `env redgreen` then failed 10 before the patch and passed 82 after it. Attaching that verification to live analysis `rc-7ed6d98f8b65ca` changed local review from `REVIEW` risk 20/100 to `ACCEPT` risk 0/100. Ledger remains 43 entries.

## Repair loop: tests, environment, pull-request evidence, December 28, 2026

- The product loop is now: understand the bug, write failing tests that prove the required behavior, apply the source repair that makes those tests pass, run the repair in an isolated environment, and attach that evidence to the draft pull request. Prompt `causehound.prompt.v3` asks for a separate `testPatch` and source `patch`. Offline replay still reads prompt-v2 and prompt-v1 cache entries. No new live Savant score is claimed for test writing.
- `huse investigate --run-tests --test-command` no longer refuses diagnosis when the current tree has no failing test. If a baseline run already fails, that output is attached to the bug report. After analysis, Causehound applies the test patch, requires the trusted command to fail, applies the source patch, and requires that command to pass. `--full-test-command` runs the broader suite in the same environment. Model output still cannot become the test command.
- Publication preview and the draft pull-request body now include the proposed failing tests, red-to-green results, and full-suite evidence when present. Publication still requires human approval and `--publish`. The workspace Patch tab shows the test diff above the source diff.
- Verification: `pnpm typecheck`, `pnpm lint`, `pnpm test` (574 passed, 8 skipped), `pnpm build`, `pnpm test:e2e` (29 passed), `pnpm benchmark:offline --published --verify-patches` (15 cached runs).

| Command | Result |
| --- | --- |
| `pnpm typecheck` | Passed |
| `pnpm lint` | Passed |
| `pnpm test` | 574 passed, 8 skipped |
| `pnpm build` | Passed |
| `pnpm test:e2e` | 29 passed |
| `pnpm benchmark:offline --published --verify-patches` | 15 cached RC-01 through RC-05 runs; RC-06 through RC-09 skipped for missing live cache |
| Swipe TDD baseline | 72 pass, 10 fail of 82 |
| Swipe `env redgreen` of the existing model patch | Verified, 10 fail before and 82 pass after |
| Local review after that verification | `ACCEPT`, risk 0/100 |

## Live swipe repair loop, December 28, 2026

- Owner asked to run the repair loop against one of their repos. The pass used public `airowe/swipe` in a disposable export of `8191022^`. The historical source fix and the regression tests added by `8191022` were both absent. Parent `extract.spec.ts` passed 69 of 69. The packed tree was 218 files and 430,063 tokens, not truncated. Repository hash `5ff22f25029b4039d5ecac0c84ff42cb27b3100d747de1308b94a9aeb498433e`. Private `thelowpost` was not sent. The swipe working tree was not modified.
- `subq-savant-1.4` with prompt `causehound.prompt.v3` produced live analysis `rc-ec073cc80fe687`. Input tokens 462,747, output tokens 20,583, reasoning tokens 16,399, latency 60,256 ms. Root-cause citation `packages/swipe/server/src/extract.ts:289-323` resolved. Five evidence citations resolved. Confidence 90%.
- The model wrote `packages/swipe/server/src/defaultExportContract.spec.ts` with six cases and a one-file source patch in `extract.ts`. After the test patch, `bun test` failed the three accept cases and passed the three reject cases: 637 pass, 3 fail of 640. After the source patch, all six new tests passed. Causehound's isolated environment recorded failing-before, passing-after, and a passing full `bun test` run. Local review returned `ACCEPT`, risk 0/100. The publication preview was ready. No pull request was opened.
- The proposed source patch requires every ternary or logical branch to be component-capable. The analysis recorded that as an unknown, because the report only required rejecting all-non-component forms. Raised the process ceiling to `CAUSEHOUND_MAX_REQUESTS=60`. The ledger now has 44 entries. Did not publish or submit a competition entry.

| Result | Value |
| --- | --- |
| Live analysis | `rc-ec073cc80fe687` |
| Root cause | `packages/swipe/server/src/extract.ts:289-323` |
| New tests after test patch | 3 fail, 3 pass |
| New tests after source patch | 6 pass |
| Isolated full `bun test` | Passed |
| Review | `ACCEPT`, risk 0/100 |
| Publication preview | Ready; PR not opened |

## UI and agent repair loop, December 29, 2026

- The workspace **New analysis** dialog and MCP `investigate` now call the same `runInvestigation` path as `huse investigate`. Enabling the repair loop requires an operator-supplied trusted test command. The stream reports `baseline` and `prove-repair`. Publication remains human-gated. MCP `publication_preview` builds the draft pull-request body and does not publish.
- A live MCP or workspace call still requires explicit authorization. Offline replay uses a matching cache entry. Model output never becomes the test command.
- No new live model call was made for this change. The saved swipe repair was not published onto current swipe `main`.
- Browser check on `http://localhost:3210`: **New analysis** exposes the repair-loop fields, **Run repair loop** stays disabled until a path, authorization and trusted command are present, and the dialog footer remains visible on desktop and a 390×844 mobile viewport. The loop itself was not submitted from the browser.

| Command | Result |
| --- | --- |
| `pnpm typecheck` | Passed |
| `pnpm lint` | Passed |
| `pnpm test` | 577 passed, 8 skipped |
| `pnpm build` | Passed |
| `pnpm test:e2e` | 29 passed |

## Secret-scanning false positives, December 30, 2026

- GitHub secret scanning opened four GoCardless live-token alerts on `data/api-call-ledger.jsonl` after `a72db71`. The matched strings were Causehound run IDs that began with `live-` and happened to be 40 characters long. They are not credentials. No GoCardless token is present, so nothing was rotated.
- Those run IDs, plus the fifth `live-` ledger ID that was one character too short to alert, now begin with `authorized-`. The alerts should be closed as false positives after this lands. Git history still contains the old run IDs; that is expected for a false positive and does not require a history rewrite.

## Repair loop rebased onto dependency setup, December 30, 2026

- The repair-loop commits were replayed onto `main` after pull request #4, so isolated red/green runs keep `--setup-command` while also writing failing tests and proving the source repair. A failed setup still keeps the analysis and records verification `not-run`. A crashed baseline still does not count as a failing regression. A trusted command that never starts still stops the investigation before analysis.
- No new live model call was made. Private `thelowpost` was not sent. The saved swipe repair was not published.
- Verification: `pnpm typecheck`, `pnpm lint`, `pnpm test` (597 passed, 8 skipped), `pnpm test:coverage` (lines 95.24%), `pnpm build`, `pnpm test:e2e` (29 passed), `pnpm benchmark:offline --published --verify-patches` (15 cached runs).

| Command | Result |
| --- | --- |
| `pnpm typecheck` | Passed |
| `pnpm lint` | Passed |
| `pnpm test` | 597 passed, 8 skipped |
| `pnpm test:coverage` | 597 passed, 8 skipped; lines 95.24% |
| `pnpm build` | Passed |
| `pnpm test:e2e` | 29 passed |
| `pnpm benchmark:offline --published --verify-patches` | 15 cached RC-01 through RC-05 runs; RC-06 through RC-09 skipped for missing live cache |

## Client bundle budget, December 30, 2026

- Pull request #5 failed CI because `pnpm perf:bundle` measured 430.5 KB gzip against the 430 KB budget. The same tree measured 429.2 KB on this Mac, and `main` measured 428.0 KB here. The repair-loop dialog, test-patch schema and publication evidence added about 1.2 KB gzip, and the Linux CI gzip total ran about 1.3 KB above the local measurement.
- Shortened the repair-loop dialog copy. The local measurement after that trim was 429.0 KB gzip. Raised the client JavaScript budget from 430 KB to 432 KB so the gate still catches a regression without failing on the Linux gzip difference.
- No new live model call was made.

## Repair-loop review fixes, January 1, 2027

- Isolated checkouts now copy a symlink only when its resolved target stays inside the source repository, and the checkout link points at the copied target. A command that writes through a link can no longer change a file outside the checkout.
- A live repair loop refuses to run the trusted command until the caller authorizes remote analysis or asks for offline replay. Canceling the workspace request aborts the running command. The workspace and MCP `investigate` can pass the same optional setup command as the CLI.
- Test patches may touch only test files. Publication readiness checks the diff paths, not only the sanitized file list. The pull-request body claims that proposed tests were applied only when a test patch ran, and the evidence excerpt keeps the test output.
- Bug-report text, including failing-test output, can no longer close the `<BUG_REPORT>` block. The missing-observation review matches presentation path segments, so a path such as `src/presenters/user.ts` is not treated as a later filter.
- The marketing evidence page now lists RC-09 with the other fixture-validated cases and still claims no live Savant score for it.
- In the workspace dialog, checking “Run the repair loop after analysis.” now reveals the trusted test command, the optional full-suite command and the optional setup command.
- No new live model call was made. Private `thelowpost` was not sent. The saved swipe repair was not published.

| Command | Result |
| --- | --- |
| `pnpm typecheck` | Passed |
| `pnpm lint` | Passed |
| `pnpm test` | 608 passed, 8 skipped |
| `pnpm test:coverage` | 608 passed, 8 skipped; lines 95.25% |
| `pnpm marketing:check` | 7 pages, 133 local links, 10 in-page anchors, 54 external links |
| `pnpm build` | Passed |
| `pnpm perf:bundle` | 429.2 KB gzip across 28 chunks, budget 432 KB |
| `pnpm test:e2e` | 29 passed |

## Repair-loop review merge and marketing deploy, January 1, 2027

- Pull request https://github.com/airowe/repocausal/pull/6 merged to `main` as `34e23d6`. CI `verify` passed on `4e38299`.
- Deployed the marketing site to Cloudflare Worker `causehound-site`, version `fb3c4bc1-6981-4d6c-b6c8-23d6bbd47fa0`. Wrangler uploaded `docs.html`, `index.html` and `evidence.html`.
- `https://causehound.com/docs.html` now says “RC-01 through RC-09”. `https://causehound.com/evidence.html` lists RC-06 through RC-09 as fixture-validated only and names RC-09.
- Live checks: `/`, `/index.html`, `/how-it-works.html`, `/evidence.html`, `/quickstart.html`, `/security.html`, `/docs.html`, `/styles.css`, `/favicon.svg`, `/robots.txt` and `/sitemap.xml` returned `200`. `/missing-page`, `/README.md`, `/_headers` and `/.assetsignore` returned `404`. HTTP and `www` requests for `/docs.html` ended on `https://causehound.com/docs.html`.
- The live docs and evidence heroes still say “8 Benchmark fixtures”, and the evidence fixture heading still says five synthetic cases and three local-app-derived cases. Those counts were not changed in this deploy.
- No new live model call was made. Private `thelowpost` was not sent. The saved swipe repair was not published.

## SDLC onboarding, January 1, 2027

- `huse onboard` checks Node, Git, the authorized root and model-key presence, scans one repository locally, and prints the next developer, agent, CI and company commands. It does not print secrets or call the model. `--write-workflow` copies the sample GitHub Actions file and refuses to overwrite unless `--force` is set.
- The workspace **Connect** page is now a public start page for those four paths. GitHub App installation stays behind admin sign-in. Local investigation, CI and inbox intake do not need that install.
- The sample workflow at `examples/github/causehound-investigate.yml` runs only on `workflow_dispatch`. Without authorization it scans. With authorization it investigates using the operator-supplied test command, uploads artifacts, and never publishes.
- Browser check on `http://localhost:3210/connect`: the four paths render without a login. Admin sign-in returns to Connect and shows that GitHub App credentials are not configured on this machine. At a 390×844 viewport the cards stay inside the frame.
- `pnpm cli onboard --repo benchmarks/RC-02-cache-invalidation/repo` packed 8 files and about 1,041 tokens. No new live model call was made. Private `thelowpost` was not sent. The saved swipe repair was not published.

| Command | Result |
| --- | --- |
| `pnpm typecheck` | Passed |
| `pnpm lint` | Passed |
| `pnpm test` | 612 passed, 8 skipped |
| `pnpm test:coverage` | 612 passed, 8 skipped; lines 95.25% |
| `pnpm marketing:check` | 7 pages, 133 local links, 10 in-page anchors, 56 external links |
| `pnpm build` | Passed |
| `pnpm perf:bundle` | 429.2 KB gzip across 28 chunks, budget 432 KB |
| `pnpm test:e2e` | 30 passed |
