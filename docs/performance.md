# Performance

## Measured production improvements

Environment: local macOS, Next.js 16.5.1 production build, Chromium via Playwright, 1440×900 viewport. These are single-machine measurements, not a statistical benchmark.

| Metric | Before | After | Change |
| --- | ---: | ---: | ---: |
| Warm server TTFB | 40–43 ms | 24–29 ms | ~35–40% lower |
| Compressed JavaScript | 325 KB | 273 KB | ~16% lower |
| Decoded JavaScript | 1.05 MB | 852 KB | ~19% lower |
| Browser JS heap | 18.2 MB | 16.1 MB | ~12% lower |
| Load event | 128 ms | 114 ms | ~11% lower |

Changes:

- Non-initial tabs and dialogs are dynamically imported so their code is requested only when opened.
- The production replay dataset is memoized in-process. Development and `CAUSEHOUND_DISABLE_DATA_CACHE=1` keep live filesystem reads.
- The initial causal graph remains eagerly loaded because it is the first screen.

Reproduce:

```bash
pnpm build
pnpm start --port 3200
pnpm perf:probe http://localhost:3200/
```

The probe reports navigation timing, resource transfer/decoded bytes, long tasks, heap, DOM nodes and the largest resources.

## Should the product be rewritten in Go or Rust?

The measured hot path does not justify a rewrite.

- Most end-to-end latency is network/model time, filesystem I/O, Git subprocesses, or the project's own test suite.
- Git is already native C.
- Savant latency dominates live analysis by orders of magnitude.
- The UI is interaction-heavy and benefits from TypeScript and React.
- Test execution should be isolated by an OS/container/VM boundary, not by the language of the orchestrator.

A native component becomes worthwhile for CPU-heavy work at much larger scale:

- parallel repository walking, hashing and token estimation,
- parsing very large diffs and blame graphs,
- sandbox supervision and resource limits,
- streaming multi-gigabyte artifacts.

A pragmatic split is TypeScript for the product surface and orchestration, with an optional Rust or Go worker for CPU-bound ingestion or a hardened sandbox supervisor. Measure before moving a boundary. The current 750K-token replay works without one.

## Additional hardening

- Repository file reads now use bounded concurrency (`CAUSEHOUND_SCAN_CONCURRENCY`, default 8, capped at 32). Serial and parallel scans are tested to produce identical manifests.
- `pnpm perf:bundle` enforces a 410 KB gzip budget across all client JavaScript chunks. CI runs it immediately after the production build.
- The budget is a regression gate, not a first-load measurement. The measured first-load transfer remains lower because not every route chunk is requested.

## Load, soak and chaos measurements

Measured December 21-22, 2026 against the single-replica self-hosted launch profile.

### Environment and target assumptions

| Item | Value |
| --- | --- |
| Machine | Local arm64 macOS |
| Runtime | Node v26.0.0, Next.js 16.5.3 standalone production server |
| Database | Optional local PostgreSQL 13.21 (Homebrew) for the PostgreSQL runs, filesystem for the filesystem runs |
| Topology | One Next server process on loopback, one PostgreSQL server |
| Load target declared for these runs | 16 concurrent mixed HTTP clients for burst load, 8 concurrent mixed clients for soak, 200 queued Huse jobs with 4 workers and a 5 ms handler |
| Mixed scenario weights | `health` 25, `ready` 20, `webhook` 30, `pages` 15, `metrics` 5, `inbox` 5 |
| Credentials | Test tokens in a disposable state directory, `CAUSEHOUND_RATE_LIMIT_PER_MINUTE=100000` for throughput runs |

The target is a small self-hosted team, so a few dozen concurrent API users plus webhook bursts is the relevant range. These are single-machine measurements with synthetic payloads. They are capacity evidence for that profile, not a statistical benchmark and not a test of multiple replicas.

### Running the harness

Start a production server, then run the load or soak test against it.

