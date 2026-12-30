# Architecture

A Next.js App Router server loads reviewed JSON snapshots. The browser receives incident records and source text, never an API client. React Flow lays out edges in dependency order, breaking cycles only for positioning. Selecting a node resolves a file and a line. Judge Mode drives the same workspace for eight nine-second steps.

## Trust boundaries

1. The CLI scans the specified directory. Browser POSTs require a configured root, matching loopback Host and Origin, JSON and a real path contained in the root. Leave the root unset on deployments. Run locally as an unprivileged user on a static checkout. An origin check is not multi-user authentication.
2. The scanner skips links, invalid text, ignored files, credentials, dependencies and build outputs. Redaction is heuristic. Review inputs and filenames before giving permission. The packer reserves output space and records exclusions and estimates. Repository hashes identify the sanitized tree. Manifest hashes identify ordered selections.
3. The service hashes the manifest, report, repository, mode, strategy, model and versions. Cache hits bypass networking. For a miss the operator must authorize transmission. The server calls SubQ Responses with strict JSON Schema, no tools, and untrusted repository boundaries. Prompt injection can still affect a diagnosis. No response can request tool execution.
4. Zod checks structure. Citation ranges resolve only against included files. Excerpts come from the scanner. A checked citation establishes location, not semantic correctness. Invalid references are removed or flagged. The UI reports confidence supplied by the model.
5. The verifier copies regular files to an OS temporary directory. Git applies the proposed diff there. Only reviewed before and after tree hashes unlock a fixed Vitest command with a restricted environment. All other changes get an applicability check only. The checkout is removed even on failure. No generated shell command runs.
6. Local cache files may contain sensitive excerpts. Keep them private. Only benchmark snapshots are eligible for public replay. Provider-side processing and retention apply to live requests. Exported Markdown and patches are untrusted text.

## Storage

The private cache lives under .causehound/cache/analyses. Portable fixture responses live under data/replays. data/demo supplies default investigations. data/scale contains the seeded Zod experiment. data/benchmark-results/latest.json supplies the comparison panel. Each artifact records its own provenance. Raw model JSON is retained separately from normalized citations in replay records. The response hash covers the provider payload, which is not redistributed.

## System view

```mermaid
flowchart LR
  A[Repository] --> B[Ingestion]
  B --> C[Filter and redact]
  C --> D[Deterministic context pack]
  D --> E[Context receipt]
  D --> F[Model API]
  G[Bug report] --> F
  F --> H[Structured output validation]
  H --> I[Evidence verification]
  I --> J[Causal incident]
  H --> K[Patch proposal]
  K --> L[Isolated verification]
  L --> J
  J --> M[Next.js investigation UI]
  J --> N[CLI and exports]
  J --> O[Filesystem cache]
```

## Modules

### Ingestion

`src/lib/ingestion` owns repository discovery and context construction.

- Recursive deterministic walk with sorted entries.
- `.gitignore` support plus default exclusions for VCS metadata, dependencies, build output, caches, lockfiles, minified assets, source maps, and logs.
- Symlinks are not followed.
- Binary detection uses NUL bytes and control-character density.
- Secret-bearing paths such as `.env`, credentials, private keys, and keystores are excluded. `.env.example` remains eligible.
- Content redaction covers private keys, bearer tokens, common API key shapes, AWS access keys, assigned secret values, and URL credentials.
- Per-file SHA-256 hashes feed a repository hash and a context manifest hash.
- Token counts are conservative estimates. They are labeled as estimates because Savant's tokenizer is not exposed.
- `scanSingleFile` applies the same safety checks to one explicit file for `huse analyze-dir`.

### Context packing

`packRepositoryContext` renders one fenced repository block with explicit untrusted-data instructions. File markers are sanitized so repository content cannot close the fence.

Supported policies:

- **Full context.** Deterministic priority order until the context budget is reached.
- **Retrieval baseline.** Top files by lexical score over the incident and file content. The benchmark uses two whole files as an intentionally constrained baseline.
- **Counterfactual.** Full context with specified decisive paths removed.

The receipt records included files, exclusion reasons, redactions, estimated utilization, packing strategy, and hashes. Ground truth is never part of this input.

### Model intelligence

`src/lib/analysis` owns the model boundary. Diagnosis, directory reports and the optional patch critic all use the same structured client.

- Direct server-side `fetch` to either the Responses API (`POST {base}/responses`) or OpenAI-compatible chat completions (`POST {base}/chat/completions`).
- `CAUSEHOUND_MODEL_API_KEY`, `CAUSEHOUND_MODEL_BASE_URL` and `CAUSEHOUND_MODEL` select any compatible provider. `SUBQ_API_KEY`, `SUBQ_BASE_URL` and `SUBQ_SAVANT_MODEL` remain aliases. Defaults stay `https://api.subq.ai/v1` and `subq-savant-1.4`.
- `CAUSEHOUND_MODEL_API` can force `responses` or `chat`. When it is blank, a non-SubQ `CAUSEHOUND_MODEL_BASE_URL` uses chat completions.
- Strict JSON Schema response format is tried first. Generic providers can fall back to `json_object` and then prompt-only JSON.
- Zod validates the response after JSON extraction. Markdown fences around JSON are stripped.
- Reasoning text is ignored. Only the final message text is parsed.
- Timeouts, retryable `429`/`5xx` responses, and exponential backoff are bounded.
- The API key is read from the server environment and never included in errors or logs.

