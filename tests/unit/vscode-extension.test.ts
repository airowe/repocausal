import { createRequire } from "node:module";
import path from "node:path";
import { promises as fs } from "node:fs";
import os from "node:os";
import { describe, expect, it, vi } from "vitest";

interface Disposable {
  dispose(): void;
}

interface MockServer {
  label: string;
  command: string;
  args: string[];
  env: Record<string, string | number | null>;
  version?: string;
  cwd?: { fsPath: string };
}

interface MockProvider {
  provideMcpServerDefinitions(): Promise<MockServer[]>;
  resolveMcpServerDefinition(server: MockServer): Promise<MockServer | undefined>;
}

type ModuleLoad = (request: string, parent: unknown, isMain: boolean) => unknown;

const require = createRequire(import.meta.url);

function loadExtension(options: { workspaceRoot?: string; cliPath: string }) {
  const workspace = options.workspaceRoot ? { uri: { fsPath: options.workspaceRoot } } : undefined;
  const showErrorMessage = vi.fn();
  const showInformationMessage = vi.fn();
  const statusItem = {
    text: "",
    tooltip: "",
    command: "",
    show: vi.fn(),
    dispose: vi.fn()
  };
  const commands = new Map<string, () => unknown>();
  let provider: MockProvider | undefined;

  class MockEventEmitter implements Disposable {
    readonly event = () => ({ dispose() {} });
    readonly fire = vi.fn();
    dispose() {}
  }

  class MockMcpStdioServerDefinition implements MockServer {
    label: string;
    command: string;
    args: string[];
    env: Record<string, string | number | null>;
    version?: string;
    cwd?: { fsPath: string };

    constructor(
      label: string,
      command: string,
      args: string[] = [],
      env: Record<string, string | number | null> = {},
      version?: string
    ) {
      this.label = label;
      this.command = command;
      this.args = args;
      this.env = env;
      this.version = version;
    }
  }

  const mockVscode = {
    EventEmitter: MockEventEmitter,
    McpStdioServerDefinition: MockMcpStdioServerDefinition,
    StatusBarAlignment: { Left: 1 },
    workspace: {
      workspaceFolders: workspace ? [workspace] : undefined,
      getConfiguration: () => ({
        get: (key: string) => {
          if (key === "cliPath") return options.cliPath;
          if (key === "root") return workspace ? workspace.uri.fsPath : "";
          if (key === "serverUrl") return "http://localhost:3000";
          return undefined;
        }
      }),
      onDidChangeConfiguration: () => ({ dispose() {} }),
      onDidChangeWorkspaceFolders: () => ({ dispose() {} })
    },
    lm: {
      registerMcpServerDefinitionProvider: (id: string, registered: MockProvider) => {
        expect(id).toBe("causehound.mcp");
        provider = registered;
        return { dispose() {} };
      }
    },
    commands: {
      registerCommand: (id: string, handler: () => unknown) => {
        commands.set(id, handler);
        return { dispose() {} };
      }
    },
    window: {
      createStatusBarItem: () => statusItem,
      showErrorMessage,
      showInformationMessage
    },
    env: {
      openExternal: async () => true
    },
    Uri: {
      parse: (value: string) => ({ toString: () => value })
    }
  };

  const moduleLoader = require("node:module") as { _load: ModuleLoad };
  const originalLoad = moduleLoader._load;
  moduleLoader._load = function (request: string, parent: unknown, isMain: boolean) {
    if (request === "vscode") return mockVscode;
    return originalLoad.call(moduleLoader, request, parent, isMain);
  };

  try {
    const extensionPath = path.resolve("extensions/vscode/extension.js");
    delete require.cache[require.resolve(extensionPath)];
    const extension = require(extensionPath) as {
      activate(context: { subscriptions: Disposable[] }): void;
    };
    extension.activate({ subscriptions: [] });
    return { provider, commands, showErrorMessage, showInformationMessage, statusItem };
  } finally {
    moduleLoader._load = originalLoad;
  }
}

describe("Causehound VS Code extension", () => {
  it("registers Causehound as a VS Code MCP server and resolves the CLI path", async () => {
    const workspaceRoot = path.resolve(".");
    const cliPath = path.resolve("package.json");
    const runtime = loadExtension({ workspaceRoot, cliPath });
    expect(runtime.provider).toBeDefined();

    const definitions = await runtime.provider!.provideMcpServerDefinitions();
    expect(definitions).toHaveLength(1);
    expect(definitions[0]).toMatchObject({
      label: "Causehound",
      command: process.execPath,
      args: [cliPath, "mcp", "serve"],
      env: {
        CAUSEHOUND_ROOT: workspaceRoot,
        ELECTRON_RUN_AS_NODE: "1"
      },
      cwd: { fsPath: workspaceRoot }
    });

    const resolved = await runtime.provider!.resolveMcpServerDefinition(definitions[0]);
    expect(resolved).toBe(definitions[0]);
    expect(runtime.showErrorMessage).not.toHaveBeenCalled();

    runtime.commands.get("causehound.checkSetup")?.();
    expect(runtime.showInformationMessage).toHaveBeenCalledWith(
      `Causehound MCP ready: ${cliPath} (CAUSEHOUND_ROOT=${workspaceRoot})`
    );
    expect(runtime.statusItem.text).toBe("$(circle-filled) Causehound MCP");
  });

  it("hides the server and reports setup errors when the CLI is missing", async () => {
    const missingCli = path.resolve("missing-dist-cli.js");
    const runtime = loadExtension({ workspaceRoot: path.resolve("."), cliPath: missingCli });
    expect(runtime.provider).toBeDefined();
    expect(await runtime.provider!.provideMcpServerDefinitions()).toEqual([]);

    runtime.commands.get("causehound.checkSetup")?.();
    expect(runtime.showErrorMessage).toHaveBeenCalledWith(
      `Causehound CLI not found at ${missingCli}. Run pnpm build:cli or set causehound.cliPath.`
    );
    expect(runtime.statusItem.text).toBe("$(warning) Causehound MCP");
  });

  it("returns no definitions when no workspace is open", async () => {
    const runtime = loadExtension({ cliPath: path.resolve("package.json") });
    expect(runtime.provider).toBeDefined();
    expect(await runtime.provider!.provideMcpServerDefinitions()).toEqual([]);

    runtime.commands.get("causehound.checkSetup")?.();
    expect(runtime.showErrorMessage).toHaveBeenCalledWith(
      "Open a workspace folder before using Causehound MCP."
    );
  });
  it("uses an external workspace as cwd while keeping the absolute CLI path", async () => {
    const external = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-vscode-external-"));
    try {
      const cliPath = path.resolve("package.json");
      const runtime = loadExtension({ workspaceRoot: external, cliPath });
      const definitions = await runtime.provider!.provideMcpServerDefinitions();
      expect(definitions).toHaveLength(1);
      expect(definitions[0].args).toEqual([cliPath, "mcp", "serve"]);
      expect(definitions[0].cwd).toEqual({ fsPath: external });
    } finally {
      await fs.rm(external, { recursive: true, force: true });
    }
  });

});
