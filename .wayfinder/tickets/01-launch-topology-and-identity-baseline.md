---
title: Choose the launch topology and identity baseline
labels: [wayfinder:grilling, priority:release-blocker]
status: open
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
