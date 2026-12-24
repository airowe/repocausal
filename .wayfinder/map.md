---
title: Causehound launch wayfinder
labels: [wayfinder:map]
tracker: local-markdown
---

# Causehound launch wayfinder

## Destination

Reach a defensible launch decision for Causehound: every remaining blocker is either resolved with evidence or explicitly accepted as a documented limitation, with a clear release go/no-go decision.

## Notes

- Tracker convention: the map is `.wayfinder/map.md`; decision tickets are `.wayfinder/tickets/*.md`. A ticket is open while `status: open`, and its `blocked_by` list names other ticket files.
- Priority labels are `priority:release-blocker`, `priority:high`, and `priority:fast-follower`.
- Treat the audit at [docs/audit-2026-12-19.md](../docs/audit-2026-12-19.md) as the evidence baseline, not as permission to mark unavailable integrations complete.
- A ticket resolves only when its question is answered with evidence. Product or deployment decisions must be made by the owner, not inferred by an agent.
- Current baseline: 519 Vitest checks pass (8 opt-in live checks skipped by default), 29 Playwright checks pass, live PostgreSQL 13 incident and control-plane checks pass, backup/restore passes, load/soak/chaos measurements pass, Helm lint/render/kubeconform pass, actionlint and Hadolint pass.
- Active post-launch items: manual screen-reader/browser-zoom review, tag-triggered release publication, experimental device providers, GitHub App live verification, and first-party telemetry and PR UX. Load, soak and chaos testing was completed on December 22, 2026. The owner approved first-launch go/no-go on December 21, 2026.
- Design risks RC-AUD-D1 through RC-AUD-D9 from the December 19 audit are resolved or explicitly mitigated as documented in [docs/audit-2026-12-19.md](../docs/audit-2026-12-19.md).

## Decisions so far

<!-- One line per closed ticket, added only when a ticket is actually resolved. -->
- [Choose the launch topology and identity baseline](tickets/01-launch-topology-and-identity-baseline.md) — First launch is single-replica self-hosted with token authentication and optional PostgreSQL; OIDC/SAML and multi-replica HA are deferred.
- [Choose and drill the production recovery target](tickets/04-choose-and-drill-production-recovery-target.md) — Optional PostgreSQL uses verified logical backup/restore; managed PITR and provider RPO/RTO are deferred.
- [Rebuild and smoke-test the production image at current HEAD](tickets/02-rebuild-and-smoke-final-docker-image.md) — Final image built with Next 16.5.3 and pnpm 10.28.2; read-only UID 1000 smoke passed; Trivy image scan is clean.
- [Install the Helm chart in a real Kubernetes cluster](tickets/03-install-helm-chart-in-real-cluster.md) — Single-replica Helm release passed in kind with a bound PVC, zero restarts and healthy HTTP endpoints.
- [Complete manual accessibility review](tickets/06-complete-manual-accessibility-review.md) — Deferred by owner; automated accessibility checks pass and the manual pass is an accepted post-launch limitation.
- [Choose and verify the device-provider launch scope](tickets/08-choose-and-verify-device-provider-scope.md) — All device-cloud providers are experimental; no live device run is a launch claim.
- [Verify the release workflow and supply-chain outputs](tickets/09-verify-release-workflow-and-supply-chain.md) — Local workflow, SBOM, Trivy and Cosign checks pass; live tag-triggered publication is held off for post-launch.
- [Make the launch go/no-go decision](tickets/13-make-launch-go-no-go-decision.md) — Owner approved the single-replica self-hosted token-auth profile with optional PostgreSQL and accepted the listed first-launch limitations.
- [Define the marketing website launch scope](tickets/14-define-marketing-website-launch-scope.md) — Scoped as a small static public site led by auditable repository investigation and repair verification, with explicit claim limits.
- [Run load, soak and chaos tests at target capacity](tickets/12-run-load-soak-and-chaos-tests.md) — Load, soak and chaos harnesses and measurements completed for filesystem and PostgreSQL. Eight defects found and fixed, with documented operating limits.

## Not yet specified

- Whether first-party telemetry adapters and inbox-to-PR creation are launch requirements or fast followers, pending product scope.

## Out of scope

- First-launch OIDC/SAML and live IdP interoperability. The selected launch identity mode is token authentication.
- Live tag-triggered release publication and production signing. Local checks pass, but publication is held off.
- Live device-cloud execution. All device providers are experimental and not first-launch claims.
- Manual screen-reader and human browser-zoom review. Automated accessibility checks remain required.
- Multi-replica HA and shared CLI test-environment state. The first launch is single-replica; the Helm guard stays enabled.
- Managed PostgreSQL point-in-time recovery and provider-specific RPO/RTO for the optional database. Local logical backup/restore is verified.
- Replacing the modular monolith with a multi-service architecture before launch.
- Adding new model vendors or changing Causehound’s core investigation mission.
- Treating fake-runner or mock-provider tests as live integration proof.
