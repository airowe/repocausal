# Huse CLI reference

`huse` is Causehound’s CLI, built from `scripts/cli.ts`. The package exposes it as the `huse` binary. Local development can run it without a prior bundle:

```sh
pnpm cli -- --help
pnpm mcp
```

Build the local bundle with:

```sh
pnpm build:cli
node dist/cli.js --help
```

The `huse` command group is also available as the compatibility alias `commander`: `huse run`, `huse worker` and `huse approve` are top-level equivalents of `commander run`, `commander worker` and `commander approve`.

## Investigation

| Command | Purpose |
| --- | --- |
| `huse onboard [--repo <path>] [--bug <report>] [--test-command <command>] [--write-workflow <file>] [--json]` | Check local readiness, scan one repository, and print the next developer, agent, CI and company commands. Does not call the model. |
| `huse scan <repository> [--json]` | Scan a repository and print the context receipt. |
| `huse analyze <repository> --bug <report> [--authorize] [--offline] [--out <file>]` | Run one full-context, retrieval or counterfactual analysis and optionally write the incident JSON. |
| `huse analyze-dir <dir> [--ask <question>]... [--authorize] [--json] [--brief] [--out <file>]` | Produce a ten-section, evidence-grounded directory report. |
| `huse investigate <repository> --bug <report> [--authorize] [--offline] [--out <file>] [--patch-out <file>] [--test-patch-out <file>] [--run-tests --test-command <command> [--setup-command <command>]] [--full-test-command <command>] [--cleanup]` | Understand the bug, propose failing tests and a source repair, review locally, and optionally prove the repair in an isolated environment. With `--run-tests`, Causehound applies the test patch, requires the trusted command to fail, applies the source patch, and requires that command to pass. `--setup-command` installs dependencies once before each baseline. `--full-test-command` runs the broader suite afterward. |
| `huse patch export <analysis.json> --out <file>` | Extract the proposed unified diff from an incident analysis JSON. |
| `huse verify <repository> --patch <file> [--test-command <command>]` | Apply a patch in a disposable checkout. Tests run only for reviewed benchmark snapshots. |
| `huse ownership <repository> --analysis <file>` | Resolve blame owners, CODEOWNERS matches, rollback candidates and a notification draft. |
| `huse review <analysis.json>` | Run the deterministic local repair review. |
| `huse inspect <analysis.json>` | Print a concise incident summary. |
| `huse rollback simulate <repository> --commit <sha> --test-command <command>` | Revert a commit in a disposable checkout and verify red-to-green. |
| `huse codehost comment/check/publish ...` | Prepare or publish comments, check runs and draft pull requests through the configured CodeHost. |

## Huse agent

| Command | Purpose |
| --- | --- |
| `huse run <incidentId> --analysis <file> [--tenant <tenant>]` | Start and advance a durable Huse investigation. |
| `huse worker [--analysis <file-or-dir>] [--tenant <tenant>]` | Run the durable worker loop with retry, leasing and drain. Jobs can carry `analysisPath`, or a directory loads `<incidentId>.json` for each job. |
| `huse approve <incidentId> [--tenant <tenant>]` | Approve a job waiting at the publication gate. |

The worker uses the tenant policy’s concurrency cap and requires an explicit approval before publication. Administrators can also queue jobs from `/admin` or from an inbox incident with **Start Huse**. The application server claims those jobs unless `CAUSEHOUND_HUSE_WORKER=0`. A separate `huse worker` process remains available for CLI-only hosts.

## Operations

| Command group | Purpose |
| --- | --- |
| `huse mcp serve` | Serve the local MCP tools over stdio, including `investigate` and `publication_preview`. |
| `huse env ...` | Create and inspect isolated red/green test checkouts. The supplied test command runs as the current OS user. |
| `huse jobs prune --days <count>` | Remove old completed or dead jobs. |
| `huse security prune` | Remove expired revocations, rate-limit windows, replay keys and SAML state. |
| `huse audit verify` | Verify the evidence ledger hash chain and checkpoint. |
| `huse audit attest [--signer <name>] [--out <file>]` | Sign an attestation of the verified ledger head. |
| `huse audit export [--tenant <tenant>] [--json] [--out <file>]` | Export incident status, retention deletion and ledger records. |
| `huse audit prune --days <count>` | Remove the oldest contiguous evidence-ledger prefix older than the retention window and write a verifying checkpoint. |
| `huse memory remember/search ...` | Manage tenant-scoped causal memory. |
| `huse memory refresh <repository>` | Store lint rules, coding practices and codebase memory from a local scan. |
| `huse memory show` | Print tenant-scoped practice, codebase and repair-outcome memory. |
| `huse postgres backup/restore/prune` | Back up, restore or prune optional PostgreSQL state. |
| `huse mobile ...` | Run native symbolication and quarantine maintenance. |

## Boundaries

- Live analysis sends repository context and, unless memory is disabled programmatically, the tenant's operator-memory block to the configured model provider and requires `--authorize` unless replayed from cache. The workspace repair loop and MCP `investigate` use the same authorization rule. Offline replay first tries the memory-on cache key, then the published memory-off key. Never place `CAUSEHOUND_MODEL_API_KEY` or `SUBQ_API_KEY` in client code, logs, fixtures or committed files.
- Patch verification and `env redgreen` never run in the user’s working tree. `verify` runs only the fixed benchmark test command for reviewed snapshots. `env redgreen` and `investigate --run-tests` run the trusted command you provide and are not a sandbox. The isolated checkout copies the source repository's own `node_modules` when present, including package `dist` files those tests need, and does not link Causehound's `node_modules`. A symlink is copied only when its target stays inside the source repository, and the checkout link points at the copied target. Repository build directories outside `node_modules` stay excluded. If the checkout still has no dependencies, install them with `--setup-command`, and put the runner on `PATH` or use an absolute command. The setup command is trusted like the test command, runs once before the baseline and is not repeated after the patch, has its own `--setup-timeout` (10 minutes by default), and must exit 0: otherwise the run stops with no red/green evidence.
- `huse env run` applies the tenant provider allowlist. `--tenant` selects the tenant; the process tenant is used when it is omitted.
- `audit prune` removes a leading prefix of the hash chain and records the last pruned sequence and hash in a checkpoint. It refuses to prune an invalid chain so the remaining suffix remains verifiable.
