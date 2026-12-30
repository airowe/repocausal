# Evaluation protocol

Run `pnpm tsx scripts/replay.ts` to restore portable analyses and independently check proposed diffs. Run `pnpm benchmark:offline --published --verify-patches`, then `pnpm tsx scripts/report.ts`. See [paired results](results.md). Private cache entries take precedence during development. Run from a clean checkout to reproduce the distributed selection.

## Cases and controls

Each fixture has a bug report, source, distractors and a failing Vitest regression inside repo/. The adjacent case.json and fix.patch supply scoring and repair controls. They are never packed. RC-01 checks environment precedence, RC-02 checks stale reads after mutation, RC-03 checks civil dates in America/New_York, RC-04 combines checkout switches and RC-05 changes a persisted field. RC-09 checks a missing producer observation whose later presentation filter is only a distractor.

The three conditions use the same model, schema and core instructions. A short instruction identifies which context was supplied. Full context includes all accepted files. Retrieval ranks files by deterministic lexical matches and retains two. Counterfactual removes the expected root file. Mode guidance differs, so the experiment does not isolate token count alone. The latter condition is a negative control for localization. A missing file cannot earn a verified citation. It can still be inferred or worked around.

## Scoring

- Root accuracy means path equality with overlapping line ranges. It is a localization measure. Evidence precision divides matching citations by returned validated citations. Recall divides distinct matched reference ranges by expected ranges. Reference sets are incomplete and useful extra citations can reduce precision.
- Causal coverage is the proportion of reference hops with a node matching the token similarity threshold in scoring.ts. It does not verify edge direction or prove causality.
- Application means Git accepted the diff in a temporary copy. Verified fix means a recorded failing baseline and passing repaired suite. No test execution earns no verified-fix credit. Reviewed alternative snapshots are eligible regardless of condition. A passing test may miss architectural problems.
- Usage is from the provider. Receipt token counts are estimates. Latency measures the API exchange and excludes verification. Dollar cost is unavailable. The raw ledger includes failed attempts and separate experiments. Report rows contain only validated outputs, so a valid row is not an estimate of endpoint reliability.
- These are small designed cases, a weak lexical baseline, few repeats and one model. Results cannot establish superiority over optimized retrieval or smaller models. On RC-02 the store write-through alternative also passes. The difference concerns responsibility for invalidation and evidence coverage.

## Scale and ablations

`pnpm tsx scripts/scale.ts --scan` copies the installed MIT-licensed Zod 4.6.7 v4 sources into private scratch space and seeds an off-by-one error in core/regexes.ts at line 15. The unmodified source, solution and scoring rule stay outside the pack. This is a seeded regression in real code, not an upstream bug. The Zod test checks a reproduction of the mutated expression and the upstream public API. Separately, pnpm tsx scripts/verify-scale.ts applies the recorded diff in a temporary directory and requires byte equality with a pinned upstream tree before executing the repaired public API. It checks eight, nine and default-length inputs. Scale v2 uses low reasoning effort in both arms with an explicit instruction to supply concrete test paths. It is reported separately.

## Controlled live runs

After confirming billing, use `pnpm benchmark --live --verify-patches --max-calls 15`. Restrict with --cases and --modes. Use `pnpm tsx scripts/experiments.ts --cases RC-02 --critic` for offline variant replay. A live experiment additionally requires --live --confirm-free and a maximum call count. The trace and falsification prompts are separate primary diagnoses. The critic receives the baseline candidate in a separate request. Failures stop the experiment. The initial 38-attempt guard uses atomic local slots, including timeouts. Do not delete that state during a sprint.

## Recorded five-case results

Five deterministic fixtures, `subq-savant-1.4`, one Savant run per case and mode.

| Mode | Root cause | Evidence recall | Causal coverage | Patch applicable | Tests |
| --- | ---: | ---: | ---: | ---: | ---: |
| Full context | 100% | 100% | 90% | 100% | 100% |
| Retrieval, 2 files | 60% | 53% | 75% | 100% | 100% |
| Counterfactual, decisive file removed | 0% | 65% | 75% | 20% | 20% |

All 15 structured outputs were valid. Full context averaged about 1,486 provider input tokens, retrieval about 801, and counterfactual about 1,351. Latency was long and variable.

