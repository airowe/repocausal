# Agent setup and prompt recipes

This page is the user-facing path for connecting a coding agent to Causehound through the local Model Context Protocol (MCP) server. For the developer, CI and company paths around that server, see [sdlc.md](sdlc.md). The server implementation is in [src/lib/mcp/server.ts](../src/lib/mcp/server.ts), and the lower-level protocol reference is [docs/mcp.md](mcp.md).

## What the agent can do

`huse mcp serve` (or `node dist/cli.js mcp serve`) starts a local stdio MCP server with thirteen tools:

| Tool | Arguments | What it returns |
| --- | --- | --- |
| `list_providers` | none | Execution providers and their local availability. |
| `scan_repository` | `repositoryPath` | Repository hash, manifest hash, included files, token estimate, redactions and exclusions. |
| `review_incident` | `analysisPath` | Deterministic local review, risk score, findings and test-impact map for an incident JSON file. |
| `verify_patch` | `repositoryPath`, `patchPath`, optional `runTests` | Applies a unified diff in a disposable checkout. With `runTests: true`, runs the fixed benchmark test command only for reviewed benchmark snapshots; other repositories get an applicability check. |
| `ownership` | `repositoryPath`, `filePath`, `startLine`, `endLine` | Git blame owners, CODEOWNERS matches, commits, rollback candidates and a notification draft. |
| `audit_export` | none | The local hash-chained evidence ledger as Markdown. |
| `search_causal_memory` | `query`, optional `limit` | Similar past incidents from the tenant-scoped local causal memory. |
| `get_operator_memory` | none | Tenant-scoped lint rules, coding practices, codebase profiles and prior repair outcomes. |
| `trace_cross_repo_dependency` | `manifestPath`, `from`, optional `to` | Dependency path, reverse blast radius, cycles, node count and edge count for the configured tenant. |
| `list_analyses` | optional `limit` | Cached incident analyses owned by the configured tenant, newest first. |
| `get_analysis` | `cacheKey` | One complete cached incident analysis owned by the configured tenant. |
| `investigate` | `repositoryPath`, `bugReport`, optional `offline`, `authorizeRemoteAnalysis`, `runTests`, `testCommand`, `fullTestCommand`, `setupCommand` | The same repair loop as `huse investigate`: analysis, local review, optional isolated red-to-green proof, and a publication preview. Live calls require `authorizeRemoteAnalysis: true`. |
| `publication_preview` | `analysisPath` | Draft pull-request title, body, readiness and blockers. Does not publish. |

### Boundaries

- Every path argument must resolve inside `CAUSEHOUND_ROOT`. If that variable is unset, the server uses its process working directory. Relative paths resolve against that root, not against the caller's current directory.
- The `analysisPath` for `review_incident` and `publication_preview`, the `patchPath` for `verify_patch` and the `manifestPath` for `trace_cross_repo_dependency` must also be inside `CAUSEHOUND_ROOT`.
- `audit_export`, `search_causal_memory`, `get_operator_memory`, `trace_cross_repo_dependency`, `list_analyses` and `get_analysis` use `CAUSEHOUND_TENANT_ID`. Caller-supplied tenant overrides are rejected. Legacy cache records without a tenant are visible only to the `default` tenant.
- `investigate` is the agent path onto the CLI repair loop. A live call sends packed repository context to the configured model provider and requires `authorizeRemoteAnalysis: true`. `offline: true` replays a matching cache entry. `runTests: true` requires an operator-supplied `testCommand`. Model output never becomes that command.
- The MCP server does not publish to GitHub or GitLab, send Slack, Teams or PagerDuty notifications, mutate the inbox, or run or approve Huse jobs. `publication_preview` only builds the draft pull-request body.
- `verify_patch` still runs only the fixed benchmark Vitest command, and only when the before and after repository hashes match a reviewed benchmark snapshot. `investigate` runs the trusted command the caller supplies, in a disposable checkout, as the current OS user. That checkout is not a sandbox.
- Saved `incident.json` files can also be opened locally in the workspace with **Open JSON**. The browser does not upload the file. The workspace **New analysis** dialog can run the same repair loop when the operator supplies a trusted test command.

