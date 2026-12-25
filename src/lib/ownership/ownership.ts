import { promises as fs } from "node:fs";
import path from "node:path";
import { isPathInside } from "@/lib/security/path-containment";
import { nodeCommandRunner } from "@/lib/execution/runner";

export interface BlameCommit {
  sha: string;
  author: string;
  email: string;
  authoredAt: string;
  summary: string;
  lines: number;
  filesChanged: number;
  mergeCommit: boolean;
}

export interface CodeOwnerEntry {
  pattern: string;
  owners: string[];
  source: string;
  line: number;
}

export interface RollbackCandidate {
  sha: string;
  summary: string;
  authoredAt: string;
  filesChanged: number;
  risk: "low" | "medium" | "high";
  reasons: string[];
  command: string;
}

export interface OwnershipReport {
  repositoryRoot: string;
  filePath: string;
  startLine: number;
  endLine: number;
  commits: BlameCommit[];
  owners: Array<{ name: string; email: string; lines: number; commits: number }>;
  codeOwners: string[];
  codeOwnerRules: CodeOwnerEntry[];
  rollback: RollbackCandidate[];
  notification: { to: string[]; subject: string; body: string };
}

export async function collectOwnership(input: {
  repositoryPath: string;
  filePath: string;
  startLine: number;
  endLine: number;
  incidentTitle?: string;
}): Promise<OwnershipReport> {
  if (!Number.isInteger(input.startLine) || !Number.isInteger(input.endLine) || input.startLine < 1 || input.endLine < input.startLine) {
    throw new Error("Invalid line range");
  }
  const repository = await fs.realpath(input.repositoryPath);
  const target = await fs.realpath(path.resolve(repository, input.filePath));
  if (!isPathInside(repository, target)) throw new Error("File is outside the repository");
  const stat = await fs.stat(target);
  if (!stat.isFile()) throw new Error("Target is not a regular file");
  const root = await fs.realpath((await git(repository, ["rev-parse", "--show-toplevel"])).trim());
  if (root !== repository && !isPathInside(repository, root)) throw new Error("Git worktree is outside the authorized repository");
  const filePath = path.relative(root, target).split(path.sep).join("/");
  if (!filePath || filePath.startsWith("..")) throw new Error("File is outside the git worktree");

  const blame = await git(root, ["blame", "--no-textconv", "--line-porcelain", "-L", `${input.startLine},${input.endLine}`, "--", filePath]);
  const commits = parseBlame(blame);
  for (const commit of commits) {
    const details = await git(root, ["show", "-s", "--format=%P%x00%aI%x00%s", commit.sha]);
    const [parents = "", authoredAt = "", summary = ""] = details.trim().split("\0");
    commit.authoredAt = authoredAt;
    commit.summary = summary;
    commit.mergeCommit = parents.trim().split(/\s+/).filter(Boolean).length > 1;
    const files = await git(root, ["show", "--name-only", "--format=", commit.sha]);
    commit.filesChanged = files.split("\n").filter(Boolean).length;
  }
  commits.sort((left, right) => right.authoredAt.localeCompare(left.authoredAt));

  const ownerMap = new Map<string, { name: string; email: string; lines: number; commits: Set<string> }>();
  for (const commit of commits) {
    const key = `${commit.author}|${commit.email}`.toLowerCase();
    const current = ownerMap.get(key) ?? { name: commit.author, email: commit.email, lines: 0, commits: new Set<string>() };
    current.lines += commit.lines;
    current.commits.add(commit.sha);
    ownerMap.set(key, current);
  }
  const owners = [...ownerMap.values()].map((owner) => ({ name: owner.name, email: owner.email, lines: owner.lines, commits: owner.commits.size })).sort((left, right) => right.lines - left.lines);

  const rules = await readCodeOwners(root);
  const matchedRules = rules.filter((rule) => matchesCodeOwnerPattern(filePath, rule.pattern));
  const codeOwners = matchedRules.at(-1)?.owners ?? [];
  const rollback = commits.slice(0, 3).map((commit) => rollbackFor(root, commit));
  const notification = buildNotification(input, filePath, owners, codeOwners, rollback);
  return { repositoryRoot: root, filePath, startLine: input.startLine, endLine: input.endLine, commits, owners, codeOwners, codeOwnerRules: rules, rollback, notification };
}

function parseBlame(output: string): BlameCommit[] {
  const commits = new Map<string, BlameCommit>();
  let current: BlameCommit | null = null;
  for (const line of output.split("\n")) {
    const header = /^([a-f0-9]{40,64}) \d+ \d+(?: \d+)?$/.exec(line);
    if (header) {
      current = commits.get(header[1]) ?? { sha: header[1], author: "", email: "", authoredAt: "", summary: "", lines: 0, filesChanged: 0, mergeCommit: false };
      commits.set(header[1], current);
      continue;
    }
    if (!current) continue;
    if (line.startsWith("author ")) current.author = line.slice(7);
    else if (line.startsWith("author-mail ")) current.email = line.slice(12).replace(/^<|>$/g, "");
    else if (line.startsWith("\t")) current.lines += 1;
  }
  return [...commits.values()];
}