```bash
pnpm load:test --url http://127.0.0.1:3310 --scenario mixed \
  --concurrency 16 --duration 30 --warmup 2 \
  --webhook-secret "$CAUSEHOUND_WEBHOOK_SECRET" \
  --metrics-token "$CAUSEHOUND_METRICS_TOKEN" \
  --inbox-token "$CAUSEHOUND_INBOX_TOKEN" \
  --server-pid "$SERVER_PID" --label filesystem-load --out load.json
```

Scenarios are `health`, `ready`, `webhook`, `pages`, `metrics`, `inbox`, `stream` and `mixed`. The report contains requests per second, p50/p95/p99/max latency, error rate, status counts, per-scenario breakdowns, sampled server RSS and the Huse queue gauges scraped from `/api/metrics`. The command exits non-zero above `--max-error-rate` (default `0.01`) or above `--p95-budget-ms` when supplied.

Chaos scenarios run against queue backends and a running server:

```bash
pnpm chaos:test --scenario all --backend file
pnpm chaos:test --scenario queue-saturation --backend postgres --postgres-url "$CAUSEHOUND_TEST_POSTGRES_URL"
pnpm chaos:test --scenario worker-kill --backend postgres --postgres-url "$CAUSEHOUND_TEST_POSTGRES_URL"
pnpm chaos:test --scenario webhook-flood --base-url http://127.0.0.1:3312 --webhook-secret "$CAUSEHOUND_WEBHOOK_SECRET"
pnpm chaos:test --scenario db-interrupt --base-url http://127.0.0.1:3310 \
  --postgres-url "$CAUSEHOUND_TEST_POSTGRES_URL" --pg-data-dir "$PGDATA" --pg-log "$PGDATA.log" \
  --webhook-secret "$CAUSEHOUND_WEBHOOK_SECRET"
```

### Mixed HTTP load and soak results

| Run | Backend | Duration / concurrency | Requests | Req/s | Errors | p50 ms | p95 ms | p99 ms | Max ms | RSS start/peak/end MB |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Burst load | Filesystem | 30s / 16 | 5,207 | 169.46 | 0 | 28.69 | 427.57 | 607.85 | 2,355.22 | 114.98 / 504.05 / 504.05 |
| Soak | Filesystem | 120s / 8 | 12,389 | 103.08 | 0 | 18.02 | 483.81 | 838.85 | 2,410.88 | 114.72 / 637.94 / 594.27 |
| Burst load | PostgreSQL 13.21 | 30s / 16 | 9,539 | 315.43 | 0 | 19.69 | 155.99 | 187.73 | 1,953.66 | 124.88 / 685.70 / 638.75 |
| Soak | PostgreSQL 13.21 | 60s / 8 | 12,455 | 207.51 | 0 | 7.31 | 198.44 | 286.87 | 2,065.10 | 241.78 / 949.72 / 931.27 |
| Webhook-only | Filesystem | 10s / 8 | 5,952 | 594.01 | 0 | 5.47 | 44.35 | 81.40 | 225.14 | 389.14 / 462.70 / 462.70 |
| SSE first event | PostgreSQL 13.21 | 10s / 4 | 18,105 | 1,810.32 | 0 | 2.06 | 3.73 | 4.88 | 13.27 | 315.72 / 323.03 / 323.03 |

Per-scenario latency for the 30-second burst runs, in milliseconds:

| Scenario | Backend | Requests | p50 | p95 | p99 |
| --- | --- | ---: | ---: | ---: | ---: |
| health | Filesystem | 1,300 | 10.63 | 14.74 | 17.78 |
| ready | Filesystem | 1,040 | 27.38 | 85.89 | 100.03 |
| webhook | Filesystem | 1,560 | 45.20 | 474.13 | 637.93 |
| pages | Filesystem | 780 | 105.64 | 189.99 | 202.62 |
| inbox | Filesystem | 263 | 392.52 | 597.83 | 613.77 |
| metrics | Filesystem | 264 | 171.70 | 1,023.36 | 2,343.83 |
| health | PostgreSQL | 2,375 | 11.99 | 67.69 | 104.62 |
| ready | PostgreSQL | 1,900 | 10.19 | 102.65 | 123.99 |
| webhook | PostgreSQL | 2,880 | 13.03 | 87.29 | 118.09 |
| pages | PostgreSQL | 1,433 | 130.81 | 189.05 | 220.56 |
| inbox | PostgreSQL | 475 | 107.75 | 161.25 | 178.46 |
| metrics | PostgreSQL | 476 | 69.71 | 154.73 | 1,952.84 |

