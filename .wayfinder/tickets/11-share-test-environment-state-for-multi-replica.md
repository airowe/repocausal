---
title: Share test-environment state for multi-replica operation
labels: [wayfinder:task, priority:fast-follower]
status: open
blocked_by: [01-launch-topology-and-identity-baseline.md]
---

## Question

If multi-replica operation is part of launch, how should CLI-only test environments and their metadata be shared or excluded from the serving path?

Most control-plane state has PostgreSQL implementations, but test environments remain local filesystem state. Helm blocks unsafe multi-replica defaults.

Evidence needed in the resolution:

- Whether test environments are required on serving replicas.
- If required, the shared metadata and checkout ownership design.
- Tests proving one worker’s environment is discoverable and destroyable safely.
