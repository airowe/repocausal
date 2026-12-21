---
title: Choose the launch topology and identity baseline
labels: [wayfinder:grilling, priority:release-blocker]
status: closed
blocked_by: []
---

## Question

What is the supported first launch profile: single-replica self-hosted with token authentication, or multi-replica operation with OIDC/SAML? State the required replica count, authentication methods, tenant model and accepted limitations.

This decision determines whether Kubernetes installation, live SSO, multi-replica test environments and managed recovery are release gates or follow-up work.

Evidence needed in the resolution:

- Named launch profile and non-goals.
- Required authentication modes.
- Required deployment topology.
- Which other tickets become release blockers because of this choice.

## Evidence (2026-12-21)

- Helm defaults to one replica and fails closed above one unless explicitly overridden.
- Live local PostgreSQL incident and control-plane tests pass; OIDC/SAML provider environment variables are unset; `kubectl` is unavailable.
- Recommended lowest-risk option for owner decision: single-replica self-hosted with token authentication and optional PostgreSQL. OIDC/SAML and multi-replica HA should be explicit post-launch commitments unless required by the target customer.


## Resolution (2026-12-21)

The owner chose **single-replica self-hosted deployment with token authentication and optional PostgreSQL**. OIDC/SAML, multi-replica HA and shared CLI test-environment state are post-launch work and are not first-launch claims. The Helm default remains one replica and the multi-replica guard remains enabled.