During the 120-second filesystem soak the filesystem store grew to about 3,700 stored incidents. `/inbox` and `/api/metrics` read every stored incident in filesystem mode, so their latency rose to about 0.45-0.50 s p50 by the end. The PostgreSQL runs stayed at 0.11-0.14 s for `/inbox` and 0.07-0.23 s for `/api/metrics` while holding similar volumes.

### Chaos results

| Scenario | Backend | Result | Evidence |
| --- | --- | --- | --- |
| Saturated queue (200 jobs, 4 workers, 5 ms handler) | Filesystem | Passed | Drained in 1,848 ms (108.23 jobs/s), 0 duplicates, 0 failures, snapshot capped at 100/100, oldest queued age observed 1 s, RSS 83.6-118.9 MB |
| Saturated queue (200 jobs, 4 workers, 5 ms handler) | PostgreSQL | Passed | Drained in 348 ms (574.71 jobs/s), 0 duplicates, 0 failures, snapshot capped at 100/100, RSS 89.4-100.4 MB |
| Worker kill | Filesystem | Passed | Victim worker killed with `SIGKILL`, early claim blocked, lease expired after 1,084 ms, recovery worker completed on attempt 2 |
| Worker kill | PostgreSQL | Passed | Victim worker killed with `SIGKILL`, early claim blocked, lease expired after 1,091 ms, recovery worker completed on attempt 2 |
| Webhook flood at the default 120/minute limit | Filesystem | Passed | 140 requests: 120 accepted `202`, 20 rejected `429` with `Retry-After: 60`, 0 other errors, `/api/health` still `200` |
| Database interruption | PostgreSQL | Passed | Stop 114.15 ms. During the outage `/api/health` was `200` in 3.56 ms, `/api/health/ready` was `503` in 3.67 ms with `incident-store`, `job-queue` and `coordination-store` in `error`, webhook returned `503` in 3.32 ms with the generic `RATE_LIMIT_UNAVAILABLE` body and no credential leak. Start 134.98 ms, readiness recovered in 12 ms, post-recovery webhook `202` in 15.47 ms and the pre-outage incident was still stored. |

### Defects found and fixed by this suite

