# Evaluation protocol

Run `pnpm tsx scripts/replay.ts` to restore portable analyses and independently check proposed diffs. Run `pnpm benchmark:offline --published --verify-patches`, then `pnpm tsx scripts/report.ts`. See [paired results](results.md). Private cache entries take precedence during development. Run from a clean checkout to reproduce the distributed selection.

## Cases and controls

Each fixture has a bug report, source, distractors and a failing Vitest regression inside repo/. The adjacent case.json and fix.patch supply scoring and repair controls. They are never packed. RC-01 checks environment precedence, RC-02 checks stale reads after mutation, RC-03 checks civil dates in America/New_York, RC-04 combines checkout switches and RC-05 changes a persisted field.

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