| Case | Mode | Root cause | Evidence P | Evidence R | Causal | Patch | Tests | Input tokens | Latency |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| RC-01 | counterfactual | 0.0% | 25.0% | 66.7% | 100.0% | no | 0.0% | 1515 | 151s |
| RC-01 | full-context | 100.0% | 50.0% | 100.0% | 75.0% | yes | 100.0% | 1600 | 121s |
| RC-01 | retrieval | 100.0% | 100.0% | 66.7% | 100.0% | yes | 100.0% | 785 | 97s |
| RC-02 | counterfactual | 0.0% | 37.5% | 50.0% | 50.0% | no | 0.0% | 1346 | 121s |
| RC-02 | full-context | 100.0% | 66.7% | 100.0% | 75.0% | yes | 100.0% | 1509 | 33s |
| RC-02 | retrieval | 0.0% | 50.0% | 50.0% | 25.0% | yes | 100.0% | 855 | 179s |
| RC-03 | counterfactual | 0.0% | 28.6% | 66.7% | 50.0% | no | 0.0% | 1217 | 174s |
| RC-03 | full-context | 100.0% | 42.9% | 100.0% | 100.0% | yes | 100.0% | 1364 | 285s |
| RC-03 | retrieval | 100.0% | 75.0% | 66.7% | 100.0% | yes | 100.0% | 821 | 171s |
| RC-04 | counterfactual | 0.0% | 37.5% | 66.7% | 100.0% | yes | 100.0% | 1399 | 107s |
| RC-04 | full-context | 100.0% | 42.9% | 100.0% | 100.0% | yes | 100.0% | 1515 | 111s |
| RC-04 | retrieval | 0.0% | 33.3% | 33.3% | 75.0% | yes | 100.0% | 771 | 171s |
| RC-05 | counterfactual | 0.0% | 60.0% | 75.0% | 75.0% | no | 0.0% | 1277 | 217s |
| RC-05 | full-context | 100.0% | 50.0% | 100.0% | 100.0% | yes | 100.0% | 1443 | 91s |
| RC-05 | retrieval | 100.0% | 50.0% | 50.0% | 75.0% | yes | 100.0% | 774 | 138s |

The strongest signal is localization. Full context found 5/5 root causes, retrieval found 3/5, and removing the decisive file produced 0/5. Retrieval still succeeded on RC-01, RC-03 and RC-05. On RC-01 it scored higher overall because it cited less extraneous evidence. That nuance stays in the report.

The counterfactual is a negative control, not proof that the model cannot infer. RC-04 still produced an applicable passing patch without the true root-cause file. Tests alone can be satisfied without the correct causal location.

## Verified Zod scale replay

`data/scale/full-context.json` records a seeded off-by-one regression in the MIT-licensed Zod 4.6.7 v4 source tree. The snapshot is 245 files and 750,300 provider input tokens. Savant cited `core/regexes.ts:14–16` with a verified root cause.

`pnpm tsx scripts/verify-scale.ts` applies the recorded diff in a temporary copy and requires the repaired tree to match the pinned upstream digest before executing anything. It then exercises the public API for eight, nine and default-length inputs. The result was red to green, and the restored tree hash matched. This is a seeded regression in real code, not an upstream Zod bug.

Two retrieval attempts around the scale case failed schema validation, one for empty regression paths and one for a zero root line. One full-context attempt timed out. Those attempts are in the ledger and do not contribute to the five-case averages. The successful replay is separated from the scored fixtures.

## API accounting

- `data/api-call-ledger.jsonl` has 39 entries, including timeouts, invalid outputs, repeats, smoke, scale, prompt-variant and critic work.
- The default guard, and the original sprint ceiling, is 38. The owner later authorized use while Savant is free, so this session set `CAUSEHOUND_MAX_REQUESTS=60`. `.causehound/requests` now holds 42 reservations for concurrent, aborted or in-flight work.
- New requests stopped with a fifteen-minute buffer before the conservative midnight cutoff. No call was made after that point.
- No further live requests were made during documentation and QA.
- The promotion banner gave a free Savant cutoff of `2026-12-14T08:00:00Z`. Paid usage also qualifies. No paid usage was intentionally incurred.

## Missing-observation training, December 27, 2026

A live public-issue pass blamed a later iOS row filter after full-repository packing truncated away the snapshot producer, then a subdirectory pack hid that producer entirely. Prompt `causehound.prompt.v2` now requires tracing a reported omission to the earliest producer. Truncated full-context packing keeps incident-related files. RC-09 encodes the miss class: the known-good producer recovery fails before the patch and passes after it, and a presentation-only patch still fails. No new live Savant score is claimed for RC-09. Published RC-01 through RC-05 offline replay still reads the prompt-v1 cache entries.

## Live swipe historical bug, December 28, 2026

An authorized live pass on public `airowe/swipe` used the parent of `8191022` plus that commit's regression tests. Savant cited `packages/swipe/server/src/extract.ts:267-323` and proposed a one-file classifier repair. Disposable `bun test src/extract.spec.ts` failed 10 before the patch and passed 82 after it. This is one historical bug, not a scored RC fixture.

## TDD verification, December 28, 2026

Causehound treats an operator-supplied trusted command as the repair oracle for `investigate --run-tests`. Isolated checkouts copy the source repository's own `node_modules` so a real project test can resolve its dependencies.

The existing swipe model patch was replayed through that path with no new Savant call. Baseline: 72 pass, 10 fail. Red/green: 10 fail before, 82 pass after. Local review of `rc-7ed6d98f8b65ca` moved from `REVIEW` 20/100 to `ACCEPT` 0/100 once that verification was attached. This measures execution of the existing repair. It is not a new live diagnosis.

The investigation loop is: understand the bug, write failing tests that prove the required behavior, apply the source fix, run the focused command and optionally the full suite in an isolated environment, then attach that evidence to the draft pull request.

## Live swipe repair loop, December 28, 2026

A second authorized live pass on public `airowe/swipe` used the parent of `8191022` without that commit's regression tests. Savant cited `packages/swipe/server/src/extract.ts:289-323`, wrote six new tests, and proposed a one-file classifier repair. After the test patch, the three accept cases failed. After the source patch, all six new tests passed and Causehound's isolated full `bun test` run passed. This is one historical bug, not a scored RC fixture. No pull request was opened.
