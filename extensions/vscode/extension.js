/* eslint-disable @typescript-eslint/no-require-imports */
const vscode = require("vscode");
const { spawn } = require("node:child_process");
const path = require("node:path");

let child = null;
let status = null;

function activate(context) {
  status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 20);
  status.command = "causehound.startMcp";
  setStatus(child ? "running" : "ready");
  status.show();

  context.subscriptions.push(status,
    vscode.commands.registerCommand("causehound.startMcp", startMcp),
    vscode.commands.registerCommand("causehound.stopMcp", stopMcp),
    vscode.commands.registerCommand("causehound.openInvestigation", () => openPath("")),
    vscode.commands.registerCommand("causehound.openInbox", () => openPath("/inbox")),
    vscode.commands.registerCommand("causehound.openAdmin", () => openPath("/admin")),
    vscode.commands.registerCommand("causehound.openDependencies", () => openPath("/dependencies"))
  );
}

function startMcp() {
  if (child) {
    vscode.window.showInformationMessage("Causehound MCP server is already running.");
    return;
  }
  const config = vscode.workspace.getConfiguration("causehound");
  const workspace = vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders[0];
  if (!workspace) {
    vscode.window.showErrorMessage("Open a workspace folder before starting Causehound MCP.");
    return;
  }
  const cli = path.isAbsolute(config.get("cliPath")) ? config.get("cliPath") : path.join(workspace.uri.fsPath, config.get("cliPath"));
  const root = config.get("root") || workspace.uri.fsPath;
  child = spawn(process.platform === "win32" ? "node.exe" : "node", [cli, "mcp", "serve"], {
    cwd: workspace.uri.fsPath,
    env: { ...process.env, CAUSEHOUND_ROOT: root },
    stdio: ["pipe", "pipe", "pipe"],
    shell: false
  });
  child.stderr.on("data", data => {
    const text = String(data).trim();
    if (text) console.error("[Causehound MCP]", text);
  });
  child.on("exit", code => {
    child = null;
    setStatus("ready");
    if (code) vscode.window.showWarningMessage(`Causehound MCP exited with code ${code}.`);
  });
  setStatus("running");
  vscode.window.showInformationMessage("Causehound MCP server started.");
}

async function stopMcp() {
  if (!child) return;
  child.kill();
  child = null;
  setStatus("ready");
}

function setStatus(state) {
  if (!status) return;
  status.text = state === "running" ? "$(circle-filled) Causehound MCP" : "$(circle-outline) Causehound";
  status.tooltip = state === "running" ? "Causehound MCP server is running" : "Start Causehound MCP server";
}

async function openPath(suffix) {
  const base = vscode.workspace.getConfiguration("causehound").get("serverUrl").replace(/\/$/, "");
  await vscode.env.openExternal(vscode.Uri.parse(base + suffix));
}

function deactivate() {
  if (child) child.kill();
  child = null;
}

module.exports = { activate, deactivate };