### Evidence verification

`verifyModelAnalysis` checks every model reference against the exact files supplied to the model.

Rejected references include missing paths, absolute paths, traversal, inverted ranges, and ranges beyond the file. Accepted evidence gets its real excerpt and a verified flag. Causal nodes with invalid locations lose their path and half their confidence. Edges with missing endpoints are removed. Hypothesis support IDs are pruned when their evidence was rejected.

The UI never presents an unverified path as verified evidence.

### Directory analysis

`src/lib/analysis/directory-analysis.ts` implements `huse analyze-dir <dir>`. It scans a directory or a single file, packs full repository context and makes one structured request (`causehound_directory_report`) for a report with all ten sections: Inventory, Architecture, Behavior, Data, Operations, Quality, Security, Documentation, Dependencies and Gaps, plus answers to any `--ask` questions.

Every finding cites a file path, line range and verbatim quote. `verifyDirectoryReport` resolves citations only against included files, checks line ranges, and compares quotes verbatim (tightening a wider range to the contiguous lines that match). Missing paths, inverted or out-of-range lines and non-verbatim quotes are rejected and recorded in `verification.rejectedEvidence`. A finding or answer labeled `confirmed` or `likely` with no verified evidence is downgraded to `unverified`, and absence claims carry `notFound: true` with an explicit `Not found in repository:` statement. The report always includes a deterministic inventory of every included file and the excluded paths from the context receipt.

The command shares `requestSavantStructured` with `analyzeWithSavant`, so the server-only key, strict JSON Schema output, budget reservation and error handling are identical. Reports are cached with a `directory-report` discriminator in the key. `--offline` is cache-only; a live cache miss requires `--authorize`. `--brief` shortens only the human-readable rendering, while `--json` and `--out` carry the complete report. See [Directory analysis](analyze-dir.md).

### Patch verification

`verifyPatch` copies the repository into a disposable OS temporary directory, validates every diff path and applies the patch there. It runs tests only when the trees before and after the patch both match reviewed benchmark digests, and then only a fixed Vitest command. Everything else gets an applicability check. The copy is deleted afterwards.

The user's working tree is never patched. Test commands never come from model output. To run your own trusted command, use `huse env redgreen`.

### Persistence

`FileAnalysisCache` stores validated analyses under `.causehound/cache/analyses` with mode `0600`. Cache keys include repository hash, context manifest, packing strategy, incident text, analysis mode, model, prompt version, and schema version. When operator memory is on, the key also includes the current practice and codebase digests. Directory reports share the cache with a `directory-report` discriminator and include the asked questions in the key.

Cached incident and directory reports can be replayed with no API connection. The provenance mode changes from `live` to `cached` on read.

### Operator memory

`src/lib/memory` keeps tenant-scoped stores. Causal memory records prior incidents, including the redacted bug report used for later similarity. Operator memory records lint rules from config files, format conventions from configs when present and sampled source otherwise, package manager, test runner, a codebase profile, and repair outcomes. Analysis, directory reports, `huse review` and MCP `review_incident` refresh those profiles from the current scan and inject a bounded hybrid `<OPERATOR_MEMORY>` block: always the current practices and codebase, this repository's outcomes, and up to three distinct similar incidents ranked by the local Jaccard-style `textSimilarity` already used in benchmark scoring. Web routes pass the session tenant. CLI and MCP causal search use the same ranker. The model is told this block is untrusted historical context, and delimiter characters inside memory are escaped so repository text cannot close the block. After analysis, investigate, review, or a cache replay, the incident and verification or local-review outcome are written back. A later cache replay keeps a stronger stored verification or reject lesson. Cache keys include only the current practice and codebase digests, and those digests ignore the checkout folder name. Published benchmark replay and the offline CLI/web fallback leave this memory off so pinned cache keys stay stable. Operator memory is a local filesystem store beside causal memory; PostgreSQL deployments still keep it on the mounted volume. This is an operational learning loop, not self-modifying code.

### Incident intake

`src/lib/intake` normalizes monitoring, issue, telemetry and mobile-crash payloads into one signal contract. The webhook route requires a shared secret, caps the body at 1 MB, redacts strings before persistence, hashes the raw payload instead of storing it, and deduplicates by source, external ID, fingerprint, service and title. The inbox uses atomic private JSON files with a per-incident lock.

Intake is a staging boundary. It never calls Savant or executes repository code automatically. The workspace can prefill a live analysis from a normalized inbox signal only after the operator supplies a repository path and authorization.

### Ownership

`src/lib/ownership` runs `git blame` on a line range, resolves CODEOWNERS, ranks rollback candidates and drafts a notification. It is available through `huse ownership` and the local MCP `ownership` tool. Nothing is sent and no rollback is executed.

