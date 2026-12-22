# MCP integration

The Causehound MCP server exposes local repository and evidence tools over stdio.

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
- `ownership`
- `audit_export`
- `search_causal_memory`
- `trace_cross_repo_dependency`

## Security boundary

Repository and manifest paths must resolve inside `CAUSEHOUND_ROOT`, or the working directory when it is unset. The MCP server does not accept arbitrary shell commands. Provider listing may inspect local CLI availability, but tools do not send repository content externally. Notification writes and external provider execution are outside this MCP surface.

Use a dedicated low-privilege operating-system account when exposing MCP tools to an autonomous client.
