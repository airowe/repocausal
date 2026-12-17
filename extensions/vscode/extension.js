/* eslint-disable @typescript-eslint/no-require-imports */
const vscode = require("vscode");
const { spawn } = require("node:child_process");
const path = require("node:path");

let child = null;
let status = null;

function activate(context) {
  status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 20);
  status.command = "repocausal.startMcp";
  setStatus(child ? "running" : "ready");
  status.show();

  context.subscriptions.push(status,
    vscode.commands.registerCommand("repocausal.startMcp", startMcp),
    vscode.commands.registerCommand("repocausal.stopMcp", stopMcp),
    vscode.commands.registerCommand("repocausal.openInvestigation", () => openPath("")),
    vscode.commands.registerCommand("repocausal.openInbox", () => openPath("/inbox")),
    vscode.commands.registerCommand("repocausal.openAdmin", () => openPath("/admin")),
    vscode.commands.registerCommand("repocausal.openDependencies", () => openPath("/dependencies"))
  );
}

function startMcp() {
  if (child) {
    vscode.window.showInformationMessage("RepoCausal MCP server is already running.");
    return;
  }
  const config = vscode.workspace.getConfiguration("repocausal");
  const workspace = vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders[0];
  if (!workspace) {
    vscode.window.showErrorMessage("Open a workspace folder before starting RepoCausal MCP.");
    return;
  }
  const cli = path.isAbsolute(config.get("cliPath")) ? config.get("cliPath") : path.join(workspace.uri.fsPath, config.get("cliPath"));
  const root = config.get("root") || workspace.uri.fsPath;
  child = spawn(process.platform === "win32" ? "node.exe" : "node", [cli, "mcp", "serve"], {
    cwd: workspace.uri.fsPath,
    env: { ...process.env, REPOCAUSAL_ROOT: root },
    stdio: ["pipe", "pipe", "pipe"],
    shell: false
  });
  child.stderr.on("data", data => {
    const text = String(data).trim();
    if (text) console.error("[RepoCausal MCP]", text);
  });
  child.on("exit", code => {
    child = null;
    setStatus("ready");
    if (code) vscode.window.showWarningMessage(`RepoCausal MCP exited with code ${code}.`);
  });
  setStatus("running");
  vscode.window.showInformationMessage("RepoCausal MCP server started.");
}

async function stopMcp() {
  if (!child) return;
  child.kill();
  child = null;
  setStatus("ready");
}

function setStatus(state) {
  if (!status) return;
  status.text = state === "running" ? "$(circle-filled) RepoCausal MCP" : "$(circle-outline) RepoCausal";
  status.tooltip = state === "running" ? "RepoCausal MCP server is running" : "Start RepoCausal MCP server";
}

async function openPath(suffix) {
  const base = vscode.workspace.getConfiguration("repocausal").get("serverUrl").replace(/\/$/, "");
  await vscode.env.openExternal(vscode.Uri.parse(base + suffix));
}

function deactivate() {
  if (child) child.kill();
  child = null;
}

module.exports = { activate, deactivate };