### Test environments and execution gateway

`src/lib/environments` runs a red/green check with a trusted command in a private checkout under `.causehound/environments`. Unlike `verifyPatch`, it runs whatever command the operator supplies, as the same OS user. It is not a sandbox. The checkout copies the source repository's own `node_modules` when present so that command can resolve the project's dependencies. `--setup-command` can install missing dependencies once before the baseline. `huse investigate --run-tests` understands the bug, applies the proposed failing tests, requires the trusted command to fail, applies the source repair, then accepts the fix only if that command and any full-suite command pass. Publication attaches that evidence to the draft pull request after human approval.

`src/lib/execution` puts that behind a gateway with experimental container, CI and device-cloud adapters. The workspace **New analysis** dialog and MCP `investigate` call the same `runInvestigation` path as `huse investigate`. Publication still needs human approval. See [provider gateway](provider-gateway.md) for what is built and what is planned.

### Presentation

The Next.js App Router interface has seven primary views:

- causal graph,
- source evidence,
- proposed patch,
- verification timeline,
- context receipt,
- benchmark comparison,
- autonomous review and test impact.

The repository sidebar ranks files by evidence heat. Workspace state for case, tab and evidence is mirrored into the URL for shareable replay links. The autonomous review is a deterministic local critic, not a second Savant call. The comparison view places full-context, retrieval and counterfactual replays side by side, then exposes a file-visibility delta and a repair tournament. The graph view ranks root-cause and contributing paths. The context view adds a token-composition atlas, identifies documentation/ADR surfaces, and projects how a reduced budget changes file retention. The evidence rail ranks hypotheses and links each supporting citation. Live requests expose elapsed time and cancellation without pretending to stream server sub-stages.

Judge Mode drives those views through an eight-step, sub-90-second sequence. It is replayable from local data. Curated fixtures are labeled separately from cached or live Savant output.

## Shared contracts

`src/lib/contracts.ts` is the boundary between modules. It defines:

- model-output schemas,
- verified incident schemas,
- model and verified directory report schemas,
- evidence and causal graph shapes,
- context receipts,
- benchmark manifests and metrics,
- API request validation.

The model-facing JSON Schema is intentionally separate from the domain schema. The model does not get to assert fields such as `verified`, `excerpt`, usage, latency, or provenance.

## Security boundaries

| Boundary | Control |
| --- | --- |
| Repository to context | Ignore rules, binary checks, secret-path exclusion, content redaction, fencing, untrusted-data instructions |
| Context to Savant | Explicit authorization, server-only key, no browser credential |
| Savant to filesystem | Zod validation, relative-path checks, line-range verification against included source |
| Patch to execution | Disposable copy, path validation, reviewed tree digests before any test runs |
| Operator command to execution | `env` commands only: private checkout or container, explicit consent for external providers |
| Cache to replay | Hashed key, strict file mode, provenance relabeling |
| UI to API | Runtime request validation, no key in response |

## Key decisions

**Single primary request.** The diagnosis is not a chain of retrieval agents. One Savant request sees the packed repository and returns the complete structured analysis. Secondary critic or experiment passes are separate and labeled.

**Deterministic packing.** The same repository, ignore rules, policy, and incident produce the same manifest hash. Priority ordering avoids filesystem-dependent input.

**Structured output plus post-validation.** JSON Schema improves shape reliability, while local validation handles truthfulness about paths and lines.

**Ground truth outside the repository.** Benchmark manifests live beside each fixture, not inside the directory that is packed for the model.

**Offline judge experience.** A live API is not required to demonstrate the interface. The provenance label prevents fixture replay from being mistaken for a model response.

## Known limits

- Token estimates can differ from Savant's actual tokenization.
- The retrieval baseline is deliberately small and lexical. It is a controlled comparison, not a claim about every production RAG system.
- The eight benchmark fixtures are small: five original synthetic cases used for published Savant comparisons and three sanitized local-app-derived cases used for fixture validation. They test cross-file reasoning mechanics, not all production repositories.
- One run per benchmark cell is directional evidence. There is no confidence interval.
- Automatic patch verification runs tests only for reviewed benchmark trees.
- The inbox requires a signed session. OIDC/SAML live IdP interoperability and multi-replica operation remain post-launch items.
- Local filesystem caching is not a multi-tenant store.
- The real-world OSS scale case is a seeded regression in a Zod snapshot. Its recorded 750,300-token replay is verified, while surrounding retrieval attempts were mixed. It is reported separately in [evaluation.md](evaluation.md).

## Code-host seam

`src/lib/codehost` defines a small `CodeHost` interface for draft pull requests, inline comments and check runs. The GitHub CLI adapter, GitHub App adapter and GitLab adapter share the seam. Command construction and API bodies are tested with fake runners and fake HTTP; no external PR or comment is created by the test suite.

Vendor webhook authentication is separate from the gateway. GitHub `X-Hub-Signature-256` and Sentry `Sentry-Hook-Signature` are HMAC-SHA256 checks over the raw request body. The shared-secret header remains a fallback for generic senders.