## 1. Build the local server

Use Node 22.13 or newer, pnpm and Git.

```sh
git clone https://github.com/airowe/repocausal.git
cd repocausal
pnpm install --frozen-lockfile
pnpm build:cli
```

The built entrypoint is `dist/cli.js`. The package exposes it as the `huse` binary when installed. Local development can start the same stdio server with `pnpm mcp`, or with the built bundle:

```sh
pnpm mcp
node /absolute/path/to/repocausal/dist/cli.js mcp serve
```

The process waits for JSON-RPC messages on stdin. Stop it with Ctrl+C. A quick stdio smoke check is:

```sh
printf '%s\n' \
  '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}' \
  '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}' \
  | node dist/cli.js mcp serve
```

The first response identifies `causehound` version `0.1.0` with protocol version `2024-11-05`. The second lists the thirteen tools above.

## 2. Choose `CAUSEHOUND_ROOT`

Set `CAUSEHOUND_ROOT` to the narrowest directory that contains every repository, incident JSON, patch and dependency manifest the agent may read.

```text
/absolute/path/to/repositories
├── my-app/
│   ├── ... source files ...
│   └── .causehound/
│       ├── incident.json
│       └── fix.patch
└── deps.json
```

With that layout:

- `scan_repository` uses `repositoryPath: "my-app"`.
- `review_incident` uses `analysisPath: "my-app/.causehound/incident.json"`.
- `verify_patch` uses `repositoryPath: "my-app"` and `patchPath: "my-app/.causehound/fix.patch"`.
- `trace_cross_repo_dependency` uses `manifestPath: "deps.json"`.

Do not set `CAUSEHOUND_ROOT` to `/`, your home directory, or a directory containing unrelated private repositories.

## 3. Connect a client

Use absolute paths in every client configuration. The examples below use these placeholders:

- `/absolute/path/to/repocausal/dist/cli.js` for the built Causehound CLI.
- `/absolute/path/to/repositories` for `CAUSEHOUND_ROOT`.
- `default` for the tenant, unless your deployment uses another tenant ID.

### Claude Code

Project `.mcp.json`:

```json
{
  "mcpServers": {
    "causehound": {
      "type": "stdio",
      "command": "node",
      "args": ["/absolute/path/to/repocausal/dist/cli.js", "mcp", "serve"],
      "env": {
        "CAUSEHOUND_ROOT": "/absolute/path/to/repositories",
        "CAUSEHOUND_TENANT_ID": "default"
      }
    }
  }
}
```

Or add it from the CLI:

```sh
claude mcp add \
  --env CAUSEHOUND_ROOT=/absolute/path/to/repositories \
  --env CAUSEHOUND_TENANT_ID=default \
  --transport stdio \
  causehound \
  -- node /absolute/path/to/repocausal/dist/cli.js mcp serve
```

Check the connection with `claude mcp list`. Claude Code prompts for approval before tool calls unless your settings allow them.

### Codex

Add the server from the CLI:

```sh
codex mcp add causehound \
  --env CAUSEHOUND_ROOT=/absolute/path/to/repositories \
  --env CAUSEHOUND_TENANT_ID=default \
  -- node /absolute/path/to/repocausal/dist/cli.js mcp serve
```

Or add it to `~/.codex/config.toml` (or a trusted project `.codex/config.toml`):

```toml
[mcp_servers.causehound]
command = "node"
args = ["/absolute/path/to/repocausal/dist/cli.js", "mcp", "serve"]

[mcp_servers.causehound.env]
CAUSEHOUND_ROOT = "/absolute/path/to/repositories"
CAUSEHOUND_TENANT_ID = "default"
```

### Cursor

Project `.cursor/mcp.json` or global `~/.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "causehound": {
      "command": "node",
      "args": ["/absolute/path/to/repocausal/dist/cli.js", "mcp", "serve"],
      "env": {
        "CAUSEHOUND_ROOT": "/absolute/path/to/repositories",
        "CAUSEHOUND_TENANT_ID": "default"
      }
    }
  }
}
```

### VS Code and GitHub Copilot

