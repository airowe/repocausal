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
