---
title: Run load, soak and chaos tests at target capacity
labels: [wayfinder:task, priority:fast-follower]
status: closed
blocked_by: [01-launch-topology-and-identity-baseline.md]
---

## Question

At the target launch concurrency and queue depth, what are the measured latency, error rate, memory and recovery times for webhook intake, SSE, Huse workers and PostgreSQL?

At audit time, existing tests covered behavior and bounded snapshots, but there was no load, soak or chaos suite.

Evidence needed in the resolution:

- Declared sample count, concurrency, duration and environment.
- Requests per second, latency percentiles, error rate, queue age and memory.
- Failure injection cases (database interruption, worker kill, saturated queue) and recovery results.
- Any limit that must become a documented operating limit.

## Resolution (2026-12-22)

Added `pnpm load:test` (`scripts/load-test.ts`, backed by `src/lib/performance/load-harness.ts`) and `pnpm chaos:test` (`scripts/chaos-test.ts`, backed by `src/lib/performance/chaos-harness.ts`). Full tables, commands and caveats are in [docs/performance.md](../../docs/performance.md#load-soak-and-chaos-measurements).

### Declared environment and capacity

- Local arm64 macOS, Node v26.0.0, Next.js 16.5.3 standalone production server, single process on loopback, optional local PostgreSQL 13.21.
- Target assumptions: 16 concurrent mixed HTTP clients for burst load, 8 concurrent mixed clients for soak, 200 queued Huse jobs with 4 workers and a 5 ms handler.
- Mixed weights: health 25, ready 20, webhook 30, pages 15, metrics 5, inbox 5.
- Test credentials in a disposable state directory with `CAUSEHOUND_RATE_LIMIT_PER_MINUTE=100000` for throughput runs.

### Measured load and soak

| Run | Backend | Duration / concurrency | Requests | Req/s | Errors | p50 ms | p95 ms | p99 ms | RSS start/peak/end MB |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Burst load | Filesystem | 30s / 16 | 5,207 | 169.46 | 0 | 28.69 | 427.57 | 607.85 | 114.98 / 504.05 / 504.05 |
| Soak | Filesystem | 120s / 8 | 12,389 | 103.08 | 0 | 18.02 | 483.81 | 838.85 | 114.72 / 637.94 / 594.27 |
| Burst load | PostgreSQL 13.21 | 30s / 16 | 9,539 | 315.43 | 0 | 19.69 | 155.99 | 187.73 | 124.88 / 685.70 / 638.75 |
| Soak | PostgreSQL 13.21 | 60s / 8 | 12,455 | 207.51 | 0 | 7.31 | 198.44 | 286.87 | 241.78 / 949.72 / 931.27 |
| Webhook-only | Filesystem | 10s / 8 | 5,952 | 594.01 | 0 | 5.47 | 44.35 | 81.40 | 389.14 / 462.70 / 462.70 |
| SSE first event | PostgreSQL 13.21 | 10s / 4 | 18,105 | 1,810.32 | 0 | 2.06 | 3.73 | 4.88 | 315.72 / 323.03 / 323.03 |

Per-scenario p50/p95/p99 and the rest of the sample details are in [docs/performance.md](../../docs/performance.md#mixed-http-load-and-soak-results). Queue age at the start of the queue-saturation runs was 0 s, and the oldest queued age observed during the filesystem run was 1 s.

### Failure injection and recovery

| Scenario | Backend | Result |
| --- | --- | --- |
| Saturated queue, 200 jobs, 4 workers, 5 ms handler | Filesystem | Passed. Drained in 1,848 ms (108.23 jobs/s), 0 duplicates, 0 failures, snapshot capped at 100/100 |
| Saturated queue, 200 jobs, 4 workers, 5 ms handler | PostgreSQL | Passed. Drained in 348 ms (574.71 jobs/s), 0 duplicates, 0 failures, snapshot capped at 100/100 |
| Worker kill (`SIGKILL`) | Filesystem | Passed. Early claim blocked, lease expired after 1,084 ms, recovery worker completed on attempt 2 |
| Worker kill (`SIGKILL`) | PostgreSQL | Passed. Early claim blocked, lease expired after 1,091 ms, recovery worker completed on attempt 2 |
| Webhook flood at the default 120/minute limit | Filesystem | Passed. 140 requests: 120 accepted `202`, 20 rejected `429` with `Retry-After: 60`, 0 other errors, `/api/health` stayed `200` |
| Database interruption | PostgreSQL | Passed. Stop 114.15 ms. During outage `/api/health` was `200` (3.56 ms), `/api/health/ready` was `503` (3.67 ms) with three error checks, webhook returned a generic `503` with no credential leak. Start 134.98 ms, readiness recovered in 12 ms, post-recovery webhook `202`, pre-outage incident persisted |

### Defects found and fixed

1. Production standalone `isSameOrigin` compared browser `Origin` with the bind host in `request.url`, so `HOSTNAME=0.0.0.0` rejected login and all mutations with `403 Origin mismatch`. Fixed in `src/lib/http/same-origin.ts`.
2. Next standalone tracing omitted `pg-protocol/dist`, so PostgreSQL mode could not start inside the Docker image. Fixed with `outputFileTracingIncludes` in `next.config.ts`.
3. Concurrent first-time migrations from different namespaces raced on `causehound_schema_migrations` (`pg_type_typname_nsp_index`), reproduced 8/8 and fixed 8/8 with one schema-migration advisory lock in `src/lib/db/migrations.ts`.
4. `/api/metrics` and `/admin` ran every provider CLI probe on every request (1,482 ms per probe). Added a TTL cache (`CAUSEHOUND_PROVIDER_AVAILABILITY_TTL_MS`, default 30,000 ms) in `src/lib/metrics/provider-metrics.ts`.
5. File-backed `IncidentInbox.list` read all incident files sequentially. Switched to bounded parallel reads through `src/lib/concurrency.ts`.
6. `runWorkerLoop` left its 30-second drain timer alive, delaying CLI and chaos exits. Fixed in `src/lib/jobs/worker-loop.ts`.
7. The `pg` pool had no `error` listener, producing an uncaughtException dump when PostgreSQL stopped. Fixed in `src/lib/db/postgres.ts`.
8. Rate-limit backend failures escaped as an empty `500`. Rate-limit and login paths now fail closed with a generic `503`.

### Documented operating limits

- Filesystem mode lists every incident file, so `/inbox` and `/api/metrics` grow linearly with incident count. At about 3.7k incidents `/inbox` was about 0.5 s p50. Use PostgreSQL beyond low thousands.
- Provider availability is cached for 30 s by default.
- Default webhook limit is 120/minute per client scope and per tenant. With `CAUSEHOUND_TRUSTED_PROXY_HOPS=0` all callers share the `direct` scope.
- SSE is for a small number of long-lived admin streams. Rapid reconnect churn exhausted local client sockets, not server capacity.
- Peak RSS settled back to 244.5 MB after the PostgreSQL soak, consistent with V8 GC rather than retention.
- Single replica only. Multi-replica load and failover were not tested because first launch is single replica.
