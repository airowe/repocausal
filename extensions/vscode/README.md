# Causehound VS Code extension

Registers Causehound as a local stdio MCP server with VS Code through `vscode.lm.registerMcpServerDefinitionProvider` and opens the local Causehound surfaces.

The extension requires VS Code 1.101 or newer. It does not bundle the Causehound CLI: build it first with `pnpm build:cli` at the Causehound repository root. The MCP server process uses VS Code's bundled Node runtime with `ELECTRON_RUN_AS_NODE=1`.

## Development

```bash
pnpm build:cli
code extensions/vscode
```

Press F5 from the extension folder to launch an Extension Development Host.

Settings:

- `causehound.cliPath` defaults to `dist/cli.js`, resolved from the first workspace folder. Set an absolute path to use an installed Causehound checkout from another workspace.
- `causehound.serverUrl` defaults to `http://localhost:3000`.
- `causehound.root` overrides the MCP authorized root. It defaults to the first workspace folder.

The server definition is registered as provider `causehound.mcp`. Run `Causehound: Check MCP Setup` to see the resolved CLI path and authorized root, or to get the setup error when `dist/cli.js` is missing. To connect from a non-VS Code client, or to configure VS Code without this extension, see [docs/agents.md](../../docs/agents.md).
