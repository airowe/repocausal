# RepoCausal

**750,300 input tokens. 245 files. One extra character.** We seeded a regression in Zod 4.6.7. In one request Savant traced it to lines 14–16 of `core/regexes.ts`. Its proposed diff restored the upstream tree byte for byte. The default validator and both boundary cases were checked against the public API.

[Measured comparisons](docs/results.md) · [90-second script](docs/demo-script.md)

RepoCausal is a repository-scale root-cause analysis engine built for Subquadratic's Contextmaxxing Competition. It gives Savant the whole filtered repository in one request, asks for a causal chain, verifies every cited path and line range, proposes a unified diff, and tests eligible repairs only in isolated scratch checkouts.

## Huse

Huse is RepoCausal's durable investigation agent. It advances an incident through grouping, analysis, local criticism, patch preparation, verification and an explicit human approval gate. The CLI exposes it as `huse`, with `commander` kept as a compatibility alias.

## Run the offline demo

Use Node 22.13+ or 24, pnpm and Git. No key is needed for replay.

```sh
pnpm install --frozen-lockfile
pnpm dev --hostname 127.0.0.1
```

Open [the investigation](http://127.0.0.1:3000). Choose **Judge mode** for a guided Zod replay in under 90 seconds. RC-02 follows a successful write into a stale profile read. Use the input switch to inspect recorded alternatives. Select a graph node for source. Compare opens the scored runs. Export Markdown, JSON or the context receipt. A fixture badge identifies a human-authored diagnosis.

## How we use Savant

One server-side [SubQ Responses](https://docs.subq.ai/using-the-api/generate-text/) request gives `subq-savant-1.4` an incident and a deterministic repository package. Savant returns a graph, evidence, alternative explanations, a unified diff and regression checks under a strict schema. RepoCausal resolves citations against the actual input, caches results and verifies eligible repairs locally. Retrieval and evidence-removal runs are independent calls. No second model supplies the primary answer.

The API key stays server-side. Repository content is fenced as untrusted data. Secret paths are excluded and common credentials are redacted. Private repository material is sent only after explicit authorization.

## Investigation features

- Interactive causal graph with verified cross-file evidence and a ranked causal-path walkthrough.
- Source inspector with exact line highlighting and repository evidence heat ranking.
- Hypothesis tournament that ranks explanations and links every supporting citation.
- Proposed unified diff, regression recommendations and isolated red-to-green verification.
- Autonomous local review with accept/review/reject decisions, risk scoring, findings and a cross-case triage queue.
- Test impact map covering blast radius, impacted subsystems, protective tests and the recommended command.
- Side-by-side context arena for full, retrieval-limited, counterfactual, trace and falsification replays.
- Context delta and repair tournament showing what each policy saw and which patch it produced.
- Context atlas showing token composition, largest files, and documentation/ADR surfaces, plus a local context-pressure simulator.
- Interactive hypothesis-to-evidence navigation and live request timing with cancellation.
- Independent Savant patch critiques for cached repairs, displayed separately from the deterministic local review.
- Mobile crash parsing, ProGuard symbolication, debug-artifact requirements, quarantined provider evidence, and Revyl/Expo execution adapters.
- Air-gapped execution policy, audit exports, and a hardened Helm chart for self-hosted deployment.
- A local MCP stdio server exposing repository scan, incident review, ownership, provider listing, audit export and tenant-scoped causal memory search.
- A minimal VS Code extension that launches the MCP server and opens the local investigation surfaces.
- An isolated rollback simulator that generates a revert diff and verifies it red-to-green before proposing anything.
- Authenticated incident intake for Sentry, Datadog, PagerDuty, GitHub, Crashlytics, Bugsnag, OpenTelemetry and generic reports, with a signed-cookie inbox, role-based status lifecycle, retention audit and investigation handoff.
- GitHub App authentication with installation-token caching, an admin repository picker, a `CodeHost` seam, and an isolated branch-to-draft-PR publication workflow.
- Ownership lookup from the CLI: git blame, CODEOWNERS, rollback candidates and a notification draft. Nothing is sent or reverted.
- Experimental execution gateway, CLI only. The local checkout and Docker have run red to green for real. Revyl, Expo/EAS, CircleCI and GitHub Actions adapters are tested against a fake runner only, and the external ones need `--allow-external`. See [what is built](docs/provider-gateway.md).
- Shareable replay links for case, workspace tab and selected evidence.
- Markdown and JSON incident exports, including the review, context delta, repair tournament and context receipt.
- Offline Judge Mode and a 750,300-token real-world scale replay.

## Measured five-case comparison

Five deterministic debugging repositories, the same model and instruction contract, one run per cell.

| Mode | Root cause | Evidence recall | Causal coverage | Patch applicable | Tests |
| --- | ---: | ---: | ---: | ---: | ---: |
| Full context | 100% | 100% | 90% | 100% | 100% |
| Retrieval, 2 files | 60% | 53% | 75% | 100% | 100% |
| Counterfactual, decisive file removed | 0% | 65% | 75% | 20% | 20% |

Small fixtures and one run per cell make this directional, not statistically conclusive. On RC-01 the retrieval baseline scored higher overall because it returned less extraneous evidence. See [evaluation](docs/evaluation.md) and [paired results](docs/results.md).

## Local use

```sh
pnpm cli scan benchmarks/RC-02-cache-invalidation/repo --json
pnpm build:cli
dist/cli.js --help
dist/cli.js review data/demo/RC-02.json
pnpm tsx scripts/verify-scale.ts
pnpm tsx scripts/replay.ts
pnpm benchmark:offline --published --verify-patches
pnpm cli ownership . --file src/lib/hash.ts --lines 1-5
pnpm cli env redgreen benchmarks/RC-02-cache-invalidation/repo --patch benchmarks/RC-02-cache-invalidation/fix.patch --test-command 'vitest run --config "$REPOCAUSAL_PROJECT_ROOT/vitest.benchmark.config.ts" --root .' --cleanup
```

`env redgreen` runs the command you give it as your own user. Use it only with code you trust.

For live analysis, provide `SUBQ_API_KEY` to the server process through your secret manager. Check billing first. Inspect the repository and report for confidential data. Only authorize material you can share with SubQ.

```sh
pnpm cli analyze ./my-project --bug "Profile returns the old email after an update" --authorize --verify-patch --out incident.json
```

Repeat with `--offline` in place of `--authorize` for a cache-only run. For local browser analysis launch with `REPOCAUSAL_ROOT` set to the directory containing authorized repositories. Use a relative repository path. Leave that variable and credentials unset on a public demo. The verifier checks applicability in scratch space. Only reviewed benchmark tree pairs can run tests.

## Project map

```text
src/lib/ingestion       scan, filtering, redaction, token estimate, context packing
src/lib/analysis        Savant client, prompt, JSON Schema, evidence and patch verification
src/lib/benchmark       reviewed snapshots and deterministic scoring
src/lib/intake          webhook normalization, deduplication and the incident inbox
src/lib/ownership       git blame, CODEOWNERS, rollback candidates
src/lib/environments    private red/green checkouts for trusted commands
src/lib/execution       experimental provider gateway and adapters
src/lib/persistence     private cache and portable replay storage
src/lib/demo            replay loading and fixture construction
src/components          investigation workspace, graph, inspector, Judge Mode, live analysis
benchmarks              five failing repositories with ground truth and known-good repairs
scripts                 CLI, benchmark, replay, reporting, scale, smoke and recording
docs                    architecture, evaluation, results, competition, demo, submission
```

## Checks and deployment

```sh
pnpm typecheck && pnpm lint && pnpm test
pnpm exec playwright install chromium
pnpm test:e2e
pnpm build && pnpm start
```

Deploy the repository with Node and its `data` and `benchmarks` directories. For a replay-only server, use the container recipe. It needs no key or cache.

```sh
docker build -t repocausal .
docker run --rm -p 127.0.0.1:3000:3000 repocausal
```

[Architecture](docs/architecture.md) · [Evaluation](docs/evaluation.md) · [Demo](docs/demo-script.md) · [Integrations](docs/integrations.md) · [MCP](docs/mcp.md) · [DPA template](docs/dpa.md) · [Provider gateway](docs/provider-gateway.md) · [Competitive landscape](docs/competitive-landscape.md) · [Roadmap](docs/roadmap.md) · [Gaps](docs/gaps.md) · [Feature plan](docs/feature-brainstorm.md) · [Performance](docs/performance.md) · [Demos](docs/demos.md) · [Competition](docs/competition.md) · [Submission draft](docs/submission.md) · [Progress](docs/progress.md)

Built with Next.js, React, Tailwind, React Flow, Radix, Lucide, Commander, Zod, Vitest and Playwright. The scale case uses a modified copy of [Zod](https://github.com/colinhacks/zod) under its [MIT license](docs/ZOD-LICENSE). The seeded defect belongs to this experiment.

## License

RepoCausal is released under the MIT license. See [`LICENSE`](LICENSE).
