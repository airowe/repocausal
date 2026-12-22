---
title: Make the launch go/no-go decision
labels: [wayfinder:grilling, priority:release-blocker]
status: closed
blocked_by: []
---

## Question

Given the resolved topology, image, cluster, recovery, accessibility and release-workflow tickets, is Causehound approved for launch, and which limitations are accepted in writing?

If every ticket listed above is resolved, decide which optional tickets (live OIDC/SAML, GitHub App publication, device providers, product fast followers) are launch commitments versus documented limitations. If a ticket is blocked by an unavailable environment, record it as a launch limitation rather than a pass.

Evidence needed in the resolution:

- Go or no-go decision.
- Named accepted limitations.
- Release tag/image/commit if approved.
- Follow-up owner and date for each deferred item.

## Evidence (2026-12-21)

- No go/no-go decision yet. Release tickets 01-04, 06 and 09 still require owner decisions or unavailable external environments.
- Local verification passes: 349 Vitest checks, 22 Playwright checks, live PostgreSQL recovery drills, Helm lint/render/kubeconform, actionlint and Hadolint.


## Evidence update (2026-12-21)

The owner selected the single-replica self-hosted, token-auth, optional-PostgreSQL launch profile. This closes ticket 01 and removes live OIDC/SAML, multi-replica test-environment sharing and managed PITR from the first-launch scope. Remaining release evidence is the final image rebuild/smoke, Helm cluster install, manual accessibility review and release-workflow verification.

## Evidence update (2026-12-21, after cluster and image verification)

- Ticket 02 is resolved: final-HEAD image built and passed read-only smoke; Trivy image scan reported 0 HIGH/CRITICAL findings.
- Ticket 03 is resolved: single-replica Helm installation passed in a disposable kind cluster with a bound PVC and zero restarts.
- Remaining blockers are the human screen-reader review and the live release-workflow verification.

## Evidence update (2026-12-21, owner decisions)

The owner accepted deferral of the manual accessibility review, held off live release-workflow publication, and marked device-cloud providers experimental. The only remaining owner action for this ticket is the explicit launch go/no-go decision and any marketing-site scope decision.

## Resolution (2026-12-21)

The owner approved the single-replica, self-hosted, token-authentication launch profile with optional PostgreSQL. Accepted first-launch limitations include deferred manual screen-reader review, held-off live release publication, experimental device-cloud providers, post-launch OIDC/SAML and multi-replica HA, and operator-managed recovery beyond the verified logical backup/restore. The final release image is to be rebuilt and pushed from the approved tree.

## Execution note (2026-12-21)

The approved tree was rebuilt into the final local Docker image and passed the read-only smoke check. `git push origin main` succeeded through the approval commit. Pushing the image to `ghcr.io/airowe/repocausal` was attempted with tags `0.1.0` and `latest` but the registry returned `denied` because no GHCR login is configured; publishing the image remains an owner-authenticated action.
