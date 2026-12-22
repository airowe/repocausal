# Causehound VS Code extension

Starts `causehound mcp serve` for the current workspace and opens the local Causehound surfaces.

## Development

```bash
pnpm build:cli
code extensions/vscode
```

Press F5 from the extension folder to launch an Extension Development Host.

Settings:

- `causehound.cliPath` defaults to `dist/cli.js`.
- `causehound.serverUrl` defaults to `http://localhost:3000`.
- `causehound.root` overrides the MCP authorized root. It defaults to the workspace folder.

The MCP child process is launched with `shell: false`. The extension does not store credentials; inbox authentication remains in the web application.
