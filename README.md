# RepoCausal

**750,300 input tokens. 245 files. One extra character.** We seeded a regression in Zod 4.6.7. In one request Savant traced it to lines 14–16 of core/regexes.ts. Its proposed diff restored the upstream tree byte for byte. The default validator and both boundary cases were checked against the public API.

[Measured comparisons](docs/results.md) · [90-second script](docs/demo-script.md)

## Run the offline demo

Use Node 22.13+ or 24, pnpm and Git. No key is needed for replay.

```sh
pnpm install --frozen-lockfile
pnpm dev --hostname 127.0.0.1
```

Open [the investigation](http://127.0.0.1:3000). Choose **Judge mode** for a guided Zod replay in under 90 seconds. RC-02 follows a successful write into a stale profile read. Use the input switch to inspect recorded alternatives. Select a graph node for source. Compare opens the scored runs. Export Markdown, JSON or the context receipt. A fixture badge identifies a human-authored diagnosis.

## How we use Savant

One server-side [SubQ Responses](https://docs.subq.ai/using-the-api/generate-text/) request gives subq-savant-1.4 an incident and a deterministic repository package. Savant returns a graph, evidence, alternative explanations, a unified diff and regression checks under a strict schema. RepoCausal resolves citations against the actual input, caches results and verifies eligible repairs locally. Retrieval and evidence-removal runs are independent calls. No second model supplies the primary answer.

## Local use

```sh
pnpm cli scan benchmarks/RC-02-cache-invalidation/repo --json
pnpm build:cli
dist/cli.js --help
pnpm tsx scripts/verify-scale.ts
pnpm tsx scripts/replay.ts
pnpm benchmark:offline --published --verify-patches
```

For live analysis, provide SUBQ_API_KEY to the server process through your secret manager. Check billing first. Inspect the repository and report for confidential data. Only authorize material you can share with SubQ.

```sh
pnpm cli analyze ./my-project --bug "Profile returns the old email after an update" --authorize --verify-patch --out incident.json
```

Repeat with --offline in place of --authorize for a cache-only run. For local browser analysis launch with REPOCAUSAL_ROOT set to the directory containing authorized repositories. Use a relative repository path. Leave that variable and credentials unset on a public demo. The verifier checks applicability in scratch space. Only reviewed benchmark tree pairs can run tests.

## Checks and deployment

```sh
pnpm typecheck && pnpm lint && pnpm test
pnpm exec playwright install chromium
pnpm test:e2e
pnpm build && pnpm start
```

Deploy the repository with Node and its data and benchmarks directories. Use the container recipe for a replay-only server. Cache and API calls are unnecessary on that server.

[Architecture](docs/architecture.md) · [Evaluation](docs/evaluation.md) · [Demo](docs/demo-script.md) · [Competition](docs/competition.md) · [Submission draft](docs/submission.md) · [Progress](docs/progress.md)

Built with Next.js, React, Tailwind, React Flow, Radix, Lucide, Commander, Zod, Vitest and Playwright. The scale case uses a modified copy of [Zod](https://github.com/colinhacks/zod) under its [MIT license](docs/ZOD-LICENSE). The seeded defect belongs to this experiment.
