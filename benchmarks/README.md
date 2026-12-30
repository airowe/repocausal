# Causehound benchmark cases

There are two groups of cases:

- **RC-01 through RC-05:** the original small synthetic fixtures used for the published Savant comparison.
- **RC-06 through RC-08:** sanitized source subsets derived from the user's local applications, each with a seeded defect documented in its README. These are benchmark fixtures, not upstream bugs and not claims about the applications' current behavior.
- **RC-09:** a synthetic missing-observation case. The producer omits a focused field, and a later presentation filter is the distractor. A presentation-only patch does not restore the field. This fixture trains that miss class; it is not an upstream bug.

Every case contains:

- `case.json`: ground truth and scoring metadata, outside the repository packed for the model.
- `repo/`: the failing repository, including its bug report and Vitest regression test.
- `fix.patch`: the known-good repair.

To validate the red-before/green-after contract without live model calls:

```bash
pnpm exec vitest run tests/integration/benchmark-fixtures.test.ts
```

Live Savant scoring still requires an authorized `pnpm benchmark --live ...` run. The new local-app-derived cases have no recorded live model results yet and must not be presented as measured model comparisons until one is run.