VS Code supports a portable workspace `.mcp.json` at the repository root:

```json
{
  "mcpServers": {
    "causehound": {
      "type": "stdio",
      "command": "node",
      "args": ["/absolute/path/to/repocausal/dist/cli.js", "mcp", "serve"],
      "env": {
        "CAUSEHOUND_ROOT": "/absolute/path/to/repositories",
        "CAUSEHOUND_TENANT_ID": "default"
      }
    }
  }
}
```

For the VS Code Local harness, `.vscode/mcp.json` uses a `servers` key instead of `mcpServers`:

```json
{
  "servers": {
    "causehound": {
      "type": "stdio",
      "command": "node",
      "args": ["/absolute/path/to/repocausal/dist/cli.js", "mcp", "serve"],
      "env": {
        "CAUSEHOUND_ROOT": "/absolute/path/to/repositories",
        "CAUSEHOUND_TENANT_ID": "default"
      }
    }
  }
}
```

The repository also includes a minimal VS Code extension in [extensions/vscode](../extensions/vscode/README.md) that registers the same stdio server through `vscode.lm.registerMcpServerDefinitionProvider`.

### Generic stdio client

Use the JSON shape in [docs/mcp.md](mcp.md#client-configuration):

```json
{
  "mcpServers": {
    "causehound": {
      "command": "node",
      "args": ["/absolute/path/to/repocausal/dist/cli.js", "mcp", "serve"],
      "env": {
        "CAUSEHOUND_ROOT": "/absolute/path/to/repositories",
        "CAUSEHOUND_TENANT_ID": "default"
      }
    }
  }
}
```

## 4. Copy-paste prompts

### Orient in an authorized repository

```text
Use the Causehound MCP tools for this repository.
1. Call list_providers and list the local execution providers with their availability.
2. Call scan_repository with repositoryPath "my-app".
3. Report files, estimatedTokens, redactions, excluded, repositoryHash and manifestSha256.
Do not modify files. Do not send repository content anywhere.
```

### Review an existing investigation and find owners

```text
Use Causehound to review my-app/.causehound/incident.json.
1. Read the JSON to find the rootCause filePath, startLine and endLine.
2. Call review_incident with analysisPath "my-app/.causehound/incident.json".
3. Call ownership with that filePath and line range.
Return the review decision, riskScore, confidence, failing or warning checks, recommended test command, blame owners, CODEOWNERS matches and rollback candidates.
Treat the review as deterministic local evidence, and do not publish or modify anything.
```

### Verify a patch in a disposable checkout

```text
Use Causehound verify_patch:
- repositoryPath: "my-app"
- patchPath: "my-app/.causehound/fix.patch"
- runTests: true
Report status, patchApplied, testsRun, failingBefore, passingAfter, exitCode and the command that ran.
If status is "not-run", explain that the patch applied but the repository is not a reviewed benchmark snapshot, so the fixed benchmark tests were not executed.
Do not apply the patch to the working tree.
```

`verify_patch` only runs tests for reviewed benchmark snapshots. To run your own trusted command for a trusted repository, call `investigate` with `runTests: true` and an operator-supplied `testCommand`, or use `huse env redgreen` from the CLI. The private checkout is not a sandbox. See [docs/quickstart.md](quickstart.md).


### Discover a cached investigation

```text
Call list_analyses with limit 10.
Show each cacheKey, caseId, title, rootCausePath, verificationStatus and createdAt.
Then call get_analysis for the cacheKey of the investigation you want to inspect.
Summarize its root cause, evidence and proposed patch without modifying anything.
```

### Search causal memory for a similar incident

```text
Call search_causal_memory with query "profile returns old email after successful update" and limit 5.
For each match, report the case ID, title, score, tenant and rootCausePath.
If there are no matches, say so.
Do not treat a memory match as proof of the current cause.
```

### Trace a cross-repository dependency and blast radius

Create a manifest such as `deps.json` inside `CAUSEHOUND_ROOT`:

```json
{
  "repositories": [
    { "id": "checkout-api", "service": "checkout-api", "tenant": "default", "dependsOn": ["payments-db"] },
    { "id": "payments-db", "service": "payments-db", "tenant": "default", "dependsOn": [] }
  ]
}
```

Then prompt:

```text
Call trace_cross_repo_dependency with manifestPath "deps.json", from "checkout-api" and to "payments-db".
Report the dependency path, reverse blast radius, cycles, node count and edge count.
```

### Export the audit trail

```text
Call audit_export and summarize the entry count and the most recent entries.
Do not modify the ledger.
```

### Run the repair loop

```text
Call Causehound investigate:
- repositoryPath: "my-app"
- bugReport: "Profile returns the old email after a successful update"
- authorizeRemoteAnalysis: true
- runTests: true
- testCommand: "pnpm test -- path/to/regression"
Report the root cause, review decision, verification status, publication preview readiness and blockers.
Do not publish. Do not invent a test command. Use only the trusted command supplied here.
```

Use `offline: true` instead of `authorizeRemoteAnalysis` to replay a matching cache entry. Live calls require a server-side model key.

## 5. Complete CLI-to-agent workflow

An agent can start the same repair loop as `huse investigate` through MCP `investigate`. A live call still needs `authorizeRemoteAnalysis: true`. Publication remains a human-gated CLI or workspace action.

Use the same `CAUSEHOUND_ROOT` in the MCP client configuration. The operator can also run the analysis first and hand the saved JSON to the agent:

```sh
cd /absolute/path/to/repocausal

# Optional, human-authorized live repair loop. Requires CAUSEHOUND_MODEL_API_KEY or SUBQ_API_KEY.
pnpm cli investigate /absolute/path/to/repositories/my-app \
  --bug "Profile returns the old email after a successful update" \
  --authorize \
  --run-tests \
  --test-command "pnpm test -- path/to/regression" \
  --out /absolute/path/to/repositories/my-app/.causehound/incident.json \
  --cleanup
```

Then prompt the agent:

```text
Use Causehound review_incident on "my-app/.causehound/incident.json".
Then call publication_preview on the same path.
Read the rootCause file and line range from that JSON, then call ownership for it.
Summarize the verified evidence, alternative hypotheses, proposed patch, verification status, review decision, publication preview and rollback candidates.
Do not publish anything or run the patch outside a disposable checkout.
```

If you save the proposed unified diff as `my-app/.causehound/fix.patch`, the agent can also call `verify_patch` as shown above.

## 6. Troubleshooting

- **The client shows no Causehound tools.** Confirm `node --version` is 22.13 or newer, run `pnpm build:cli`, and verify the configured path points to the built `dist/cli.js`. Run the stdio smoke check from section 1.
- **`Causehound CLI not found` in VS Code.** Run `pnpm build:cli` in the Causehound checkout and set `causehound.cliPath` to the absolute path of `dist/cli.js`.
- **`Path is outside CAUSEHOUND_ROOT`.** Set `CAUSEHOUND_ROOT` to the common parent of every repository, incident JSON, patch and manifest the agent needs, then restart the MCP client.
- **`verify_patch` returns `not-run`.** The patch applied in scratch space, but the repository and patch did not match a reviewed benchmark snapshot, or the Causehound installation does not include the benchmark test runtime. The fixed benchmark test command was not run.
- **`verify_patch` is called from VS Code or another project.** The MCP server resolves `node_modules`, Vitest and `vitest.benchmark.config.ts` from the Causehound installation, so `CAUSEHOUND_ROOT` may point at the external project while the server cwd is that project.
- **A live `investigate` call is refused.** Pass `authorizeRemoteAnalysis: true` and make `CAUSEHOUND_MODEL_API_KEY` or `SUBQ_API_KEY` available to the MCP process. Use `offline: true` to replay a matching cache entry.
- **A path resolves relative to the wrong directory.** Relative MCP paths resolve against `CAUSEHOUND_ROOT` when it is set, otherwise against the MCP server process working directory.

## Related documentation

- [15-minute quickstart](quickstart.md)
- [MCP integration reference](mcp.md)
- [Architecture](architecture.md)
- [Provider gateway](provider-gateway.md)
- [Causehound marketing site](../marketing/README.md)