async function readCodeOwners(root: string): Promise<CodeOwnerEntry[]> {
  const candidates = ["CODEOWNERS", ".github/CODEOWNERS", "docs/CODEOWNERS"];
  for (const candidate of candidates) {
    let content = "";
    try {
      const resolved = await fs.realpath(path.join(root, candidate));
      if (!isPathInside(root, resolved)) continue;
      const stat = await fs.stat(resolved);
      if (!stat.isFile()) continue;
      content = await fs.readFile(resolved, "utf8");
    } catch { continue; }
    const rules: CodeOwnerEntry[] = [];
    content.split("\n").forEach((raw, index) => {
      const line = raw.replace(/#.*$/, "").trim();
      if (!line) return;
      const [pattern, ...owners] = line.split(/\s+/);
      if (pattern && owners.length) rules.push({ pattern, owners, source: candidate, line: index + 1 });
    });
    return rules;
  }
  return [];
}

function matchesCodeOwnerPattern(file: string, rawPattern: string): boolean {
  let pattern = rawPattern;
  if (pattern.startsWith("/")) pattern = pattern.slice(1);
  const directoryOnly = pattern.endsWith("/");
  if (directoryOnly) pattern += "**";
  if (!pattern.includes("/")) pattern = `**/${pattern}`;
  const regex = new RegExp(`^${pattern
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*\*/g, "§§")
    .replace(/\*/g, "[^/]*")
    .replace(/\?/g, "[^/]")
    .replace(/§§/g, ".*")}(?:$|/)`);
  return regex.test(file);
}

function rollbackFor(root: string, commit: BlameCommit): RollbackCandidate {
  const reasons: string[] = [];
  if (commit.filesChanged > 10) reasons.push(`${commit.filesChanged} files changed`);
  if (commit.mergeCommit) reasons.push("merge commit");
  if (commit.lines >= 10) reasons.push(`${commit.lines} blamed lines`);
  const ageDays = Math.max(0, (Date.now() - Date.parse(commit.authoredAt)) / 86_400_000);
  if (ageDays > 90) reasons.push(`${Math.round(ageDays)} days old`);
  const risk = commit.mergeCommit || commit.filesChanged > 10 || reasons.length >= 2 ? "high" : reasons.length === 1 ? "medium" : "low";
  return {
    sha: commit.sha,
    summary: commit.summary,
    authoredAt: commit.authoredAt,
    filesChanged: commit.filesChanged,
    risk,
    reasons: reasons.length ? reasons : ["small, recent, non-merge change"],
    command: `git -C ${shellQuote(root)} revert --no-edit ${commit.sha}`
  };
}

function buildNotification(input: { incidentTitle?: string }, file: string, owners: OwnershipReport["owners"], codeOwners: string[], rollback: RollbackCandidate[]): OwnershipReport["notification"] {
  const to = [...new Set([...codeOwners, ...owners.map((owner) => owner.email).filter(Boolean)])];
  const subject = `[Causehound] Ownership review for ${file}`;
  const body = [
    input.incidentTitle ? `Incident: ${input.incidentTitle}` : "Incident ownership review",
    `File: ${file}`,
    codeOwners.length ? `Code owners: ${codeOwners.join(", ")}` : "Code owners: no CODEOWNERS match",
    `Blame owners: ${owners.map((owner) => `${owner.name} <${owner.email}> (${owner.lines} lines)`).join(", ")}`,
    "",
    "Rollback candidates:",
    ...rollback.map((candidate) => `- ${candidate.sha.slice(0, 12)} ${candidate.summary} [${candidate.risk}] ${candidate.command}`),
    "",
    "This is a draft. Causehound does not send notifications without explicit authorization."
  ].join("\n");
  return { to, subject, body };
}

async function git(cwd: string, args: string[]): Promise<string> {
  const result = await nodeCommandRunner.run("git", ["-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null", "-C", cwd, ...args], {
    cwd,
    timeoutMs: 20_000,
    maxBuffer: 8_000_000,
    env: {
      GIT_TERMINAL_PROMPT: "0",
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_SYSTEM: "/dev/null",
      GIT_OPTIONAL_LOCKS: "0"
    }
  });
  if (result.exitCode !== 0) throw new Error(`git ${args[0] ?? ""} failed: ${result.stderr.slice(0, 500)}`);
  return result.stdout;
}

function shellQuote(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`;
}
