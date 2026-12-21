---
title: RepoCausal launch wayfinder
labels: [wayfinder:map]
tracker: local-markdown
---

# RepoCausal launch wayfinder

## Destination

Reach a defensible launch decision for RepoCausal: every remaining blocker is either resolved with evidence or explicitly accepted as a documented limitation, with a clear release go/no-go decision.

## Notes

- Tracker convention: the map is `.wayfinder/map.md`; decision tickets are `.wayfinder/tickets/*.md`. A ticket is open while `status: open`, and its `blocked_by` list names other ticket files.
- Priority labels are `priority:release-blocker`, `priority:high`, and `priority:fast-follower`.
- Treat the audit at [docs/audit-2026-12-19.md](../docs/audit-2026-12-19.md) as the evidence baseline, not as permission to mark unavailable integrations complete.
- A ticket resolves only when its question is answered with evidence. Product or deployment decisions must be made by the owner, not inferred by an agent.
- Current baseline: 349 Vitest checks pass, 22 Playwright checks pass, live PostgreSQL 13 incident and control-plane checks pass, backup/restore passes, Helm lint/render/kubeconform pass, actionlint and Hadolint pass.
- Known external blockers at charting time: Docker daemon, Kubernetes cluster, live OIDC/SAML provider configuration, authorized device-provider execution, managed PostgreSQL PITR credentials, and a human screen-reader session.

## Decisions so far

<!-- One line per closed ticket, added only when a ticket is actually resolved. -->
None yet.

## Not yet specified

- Exact production PostgreSQL provider and recovery objectives, pending the launch topology decision.
- Whether enterprise SSO and multi-replica operation are launch commitments or post-launch capabilities, pending the topology and identity decision.
- Which device-cloud providers are supported launch integrations versus experimental adapters, pending the device-provider scope decision.
- Whether first-party telemetry adapters and inbox-to-PR creation are launch requirements or fast followers, pending product scope.
- Release signing and publication requirements for the chosen distribution channel, pending the release workflow decision.

## Out of scope

- Replacing the modular monolith with a multi-service architecture before launch.
- Adding new model vendors or changing RepoCausal’s core investigation mission.
- Treating fake-runner or mock-provider tests as live integration proof.
