# Directory analysis (`huse analyze-dir`)

`huse analyze-dir <dir>` produces a thorough, evidence-grounded report about a directory or a single file: what is there, what it does, how it fits together, and where the real problems are.

It works at any scale: one file, a package, a feature area, or a whole repository. Code and prose are equal first-class subjects, so READMEs, ADRs, specs, comments, tests, configuration, JSON/YAML and docs are read and cited alongside source files.

```sh
huse analyze-dir src/
huse analyze-dir src/ --ask "how does caching work?"
huse analyze-dir ./my-project --ask "how does caching work?" --ask "what is untested?" --authorize --out report.json
huse analyze-dir ./my-project --json --offline
huse analyze-dir ./my-project --brief
```

`pnpm cli analyze-dir ...` and the built `dist/cli.js analyze-dir ...` expose the same command.

## Options

| Option | Meaning |
| --- | --- |
| `--ask <question>` | Question to answer from the evidence. Repeatable. Every asked question is answered in the report. Question text is redacted before it is sent or cached, and participates in the cache key. |
| `--json` | Print the complete `DirectoryReport` as JSON to stdout. No other text is written to stdout. |
| `--brief` | Print a shortened human-readable report: summary, question answers and finding titles, without quote blocks or the file inventory. It does not change what the model analyzes or what `--json` / `--out` contain. |
| `--out <file>` | Write the complete JSON report to a file. Combined with `--json`, both happen. |
| `--offline` | Replay from cache only. Fails with a clear error when no cached report matches; no network request is made. |
| `--authorize` | Authorize sending the packed directory context to SubQ when the cache misses. Without it, a cache miss fails with an explicit authorization error. |

## Pipeline

