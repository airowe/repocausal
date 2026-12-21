---
title: Run load, soak and chaos tests at target capacity
labels: [wayfinder:task, priority:fast-follower]
status: open
blocked_by: [01-launch-topology-and-identity-baseline.md]
---

## Question

At the target launch concurrency and queue depth, what are the measured latency, error rate, memory and recovery times for webhook intake, SSE, Huse workers and PostgreSQL?

Existing tests cover behavior and bounded snapshots, but there is no load, soak or chaos suite.

Evidence needed in the resolution:

- Declared sample count, concurrency, duration and environment.
- Requests per second, latency percentiles, error rate, queue age and memory.
- Failure injection cases (database interruption, worker kill, saturated queue) and recovery results.
- Any limit that must become a documented operating limit.
