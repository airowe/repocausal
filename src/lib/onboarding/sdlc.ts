import { execFile } from "node:child_process";
import { constants, promises as fs } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { packRepositoryContext } from "@/lib/ingestion/pack-context";
import { scanRepository } from "@/lib/ingestion/scan-repository";

const execute = promisify(execFile);

export type OnboardStatus = "ready" | "recommended" | "blocked";

export interface OnboardCheck {
  id: string;
  label: string;
  detail: string;
  status: OnboardStatus;
}

export interface OnboardReceipt {
  repositoryPath: string;
  filesIncluded: number;
  estimatedTokens: number;
  repositoryHash: string;
  manifestSha256: string;
}

export interface OnboardReport {
  root: string;
  checks: OnboardCheck[];
  receipt: OnboardReceipt | null;
  commands: {
    developer: string[];
    agent: string[];
    team: string[];
    company: string[];
  };
}

export interface OnboardOptions {
  cwd?: string;
  env?: Record<string, string | undefined>;
  repositoryPath?: string;
  bugReport?: string;
  testCommand?: string;
}

function modelKeyConfigured(env: Record<string, string | undefined>): boolean {
  return Boolean(env.CAUSEHOUND_MODEL_API_KEY?.trim() || env.SUBQ_API_KEY?.trim());
}

function insideRoot(root: string, target: string): boolean {
  const resolvedRoot = path.resolve(root);
  const resolved = path.resolve(target);
  return resolved === resolvedRoot || resolved.startsWith(`${resolvedRoot}${path.sep}`);
}

async function commandExists(command: string): Promise<boolean> {
  try {
    await execute(command, ["--version"], { timeout: 5_000 });
    return true;
  } catch {
    return false;
  }
}