1. **Scan and filter.** Directories use `scanRepository`; a single file uses `scanSingleFile`. Both apply the same safeguards: symbolic links are not followed, secret-bearing paths are refused, binary and generated files are excluded, ignored and dependency/build paths are skipped, and credentials in content are redacted before anything is sent.
2. **Pack full context.** `packRepositoryContext` renders one fenced context block with an explicit untrusted-data boundary and a context receipt containing included files, exclusions, redaction count, token estimate and hashes.
3. **Ask the configured model once.** The request uses the shared structured client (`requestSavantStructured`), the configured model (default `subq-savant-1.4`), and a strict JSON Schema named `causehound_directory_report`. The API key stays server-side.
4. **Validate and verify.** The structured response is parsed with Zod and every citation is checked against the exact files supplied to the model. See [Evidence verification](#evidence-verification).
5. **Cache the verified report.** The cache key covers the report kind, repository hash, context manifest, packing strategy, asked questions, model, prompt version and schema version. When operator memory is on, the key also includes the current practice and codebase digests and the tenant when it is not `default`. Cached reports are re-verified against the current included files before replay. Offline replay first tries the memory-on key, then the memory-off key.

## Report sections

Every report always contains all ten sections. Each section has a `summary` and a `findings` array.

| Section | What it covers |
| --- | --- |
| **Inventory** | Every file and artifact category, languages, frameworks, build tooling, entry points, generated or vendored material, and what each major area is for. The report also carries a deterministic `files` list of every included file and an `excluded` list from the context receipt. |
| **Architecture** | Module and package boundaries, layering, dependency direction, extension points, runtime topology, and design decisions recorded in ADRs, READMEs and specs. |
| **Behavior** | Core runtime flows, state transitions, user-visible behavior, error handling, edge cases and assumptions that change behavior. |
| **Data** | Data models, schemas, storage, migrations, serialization, validation, invariants, retention and privacy handling. |
| **Operations** | Build, run, test, deploy, CI/CD, configuration, environment variables, observability, background jobs, failure modes and runbooks. |
| **Quality** | Correctness defects, reliability problems, performance hot spots, maintainability risks, technical debt, test coverage and missing tests. |
| **Security** | Authentication, authorization, input validation, secrets handling, injection, path traversal, cryptography, unsafe defaults, dependency risk, threat model and security documentation. |
| **Documentation** | READMEs, ADRs, specs, API docs, comments and runbooks as first-class subjects: what is documented, whether docs match the code, and what is stale, contradictory or missing. |
| **Dependencies** | External and internal dependencies, versions, lockfiles, licenses, outdated or risky packages, optional or heavy dependencies, build versus runtime dependencies, and dependency direction. |
| **Gaps** | What is missing, conflicting, unverified or needs human follow-up, including explicit not-found items and questions the supplied context cannot answer. |

## Certainty labels

Every finding and every question answer carries one label:

| Label | Meaning |
| --- | --- |
| `confirmed` | The quoted evidence directly shows the claim. |
| `likely` | The claim is a strong inference from quoted evidence. |
| `unverified` | The supplied context cannot confirm the claim, or no evidence citation could be verified. |

A `confirmed` or `likely` finding with no verified evidence is downgraded to `unverified`, and an entry is added to `verification.issues`. The report never presents unverified evidence as verified.

## Evidence verification

Every finding is grounded in evidence a reader can check by opening the file:

- **file path** (`filePath`): must resolve to a file that was included in the model context. Missing paths, absolute paths and path traversal are rejected.
- **line range** (`startLine`–`endLine`): must be a valid, non-inverted range inside the file.
- **verbatim quote** (`quote`): must match the cited lines exactly. If the model cites a wider range but quotes a contiguous subset of complete lines, the stored citation is tightened to the exact matched lines. Quotes that do not match verbatim are rejected.
- **how to check** (`check` for every evidence item, `howToCheck` for every finding): `check` is a deterministic shell command such as `nl -ba 'src/cache.ts' | sed -n '12,18p'`, and `howToCheck` is the model's concrete verification step.

Rejected citations are removed from findings and recorded in `verification.rejectedEvidence` with the path, range and reason. Totals are reported as `evidenceVerified / evidenceTotal`.
When something is not found, the model sets `notFound: true` and the detail explicitly says `Not found in repository:` with what was searched and where. Because absence cannot be proven by a quote, an unsupported absence claim is labeled `unverified` and does not invent evidence.

Files excluded by the scanner are listed in `excluded` and the context receipt. The model is told not to claim an excluded file is absent from the repository.

## JSON report

`--json` and `--out` emit the same structured report:

```json
{
  "id": "dir-80c431f09350da",
  "schemaVersion": "causehound.directory-report.v1",
  "generatedAt": "2026-12-23T19:23:53.515Z",
  "directory": {
    "name": "my-project",
    "repositoryHash": "…",
    "filesIncluded": 42,
    "filesExcluded": 3,
    "estimatedTokens": 123456,
    "truncated": false
  },
  "summary": "…",
  "questions": [
    {
      "question": "how does caching work?",
      "answer": "…",
      "certainty": "confirmed",
      "evidence": [
        {
          "filePath": "src/lib/cache.ts",
          "startLine": 12,
          "endLine": 18,
          "quote": "…",
          "check": "nl -ba 'src/lib/cache.ts' | sed -n '12,18p'",
          "verified": true
        }
      ]
    }
  ],
  "sections": {
    "inventory": { "summary": "…", "findings": [] },
    "architecture": { "summary": "…", "findings": [] },
    "behavior": { "summary": "…", "findings": [] },
    "data": { "summary": "…", "findings": [] },
    "operations": { "summary": "…", "findings": [] },
    "quality": { "summary": "…", "findings": [] },
    "security": { "summary": "…", "findings": [] },
    "documentation": { "summary": "…", "findings": [] },
    "dependencies": { "summary": "…", "findings": [] },
    "gaps": { "summary": "…", "findings": [] }
  },
  "files": [
    { "path": "src/lib/cache.ts", "bytes": 1234, "lines": 42, "estimatedTokens": 320, "category": "source", "sha256": "…" }
  ],
  "excluded": [{ "path": "node_modules/", "reason": "dependency", "bytes": 0 }],
  "verification": {
    "evidenceTotal": 10,
    "evidenceVerified": 9,
    "rejectedEvidence": [
      { "filePath": "src/missing.ts", "startLine": 1, "endLine": 1, "reason": "path src/missing.ts is not present in the supplied context" }
    ],
    "issues": ["Finding \"q2\" in section \"quality\" was downgraded to unverified because no evidence citation verified."]
  },
  "contextReceipt": { "…": "…" },
  "provenance": {
    "mode": "live",
    "model": "subq-savant-1.4",
    "promptVersion": "causehound.directory-prompt.v1",
    "schemaVersion": "causehound.directory-report.v1",
    "generatedAt": "2026-12-23T19:23:53.515Z",
    "responseHash": "…",
    "cacheKey": "…",
    "latencyMs": 12000,
    "usage": { "inputTokens": 100000, "outputTokens": 4000, "reasoningTokens": 2000, "cachedTokens": 0 },
    "label": "Live subq-savant-1.4 directory report"
  }
}
```

## Offline and cache behavior

The command follows the same conventions as `huse analyze`:

- A live cache hit replays the verified report with `provenance.mode` set to `cached` and the label `Cached directory report`.
- `--offline` is cache-only. A mismatch fails with `No cached directory report matches this directory, questions, and model. Run once with API access to create the replay.` No result is invented.
- A live cache miss requires `--authorize`; otherwise it fails with an explicit authorization error and sends nothing.
- Asked questions, model, prompt version and schema version are part of the cache key, so different questions never reuse each other's answers.

## Configuration

| Variable | Purpose |
| --- | --- |
| `CAUSEHOUND_MODEL_API_KEY` | Server-only key for live requests. Takes precedence over `SUBQ_API_KEY`. Never placed in prompts, reports, logs or client code. |
| `CAUSEHOUND_MODEL_BASE_URL` | OpenAI-compatible API base URL. A non-SubQ URL uses chat completions unless `CAUSEHOUND_MODEL_API` overrides it. |
| `CAUSEHOUND_MODEL` | Model name. Takes precedence over `SUBQ_SAVANT_MODEL`. |
| `CAUSEHOUND_MODEL_API` | `responses` or `chat`. Blank keeps Responses for SubQ and chat for other generic base URLs. |
| `SUBQ_API_KEY` | Server-only SubQ alias for the model key. |
| `SUBQ_BASE_URL` | SubQ API base URL. Defaults to `https://api.subq.ai/v1`. |
| `SUBQ_SAVANT_MODEL` | Model name. Defaults to `subq-savant-1.4`. |
| `CAUSEHOUND_MAX_REQUESTS` | Local ceiling on model requests, including failed attempts. |
| `CAUSEHOUND_ANALYSIS_CACHE_DIR` | Optional file cache override. Defaults to `.causehound/cache/analyses`, or PostgreSQL when `CAUSEHOUND_POSTGRES_URL` is configured without an override. |

## Guarantees and limits

- Conclusions come from the configured model, never from hardcoded answer tables. Deterministic parts are the scanner inventory, hashes, schema validation, evidence verification and provenance.
- The report always contains the ten sections above, but the context window and scanner ignore rules still bound what the model can see. Files excluded by budget or ignore rules are listed in `excluded` and `contextReceipt.filesExcluded`.
- One model request produces one report. The model's confidence and certainty labels are its judgment; the verifier proves citations exist and match verbatim, which establishes location, not semantic correctness.
- Model output never becomes a shell command or filesystem path that is executed. Evidence check commands are printed for the reader; they are not run.