| Defect | Fix | Tests |
| --- | --- | --- |
| Production standalone servers compare browser `Origin` with the bind host in `request.url`. With the Docker/Helm default `HOSTNAME=0.0.0.0`, token login and every mutating API returned `403 Origin mismatch` | [same-origin.ts](../src/lib/http/same-origin.ts) now compares the normalized `Origin` host with the request `Host` header and falls back to `request.url` when `Host` is absent | [same-origin.test.ts](../tests/unit/same-origin.test.ts) |
| Next standalone tracing copied `pg` symlinks but omitted `pg-protocol/dist`, so `import("pg")` failed inside the Docker image and PostgreSQL mode could not start | [next.config.ts](../next.config.ts) now includes the PostgreSQL runtime packages in `outputFileTracingIncludes` | [standalone-config.test.ts](../tests/unit/standalone-config.test.ts), verified with `import("pg")` inside the built image |
| Concurrent first-time migrations in different namespaces raced to create `causehound_schema_migrations` and failed with `duplicate key value violates unique constraint "pg_type_typname_nsp_index"` (reproduced 8/8 before, 0/8 after) | [migrations.ts](../src/lib/db/migrations.ts) holds one schema-migration advisory lock across all namespaces before creating the shared table | [migrations-pglite.test.ts](../tests/integration/migrations-pglite.test.ts) |
| `/api/metrics` and `/admin` probed every execution-provider CLI on every request (measured 1,482 ms for one probe, `/api/metrics` p50 about 1.48 s) | [provider-metrics.ts](../src/lib/metrics/provider-metrics.ts) adds a TTL cache (`CAUSEHOUND_PROVIDER_AVAILABILITY_TTL_MS`, default 30,000 ms, `0` disables) used by [the metrics route](../src/app/api/metrics/route.ts) and [the admin page](../src/app/admin/page.tsx) | [provider-metrics.test.ts](../tests/unit/provider-metrics.test.ts) |
| File-backed `IncidentInbox.list` read every incident file sequentially. At about 1.6k incidents `/inbox` p50 was 819 ms in a 16-client run | [store.ts](../src/lib/intake/store.ts) loads incident files with bounded concurrency through the shared [concurrency.ts](../src/lib/concurrency.ts) helper, which also replaces the duplicate helpers in ingestion and the job queue | [concurrency.test.ts](../tests/unit/concurrency.test.ts), [load-chaos.test.ts](../tests/integration/load-chaos.test.ts) |
| `runWorkerLoop` left its 30-second drain timeout timer alive after in-flight jobs settled, so CLI and chaos commands lingered for 30 s | [worker-loop.ts](../src/lib/jobs/worker-loop.ts) clears the timeout when the active jobs finish | [worker-loop.test.ts](../tests/unit/worker-loop.test.ts) |
| The `pg` pool had no `error` listener. Stopping PostgreSQL raised an uncaughtException dump in the server log | [postgres.ts](../src/lib/db/postgres.ts) logs a one-line `[postgres] idle client error` message without credentials | [postgres-pool.test.ts](../tests/unit/postgres-pool.test.ts) |
| When the rate-limit backend was unavailable, routes returned an empty `500` | [rate-limit.ts](../src/lib/http/rate-limit.ts) and [the login route](../src/app/api/auth/login/route.ts) fail closed with a generic `503` (`RATE_LIMIT_UNAVAILABLE` or `Authentication is temporarily unavailable.`) | [rate-limit.test.ts](../tests/unit/rate-limit.test.ts) |

### Operating limits

- **Filesystem mode is for low thousands of incidents.** `/inbox` and `/api/metrics` read every incident file in filesystem mode. Parallel reads keep that usable (about 0.4-0.5 s p50 at 1.6k-3.7k incidents) but the cost grows linearly. Use PostgreSQL for larger volumes or lower concurrency.
- **PostgreSQL pool defaults** are 10 connections, 5 s connect timeout and 10 s query timeout (`CAUSEHOUND_POSTGRES_POOL_SIZE`, `CAUSEHOUND_POSTGRES_CONNECT_TIMEOUT_MS`, `CAUSEHOUND_POSTGRES_QUERY_TIMEOUT_MS`).
- **Provider availability is cached for 30 seconds** by default. A newly installed provider CLI can take up to that long to appear in `/api/metrics` and `/admin`. Set `CAUSEHOUND_PROVIDER_AVAILABILITY_TTL_MS=0` to probe every request.
- **Webhook rate limits** default to 120 requests per minute per client scope and per tenant. With `CAUSEHOUND_TRUSTED_PROXY_HOPS=0` every caller shares the `direct` client scope, so set the trusted proxy hop count when running behind a proxy.
- **SSE connections are intended for a small number of long-lived admin streams.** Rapid reconnect churn can exhaust local ephemeral sockets on the client machine. One 10 s run at about 1,800 connections/second completed 18,105 streams with 0 errors, while repeated churn on the filesystem run produced client-side `TypeError: fetch failed` after tens of thousands of TCP connections. The server stayed healthy.
- **Memory peaks are V8 heap churn, not retention.** The PostgreSQL soak peaked at 949.72 MB and settled to 244.5 MB within 15 seconds of idle. The Helm chart's 2 GiB default memory limit covers the observed peak.
- **Single replica only.** No multi-replica load or failover test exists because the launch profile is single replica and file-backed coordination is not shared across pods.
