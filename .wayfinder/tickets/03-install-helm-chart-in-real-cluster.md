---
title: Install the Helm chart in a real Kubernetes cluster
labels: [wayfinder:task, priority:release-blocker]
status: open
blocked_by: [01-launch-topology-and-identity-baseline.md]
---

## Question

Which real Kubernetes environment proves the Helm chart is installable and serves RepoCausal with the launch topology’s required values?

Helm lint/render and kubeconform pass, but no cluster context exists. The resolution must identify the target (kind, managed cluster or staging cluster), install the chart, verify probes and persistence, and record whether multi-replica safety is enabled.

Evidence needed in the resolution:

- Cluster/tool versions and context.
- Exact Helm values and install command.
- Rendered resource status, pod readiness and health/readiness responses.
- Any cluster-specific defect fixed, with tests.
