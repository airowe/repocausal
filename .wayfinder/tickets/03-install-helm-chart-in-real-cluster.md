---
title: Install the Helm chart in a real Kubernetes cluster
labels: [wayfinder:task, priority:release-blocker]
status: closed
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

## Evidence (2026-12-21)

- Helm v4.3.3: `helm lint` passed with only the optional icon recommendation.
- `helm template` rendered default, governance and explicitly scaled configurations. kubeconform v0.8.0 validated 4/4 default, 8/8 governance, 5/5 scaled and 4/4 built-in ServiceMonitor resources with one CRD schema skipped.
- `kubectl` is unavailable and no cluster context exists. BLOCKED until a Kubernetes environment is supplied.


## Resolution (2026-12-21)

Installed the chart with Helm v4.3.3 into a disposable kind v0.33.0 Kubernetes v1.37.0 cluster. The Deployment reached 1/1 ready with zero restarts, the ReadWriteOnce PVC bound at 5Gi, and port-forward checks returned `200` for health, readiness, the RC-02 workspace and viewer login. The disposable kind cluster was deleted afterward.