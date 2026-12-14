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

The private cache lives under .repocausal/cache/analyses. Portable fixture responses live under data/replays. data/demo supplies default investigations. data/scale contains the seeded Zod experiment. data/benchmark-results/latest.json supplies the comparison panel. Each artifact records its own provenance. Raw model JSON is retained separately from normalized citations in replay records. The response hash covers the provider payload, which is not redistributed.
