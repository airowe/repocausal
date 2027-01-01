# Causehound

Repository-scale root-cause analysis for incidents that span files, services, and assumptions.

Causehound gives a configured model a deterministic package of the filtered repository, asks for a causal chain, checks every cited path and line range, proposes a unified diff, and tests eligible repairs only in isolated scratch checkouts.

[Website](https://causehound.com/) · [15-minute quickstart](docs/quickstart.md) · [SDLC onboarding](docs/sdlc.md) · [Measured comparisons](docs/results.md) · [90-second script](docs/demo-script.md)

> **750,300 input tokens. 245 files. One extra character.**
>
> We seeded a regression in Zod 4.6.7. In one request, Savant traced it to lines 14–16 of `core/regexes.ts`. Its proposed diff restored the upstream tree byte for byte. We checked the default validator and both boundary cases against the public API.

## Huse

Huse is Causehound's durable investigation agent. It moves an incident through grouping, analysis, local criticism, patch preparation, verification, and an explicit human approval gate. The CLI exposes it as `huse`, with `commander` kept as a compatibility alias.

## Run the offline demo

You need Node 22.13 or newer, pnpm, and Git. Replay mode does not need an API key.

```sh
pnpm install --frozen-lockfile
pnpm dev --hostname 127.0.0.1
```

Open [the investigation](http://127.0.0.1:3000), then choose **Judge mode** for a guided Zod replay in under 90 seconds.

- RC-02 follows a successful write into a stale profile read.
- Use the input switch to inspect recorded alternatives.
- Select a graph node to open its source.
- Choose Compare to inspect the scored runs.
- Export Markdown, JSON, or the context receipt.

A fixture badge marks a human-authored diagnosis.

## How we use Savant

One server-side [SubQ Responses](https://docs.subq.ai/using-the-api/generate-text/) request gives `subq-savant-1.4` an incident and a deterministic repository package. Savant returns a graph, evidence, alternative explanations, a unified diff, and regression checks under a strict schema. Causehound resolves citations against the actual input, caches results, and verifies eligible repairs locally. Retrieval and evidence-removal runs use independent calls.

The API key stays server-side. Repository content is fenced as untrusted data. Secret paths are excluded, and common credentials are redacted. Private repository material is sent only after explicit authorization.

## Investigation capabilities

### Causal analysis

- Interactive causal graph with verified cross-file evidence and a ranked causal-path walkthrough.
- Source inspector with exact line highlighting and repository evidence heat ranking.
- Hypothesis tournament that ranks explanations and links every supporting citation.
- Interactive hypothesis-to-evidence navigation.
- Directory-scale reporting from the CLI with `huse analyze-dir`, covering code, docs, ADRs, configs, tests and schemas with verified verbatim citations, ten fixed report sections and optional `--ask` questions.
- Context atlas showing token composition, largest files, and documentation/ADR surfaces.
- Mobile crash parsing, ProGuard symbolication, debug-artifact requirements, quarantined provider evidence, and Revyl/Expo execution adapters.

### Review, repair, and verification

- Proposed unified diff, regression recommendations, and isolated red-to-green verification.
- Autonomous local review with accept/review/reject decisions, risk scoring, findings, and a cross-case triage queue.
- Test impact map covering blast radius, impacted subsystems, protective tests, and the recommended command.
- Independent Savant patch critiques for cached repairs, displayed separately from deterministic local review.
- Isolated rollback simulator that generates a revert diff and verifies it red-to-green before proposing anything.
- Experimental execution gateway, CLI only. The local checkout has run red to green. The OCI adapter and production Docker image have been built and run locally, including a read-only-root container check. Revyl, Expo/EAS, CircleCI, and GitHub Actions adapters are tested against a fake runner only, and the external adapters require `--allow-external`. See [what is built](docs/provider-gateway.md).

### Context comparison and replay

- Side-by-side context arena for full, retrieval-limited, counterfactual, trace, and falsification replays.
- Context delta and repair tournament showing what each policy saw and which patch it produced.
- Local context-pressure simulator.
- Live request timing with cancellation.
- Shareable replay links for the case, workspace tab, and selected evidence.
- Markdown and JSON incident exports, including the review, context delta, repair tournament, and context receipt.
- Offline Judge Mode and a 750,300-token real-world scale replay.
- Local incident JSON import in the workspace through **Open JSON** (read in the browser, no upload).

### Integrations and operations

- Authenticated incident intake for Sentry, Datadog, PagerDuty, GitHub, Crashlytics, Bugsnag, OpenTelemetry, and generic reports.
- Signed-cookie inbox, role-based status lifecycle, retention audit, and investigation handoff.
- GitHub App authentication with installation-token caching, an admin repository picker, a `CodeHost` seam, and an isolated branch-to-draft-PR publication workflow.
- Ownership lookup from the CLI for git blame, CODEOWNERS, rollback candidates, and a notification draft.
- Air-gapped execution policy, audit exports, and a hardened Helm chart for self-hosted deployment.
- Local MCP stdio server exposing repository scan, the investigate repair loop, publication preview, incident review, isolated patch verification, ownership, provider listing, audit export, tenant-scoped causal memory search, operator practice memory, cross-repository dependency tracing and cached-analysis discovery. See [Agent setup and prompt recipes](docs/agents.md).
- Minimal VS Code extension that registers the local MCP server through VS Code's MCP provider API and opens the local investigation surfaces.

## Measured five-case comparison

We ran five deterministic debugging repositories with the same model and instruction contract, one run per cell.

| Mode | Root cause | Evidence recall | Causal coverage | Patch applicable | Tests |
| --- | ---: | ---: | ---: | ---: | ---: |
| Full context | 100% | 100% | 90% | 100% | 100% |
| Retrieval, 2 files | 60% | 53% | 75% | 100% | 100% |
| Counterfactual, decisive file removed | 0% | 65% | 75% | 20% | 20% |

Treat these results as directional because the fixtures are small and each cell has one run. On RC-01, the retrieval baseline scored higher overall because it returned less extraneous evidence. See [evaluation](docs/evaluation.md) and [paired results](docs/results.md).

## Put it in the delivery loop

After the offline demo, run `pnpm cli onboard --repo ./my-project` for a local readiness check and the next commands. The workspace **Connect** page shows the developer, agent, CI and company paths. A team can copy `examples/github/causehound-investigate.yml`; that workflow investigates only on `workflow_dispatch` and never publishes. See [SDLC onboarding](docs/sdlc.md).

## Local use

### Offline workflows

```sh
pnpm cli scan benchmarks/RC-02-cache-invalidation/repo --json
pnpm build:cli
dist/cli.js --help
dist/cli.js review data/demo/RC-02.json
pnpm tsx scripts/verify-scale.ts
pnpm tsx scripts/replay.ts
pnpm benchmark:offline --published --verify-patches
pnpm cli ownership . --file src/lib/hash.ts --lines 1-5
pnpm cli env redgreen benchmarks/RC-02-cache-invalidation/repo --patch benchmarks/RC-02-cache-invalidation/fix.patch --test-command 'vitest run --config "$CAUSEHOUND_PROJECT_ROOT/vitest.benchmark.config.ts" --root .' --cleanup
```

`env redgreen` runs the command you provide as your own user. Use it only with code you trust.

### Live analysis

Provide `CAUSEHOUND_MODEL_API_KEY` or `SUBQ_API_KEY` to the server process through your secret manager. Set `CAUSEHOUND_MODEL_BASE_URL` and `CAUSEHOUND_MODEL` for any OpenAI-compatible provider; blank values keep the SubQ Savant defaults. Check billing first, inspect the repository and report for confidential data, and authorize only material you can share with that provider.

```sh
pnpm cli analyze ./my-project --bug "Profile returns the old email after an update" --authorize --verify-patch --out incident.json
pnpm cli analyze-dir ./my-project --ask "how does caching work?" --authorize --out directory-report.json
```

`analyze-dir` produces a thorough report across Inventory, Architecture, Behavior, Data, Operations, Quality, Security, Documentation, Dependencies and Gaps. Every finding carries a certainty label and verifiable file, line, verbatim quote and check step. Add `--json` for the full structured report, `--brief` for a shortened view or `--ask` for natural-language questions. See [Directory analysis](docs/analyze-dir.md).

Use `--offline` in place of `--authorize` for a cache-only run. For local browser analysis, launch with `CAUSEHOUND_ROOT` set to the directory containing authorized repositories and use a relative repository path. **New analysis** can run the same repair loop as `huse investigate` when the operator supplies a trusted test command. Leave that variable and credentials unset on a public demo. The applicability checker runs in scratch space, and only reviewed benchmark tree pairs can run the fixed benchmark tests.

### Connect a coding agent

The local MCP server exposes repository scan, the investigate repair loop, publication preview, incident review, isolated patch verification, ownership, audit export, causal-memory search, operator practice memory, cached-analysis discovery, provider listing and cross-repository dependency tracing. Build the CLI once and point your MCP client at the absolute path:

```sh
pnpm build:cli
node dist/cli.js mcp serve
```

Client configurations for Claude Code, Codex, Cursor and VS Code/Copilot, plus copy-paste prompt recipes, are in [Agent setup and prompt recipes](docs/agents.md). MCP `investigate` can start the CLI repair loop. A live call requires `authorizeRemoteAnalysis: true` and a server-side model key. Publication still needs human approval.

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
benchmarks              eight failing repositories with ground truth and known-good repairs
scripts                 CLI, benchmark, replay, reporting, scale, smoke and recording
docs                    architecture, evaluation, results, competition, demo, submission
```

## Development checks

```sh
pnpm typecheck && pnpm lint && pnpm test
pnpm exec playwright install chromium
pnpm test:e2e
pnpm build && pnpm start
```

Load, soak and failure-injection checks against a running server:

```sh
pnpm load:test --url http://127.0.0.1:3000 --scenario mixed --duration 30
pnpm chaos:test --scenario queue-saturation --backend file
```

Measured results and operating limits are in [performance](docs/performance.md#load-soak-and-chaos-measurements).

## Deployment

Deploy the repository with Node and its `data` and `benchmarks` directories. For a replay-only server, use the container recipe. It needs no key or cache.

```sh
docker build -t causehound .
docker run --rm -p 127.0.0.1:3000:3000 causehound
```

## Documentation

- [Architecture](docs/architecture.md)
- [Evaluation](docs/evaluation.md)
- [Demo script](docs/demo-script.md)
- [Integrations](docs/integrations.md)
- [CLI reference](docs/cli.md)
- [MCP server](docs/mcp.md)
- [Directory analysis](docs/analyze-dir.md)
- [Agent setup and prompt recipes](docs/agents.md)
- [Provider gateway](docs/provider-gateway.md)
- [Performance](docs/performance.md)
- [Competitive landscape](docs/competitive-landscape.md)
- [Roadmap](docs/roadmap.md)
- [Known gaps](docs/gaps.md)
- [Feature plan](docs/feature-brainstorm.md)
- [Demos](docs/demos.md)
- [Competition notes](docs/competition.md)
- [Submission draft](docs/submission.md)
- [Progress tracker](docs/progress.md)
- [DPA template](docs/dpa.md)

## Technology and data

Built with Next.js, React, Tailwind, React Flow, Radix, Lucide, Commander, Zod, Vitest, and Playwright. The scale case uses a modified copy of [Zod](https://github.com/colinhacks/zod) under its [MIT license](docs/ZOD-LICENSE). The seeded defect belongs to this experiment.

## License

Causehound is released under the MIT license. See [`LICENSE`](LICENSE).
