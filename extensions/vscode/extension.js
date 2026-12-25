/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require("node:fs");
const path = require("node:path");
const vscode = require("vscode");

const MCP_PROVIDER_ID = "causehound.mcp";

function firstWorkspaceFolder() {
  return vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders[0];
}

function cliPathFor(workspace) {
  const configured = String(vscode.workspace.getConfiguration("causehound").get("cliPath") || "").trim();
  if (!configured) return "";
  return path.isAbsolute(configured) ? configured : path.join(workspace.uri.fsPath, configured);
}

function rootFor(workspace) {
  return vscode.workspace.getConfiguration("causehound").get("root") || workspace.uri.fsPath;
}

function serverDefinition(workspace) {
  const server = new vscode.McpStdioServerDefinition(
    "Causehound",
    process.execPath,
    [cliPathFor(workspace), "mcp", "serve"],
    { CAUSEHOUND_ROOT: rootFor(workspace), ELECTRON_RUN_AS_NODE: "1" },
    "0.1.0"
  );
  server.cwd = workspace.uri;
  return server;
}

function activate(context) {
  const changes = new vscode.EventEmitter();
  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 20);
  status.command = "causehound.checkSetup";

  function updateStatus() {
    const workspace = firstWorkspaceFolder();
    const cli = workspace ? cliPathFor(workspace) : null;
    const ready = Boolean(cli && fs.existsSync(cli));
    status.text = ready ? "$(circle-filled) Causehound MCP" : "$(warning) Causehound MCP";
    status.tooltip = ready
      ? `MCP server: ${cli} (CAUSEHOUND_ROOT=${rootFor(workspace)})`
      : "Causehound CLI not found. Run pnpm build:cli or set causehound.cliPath.";
    status.show();
  }

  function checkSetup() {
    const workspace = firstWorkspaceFolder();
    if (!workspace) {
      vscode.window.showErrorMessage("Open a workspace folder before using Causehound MCP.");
      return;
    }
    const cli = cliPathFor(workspace);
    if (!fs.existsSync(cli)) {
      vscode.window.showErrorMessage(`Causehound CLI not found at ${cli}. Run pnpm build:cli or set causehound.cliPath.`);
      return;
    }
    vscode.window.showInformationMessage(`Causehound MCP ready: ${cli} (CAUSEHOUND_ROOT=${rootFor(workspace)})`);
  }

  const provider = {
    onDidChangeMcpServerDefinitions: changes.event,
    provideMcpServerDefinitions: async () => {
      const workspace = firstWorkspaceFolder();
      if (!workspace || !fs.existsSync(cliPathFor(workspace))) return [];
      return [serverDefinition(workspace)];
    },
    resolveMcpServerDefinition: async (server) => {
      const workspace = firstWorkspaceFolder();
      if (!workspace) {
        vscode.window.showErrorMessage("Open a workspace folder before using Causehound MCP.");
        return undefined;
      }
      const cli = cliPathFor(workspace);
      if (!fs.existsSync(cli)) {
        vscode.window.showErrorMessage(`Causehound CLI not found at ${cli}. Run pnpm build:cli or set causehound.cliPath.`);
        return undefined;
      }
      server.command = process.execPath;
      server.args = [cli, "mcp", "serve"];
      server.env = { ...server.env, CAUSEHOUND_ROOT: rootFor(workspace), ELECTRON_RUN_AS_NODE: "1" };
      server.cwd = workspace.uri;
      return server;
    }
  };

  context.subscriptions.push(
    changes,
    status,
    vscode.lm.registerMcpServerDefinitionProvider(MCP_PROVIDER_ID, provider),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration("causehound")) {
        updateStatus();
        changes.fire();
      }
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      updateStatus();
      changes.fire();
    }),
    vscode.commands.registerCommand("causehound.checkSetup", checkSetup),
    vscode.commands.registerCommand("causehound.openInvestigation", () => openPath("")),
    vscode.commands.registerCommand("causehound.openInbox", () => openPath("/inbox")),
    vscode.commands.registerCommand("causehound.openAdmin", () => openPath("/admin")),
    vscode.commands.registerCommand("causehound.openDependencies", () => openPath("/dependencies"))
  );
  updateStatus();
}

async function openPath(suffix) {
  const base = vscode.workspace.getConfiguration("causehound").get("serverUrl").replace(/\/$/, "");
  await vscode.env.openExternal(vscode.Uri.parse(base + suffix));
}

module.exports = { activate };