function shellQuote(value: string): string {
  if (/^[A-Za-z0-9_./:-]+$/.test(value)) return value;
  return `'${value.replaceAll("'", `'\\''`)}'`;
}

export async function buildOnboardReport(options: OnboardOptions = {}): Promise<OnboardReport> {
  const env = options.env ?? process.env;
  const cwd = path.resolve(options.cwd ?? process.cwd());
  const configuredRoot = env.CAUSEHOUND_ROOT?.trim();
  const root = path.resolve(configuredRoot || cwd);
  const repositoryPath = options.repositoryPath?.trim() || ".";
  const bugReport = options.bugReport?.trim() || "Describe the failing behavior";
  const testCommand = options.testCommand?.trim() || "pnpm test";
  const checks: OnboardCheck[] = [];

  const nodeMajor = Number(process.versions.node.split(".")[0]);
  const nodeMinor = Number(process.versions.node.split(".")[1]);
  const nodeReady = nodeMajor > 22 || (nodeMajor === 22 && nodeMinor >= 13);
  checks.push({
    id: "node",
    label: "Node.js",
    detail: nodeReady ? `Node ${process.versions.node} meets the 22.13 minimum.` : `Node ${process.versions.node} is below the 22.13 minimum.`,
    status: nodeReady ? "ready" : "blocked"
  });

  const gitReady = await commandExists("git");
  checks.push({
    id: "git",
    label: "Git",
    detail: gitReady ? "Git is available for ownership and isolated checkouts." : "Install Git before scanning a repository or proving a repair.",
    status: gitReady ? "ready" : "blocked"
  });

  const rootStat = await fs.stat(root).catch(() => null);
  checks.push({
    id: "root",
    label: "Authorized root",
    detail: rootStat?.isDirectory()
      ? `${configuredRoot ? "CAUSEHOUND_ROOT" : "The process working directory"} resolves to ${root}. Repository paths must stay inside this directory.`
      : `${configuredRoot ? "CAUSEHOUND_ROOT" : "The process working directory"} does not resolve to a directory: ${root}`,
    status: rootStat?.isDirectory() ? "ready" : "blocked"
  });

  checks.push({
    id: "model-key",
    label: "Model key",
    detail: modelKeyConfigured(env)
      ? "A server-side model key is configured. Live analysis still requires explicit authorization."
      : "No model key is set. Offline replay, scan and review still work. Set CAUSEHOUND_MODEL_API_KEY or SUBQ_API_KEY only on the server process.",
    status: modelKeyConfigured(env) ? "ready" : "recommended"
  });

  const resolvedRepo = path.resolve(cwd, repositoryPath);
  let receipt: OnboardReceipt | null = null;
  if (!rootStat?.isDirectory()) {
    checks.push({
      id: "repository",
      label: "Repository",
      detail: "Fix CAUSEHOUND_ROOT before scanning a repository.",
      status: "blocked"
    });
  } else if (!insideRoot(root, resolvedRepo)) {
    checks.push({
      id: "repository",
      label: "Repository",
      detail: `${resolvedRepo} is outside CAUSEHOUND_ROOT.`,
      status: "blocked"
    });
  } else {
    const repoStat = await fs.stat(resolvedRepo).catch(() => null);
    if (!repoStat?.isDirectory()) {
      checks.push({
        id: "repository",
        label: "Repository",
        detail: `Repository path is not a directory: ${resolvedRepo}`,
        status: "blocked"
      });
    } else {
      try {
        await fs.access(resolvedRepo, constants.R_OK);
        const scan = await scanRepository(resolvedRepo);
        const packed = packRepositoryContext(scan, { mode: "full-context" });
        receipt = {
          repositoryPath: resolvedRepo,
          filesIncluded: packed.receipt.filesIncluded.length,
          estimatedTokens: packed.receipt.estimatedTokens,
          repositoryHash: packed.receipt.repositoryHash,
          manifestSha256: packed.receipt.manifestSha256
        };
        checks.push({
          id: "repository",
          label: "Repository",
          detail: `Local scan packed ${receipt.filesIncluded} files and about ${receipt.estimatedTokens.toLocaleString()} tokens. No model call was made.`,
          status: "ready"
        });
      } catch (error) {
        checks.push({
          id: "repository",
          label: "Repository",
          detail: error instanceof Error ? error.message : String(error),
          status: "blocked"
        });
      }
    }
  }

  const repoArg = shellQuote(repositoryPath);
  const bugArg = shellQuote(bugReport);
  const testArg = shellQuote(testCommand);
  return {
    root,
    checks,
    receipt,
    commands: {
      developer: [
        `pnpm cli scan ${repoArg}`,
        `pnpm cli investigate ${repoArg} --bug ${bugArg} --authorize --run-tests --test-command ${testArg} --out incident.json --patch-out fix.patch --cleanup`
      ],
      agent: [
        "pnpm build:cli",
        "pnpm mcp"
      ],
      team: [
        "Copy examples/github/causehound-investigate.yml into the application repository.",
        "Store CAUSEHOUND_MODEL_API_KEY as a CI secret. The workflow investigates only on workflow_dispatch and never publishes."
      ],
      company: [
        "Deploy the self-hosted app, then open /admin for the first-run checklist.",
        "Point GitHub, Sentry or a generic webhook at POST /api/webhooks/incidents. Intake stores the incident and does not call the model."
      ]
    }
  };
}

export function formatOnboardReport(report: OnboardReport): string {
  const lines = [
    "Causehound SDLC onboarding",
    "",
    "This check is local. It does not send repository content or print secrets.",
    ""
  ];
  for (const check of report.checks) {
    lines.push(`[${check.status}] ${check.label}: ${check.detail}`);
  }
  if (report.receipt) {
    lines.push(
      "",
      `Scan receipt: ${report.receipt.filesIncluded} files, ~${report.receipt.estimatedTokens.toLocaleString()} tokens`,
      `Repository hash: ${report.receipt.repositoryHash}`,
      `Manifest hash: ${report.receipt.manifestSha256}`
    );
  }
  lines.push("", "Developer", ...report.commands.developer.map((item) => `- ${item}`));
  lines.push("", "Coding agent", ...report.commands.agent.map((item) => `- ${item}`));
  lines.push("", "Team CI", ...report.commands.team.map((item) => `- ${item}`));
  lines.push("", "Company", ...report.commands.company.map((item) => `- ${item}`));
  return `${lines.join("\n")}\n`;
}
