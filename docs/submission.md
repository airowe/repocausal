# Competition entry · draft for owner review

**Project** RepoCausal

**Target** Best Coding Application, also eligible for Grand Prize

**Status** Repository is public. X post and entry form are not done.

## Form fields

| Field | Draft |
| --- | --- |
| Project name | RepoCausal |
| Public repository | https://github.com/airowe/repocausal |
| X post | `[X_POST_URL]` |
| Team | `[NAMES_OR_SOLO]` |
| Country of residence | `[COUNTRY]` |
| Email | `[EMAIL]` |
| X handle | `[@HANDLE]` |

## Primary form description

We seeded a one-line regression in Zod. RepoCausal gave Savant 245 files in one 750,300-token request. It traced the symptom to a regex factory and proposed a diff that restored the upstream tree byte for byte. Explore the evidence graph, contrast retrieval and file-removal runs, and replay isolated verification. Five additional debugging cases include source, tests and scored outcomes.

## Alternate description focused on the five-case comparison

RepoCausal is a repository-scale root-cause engine. It packs a filtered, redacted repository and incident into one Savant request, reconstructs a cross-file causal chain, verifies every cited line, proposes a unified diff, and tests it in isolation. An interactive graph, context receipt, retrieval comparison, and offline Judge Mode make each diagnosis auditable. Across five cases, full context localized 5/5 root causes versus 3/5 for two-file retrieval and 0/5 with decisive evidence removed.

## Primary X post draft

> Eight characters fail. Nine pass. Why?
>
> We seeded a bug in Zod. In one 750,300-token request, Savant traced it to line 15. Its patch restored the upstream tree byte for byte.
>
> RepoCausal https://github.com/airowe/repocausal
> @subquadratic #BuiltWithSavant #contest

Attach `artifacts/replay.mp4` (not committed). Confirm eligibility, source rights and attribution.

## What the judges should notice

### Long-context use

The primary diagnosis is a single Savant request over the complete filtered repository. The 245-file Zod replay shows the intended scale. The five-case ablation removes the decisive file and root-cause localization falls from 5/5 to 0/5.

### Technical execution

- Strict structured output with a separate domain validator.
- Every evidence path and line range checked against the supplied context.
- Deterministic context receipts with repository and manifest hashes.
- Secret exclusion and content redaction.
- Patch verification in isolated copies only.
- Portable replay snapshots independent of later private cache writes.
- Typecheck, lint, unit, integration, production build, Playwright and a silent recording.

### Usefulness

A developer gets a diagnosis, inspectable causal graph, exact source evidence, alternative hypotheses, a patch, regression-test guidance, verification status, a retrieval comparison and exportable reports.

### Originality

The combination of whole-repository context, post-model evidence verification, counterfactual evaluation and a replayable judge experience makes the long-context claim inspectable rather than rhetorical.

## Honest limitations

- The scored fixtures are small. The Zod case is a seeded regression in real code, not an upstream bug.
- Retrieval is a two-file lexical baseline, not the strongest possible RAG system.
- One run per scored cell has no statistical confidence interval.
- Max-effort latency is minutes.
- Judge Mode replays the recorded Zod response from Savant. It does not call the API. Provenance is always labeled.
- In the execution gateway, only the local checkout and Docker have run for real. CI and device-cloud adapters are tested against a fake command runner.

## Pre-submission checklist

- [x] Public repository URL works without authentication.
- [x] README explains how Savant is used.
- [ ] Demo video or screenshots are attached to the X post.
- [ ] X post tags `@subquadratic` and includes `#BuiltWithSavant` and `#contest`.
- [ ] Entry form links match the repository and X post.
- [ ] Entrant eligibility is confirmed.
- [x] No API keys, private paths, or private repository content are committed.
- [ ] Final checks pass from a clean install.
- [ ] Submission is authorized by the owner.
