# RepoCausal VS Code extension

Starts `repocausal mcp serve` for the current workspace and opens the local RepoCausal surfaces.

## Development

```bash
pnpm build:cli
code extensions/vscode
```

Press F5 from the extension folder to launch an Extension Development Host.

Settings:

- `repocausal.cliPath` defaults to `dist/cli.js`.
- `repocausal.serverUrl` defaults to `http://localhost:3000`.
- `repocausal.root` overrides the MCP authorized root. It defaults to the workspace folder.

The MCP child process is launched with `shell: false`. The extension does not store credentials; inbox authentication remains in the web application.
