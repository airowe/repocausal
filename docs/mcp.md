# MCP integration

The Causehound MCP server exposes local repository and evidence tools over stdio. For copy-paste client configurations and prompt recipes, see [Agent setup and prompt recipes](agents.md).

```bash
pnpm build:cli
node dist/cli.js mcp serve
```

During development:

```bash
pnpm mcp
```

## Client configuration

Use a stdio MCP server entry appropriate for your client. A generic command configuration is:

```json
{
  "mcpServers": {
    "causehound": {
      "command": "node",
      "args": ["/absolute/path/to/causehound/dist/cli.js", "mcp", "serve"],
      "env": {
        "CAUSEHOUND_ROOT": "/absolute/path/to/authorized/repositories",
        "CAUSEHOUND_TENANT_ID": "default"
      }
    }
  }
}
```

## Tools

- `list_providers`
- `scan_repository`
- `review_incident`
- `verify_patch`
- `ownership`
- `audit_export`
- `search_causal_memory`
- `get_operator_memory`
- `trace_cross_repo_dependency`
- `list_analyses`
- `get_analysis`

## Security boundary

Repository, manifest, analysis and patch paths must resolve inside `CAUSEHOUND_ROOT`, or the working directory when it is unset. The MCP server does not accept arbitrary shell commands. `verify_patch` applies a diff in a disposable checkout and runs only the fixed benchmark Vitest command for reviewed snapshots when `runTests` is true. Provider listing may inspect local CLI availability, but no tool sends repository content externally, starts a live analysis, publishes code, sends notifications or mutates the inbox or Huse queue.

`audit_export`, `search_causal_memory`, `get_operator_memory`, `trace_cross_repo_dependency`, `list_analyses` and `get_analysis` are scoped to `CAUSEHOUND_TENANT_ID` (default `default`). `trace_cross_repo_dependency` rejects a caller-supplied `tenant` argument. `verify_patch` resolves the Causehound Vitest runtime from the Causehound installation, independent of the MCP server process working directory.

Use a dedicated low-privilege operating-system account when exposing MCP tools to an autonomous client.
