import { isUtf8 } from "node:buffer";
import { constants, promises as fs } from "node:fs";
import path from "node:path";
import ignore, { type Ignore } from "ignore";
import { sha256 } from "@/lib/hash";
import { mapLimit } from "@/lib/concurrency";
import { providerSettings } from "@/lib/runtime/settings";
import { DEFAULT_IGNORES, categorizeFile, isLikelyGenerated, priorityFor } from "./filters";
import { looksLikeSecretPath, redactSecrets } from "./redact";
import { estimateTokens } from "./token-estimate";
import type { RepositoryScan, ScannedFile } from "./types";

const MAX_FILE_BYTES = 1_500_000;
const MAX_FILES = 20_000;
const MAX_SCAN_BYTES = 128 * 1024 * 1024;
const mandatoryIgnores = ignore().add(DEFAULT_IGNORES);

export async function scanRepository(rootInput: string): Promise<RepositoryScan> {
  const root = path.resolve(rootInput);
  const stat = await fs.stat(root).catch(() => null);
  if (!stat?.isDirectory()) throw new Error(`Repository path is not a directory: ${root}`);

  const gitignore = await loadGitignore(root);
  const files: ScannedFile[] = [];
  const excluded: RepositoryScan["excluded"] = [];
  const pending: Array<{ absolutePath: string; relativePath: string; size: number }> = [];
  let totalBytes = 0;
  let redactions = 0;

  async function walk(directory: string): Promise<void> {

    const entries = await fs.readdir(directory, { withFileTypes: true });
    entries.sort((left, right) => left.name.localeCompare(right.name, "en-US"));
    for (const entry of entries) {
      const absolutePath = path.join(directory, entry.name);
      const relativePath = toPosix(path.relative(root, absolutePath));
      const safeName = redactSecrets(entry.name);
      if (safeName.redactions) {
        excluded.push({ path: "[REDACTED]/" + excluded.length, reason: "secret", bytes: 0 });
        continue;
      }
      if (entry.isSymbolicLink() || /[\\\p{Cc}\p{Cf}]/u.test(entry.name)) {
        excluded.push({ path: relativePath, reason: "unsupported", bytes: 0 });
        continue;
      }
      if (entry.isDirectory() && looksLikeSecretPath(relativePath)) {
        excluded.push({ path: relativePath + "/", reason: "secret", bytes: 0 });
        continue;
      }
      if (entry.isDirectory()) {
        if (shouldIgnore(relativePath + "/", gitignore)) {
          excluded.push({ path: relativePath + "/", reason: ignoreReason(relativePath + "/"), bytes: 0 });
          continue;
        }
        await walk(absolutePath);
        continue;
      }
      if (!entry.isFile()) continue;

      const fileStat = await fs.lstat(absolutePath);
      if (shouldIgnore(relativePath, gitignore)) {
        excluded.push({ path: relativePath, reason: ignoreReason(relativePath), bytes: fileStat.size });
        continue;
      }
      if (looksLikeSecretPath(relativePath)) {
        excluded.push({ path: relativePath, reason: "secret", bytes: fileStat.size });
        continue;
      }
      if (fileStat.size > MAX_FILE_BYTES) {
        excluded.push({ path: relativePath, reason: "too-large", bytes: fileStat.size });
        continue;
      }

      if (pending.length >= MAX_FILES) {
        excluded.push({ path: relativePath, reason: "budget", bytes: fileStat.size });
        continue;
      }
      pending.push({ absolutePath, relativePath, size: fileStat.size });
    }
  }

  await walk(root);
  const processed = await mapLimit(pending, scanConcurrency(), async (item) => {
    const buffer = await readRegularFile(item.absolutePath);
    if (!buffer) return { kind: "excluded" as const, entry: { path: item.relativePath, reason: "unsupported" as const, bytes: item.size } };
    if (isBinary(buffer)) return { kind: "excluded" as const, entry: { path: item.relativePath, reason: "binary" as const, bytes: item.size } };
    const raw = buffer.toString("utf8");
    const category = categorizeFile(item.relativePath);
    if (isLikelyGenerated(item.relativePath, raw)) return { kind: "excluded" as const, entry: { path: item.relativePath, reason: "generated" as const, bytes: item.size } };
    const redacted = redactSecrets(raw);
    return {
      kind: "included" as const,
      file: {
        path: item.relativePath,
        absolutePath: item.absolutePath,
        content: redacted.content,
        bytes: item.size,
        estimatedTokens: estimateTokens(redacted.content),
        sha256: sha256(redacted.content),
        category,
        redactions: redacted.redactions,
        priority: priorityFor(category, item.relativePath)
      }
    };
  });
  for (const result of processed) {
    if (result.kind === "excluded") {
      excluded.push(result.entry);
      continue;
    }
    if (files.length >= MAX_FILES || totalBytes + result.file.bytes > MAX_SCAN_BYTES) {
      excluded.push({ path: result.file.path, reason: "budget", bytes: result.file.bytes });
      continue;
    }
    files.push(result.file);
    totalBytes += result.file.bytes;
    redactions += result.file.redactions;
  }
  files.sort((left, right) => right.priority - left.priority || left.path.localeCompare(right.path, "en-US"));
  return {
    root,
    name: redactSecrets(path.basename(root)).content.replace(/[\p{Cc}\p{Cf}]/gu, "_"),
    files,
    excluded: excluded.sort((left, right) => left.path.localeCompare(right.path, "en-US")),
    totalBytes,
    redactions
  };
}

export async function scanSingleFile(fileInput: string): Promise<RepositoryScan> {
  const absolutePath = path.resolve(fileInput);
  const stat = await fs.lstat(absolutePath).catch(() => null);
  if (!stat) throw new Error(`Path does not exist: ${absolutePath}`);
  if (stat.isSymbolicLink()) throw new Error(`Cannot scan a symbolic link: ${absolutePath}`);
  if (!stat.isFile()) throw new Error(`Path is not a regular file: ${absolutePath}`);
  if (/[\\\p{Cc}\p{Cf}]/u.test(path.basename(absolutePath))) throw new Error(`Unsupported file name: ${path.basename(absolutePath)}`);
  const relativePath = displayPath(absolutePath);
  if (looksLikeSecretPath(relativePath) || looksLikeSecretPath(absolutePath)) throw new Error(`Refusing to scan secret-bearing path: ${relativePath}`);
  if (stat.size > MAX_FILE_BYTES) throw new Error(`File is too large to scan: ${relativePath}`);
  const buffer = await readRegularFile(absolutePath);
  if (!buffer) throw new Error(`Cannot safely read file: ${relativePath}`);
  if (isBinary(buffer)) throw new Error(`File is binary or not valid UTF-8: ${relativePath}`);
  const raw = buffer.toString("utf8");
  if (isLikelyGenerated(relativePath, raw)) throw new Error(`Refusing to scan generated file: ${relativePath}`);
  const redacted = redactSecrets(raw);
  const category = categorizeFile(relativePath);
  const file: ScannedFile = {
    path: relativePath,
    absolutePath,
    content: redacted.content,
    bytes: stat.size,
    estimatedTokens: estimateTokens(redacted.content),
    sha256: sha256(redacted.content),
    category,
    redactions: redacted.redactions,
    priority: priorityFor(category, relativePath)
  };
  return {
    root: path.dirname(absolutePath),
    name: redactSecrets(path.basename(absolutePath)).content.replace(/[\p{Cc}\p{Cf}]/gu, "_"),
    files: [file],
    excluded: [],
    totalBytes: file.bytes,
    redactions: file.redactions
  };
}

function displayPath(absolutePath: string): string {
  const relative = toPosix(path.relative(process.cwd(), absolutePath));
  return relative && !relative.startsWith("..") && !path.isAbsolute(relative) ? relative : path.basename(absolutePath);
}

async function readRegularFile(filename: string): Promise<Buffer | null> {
  const file = await fs.open(filename, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > MAX_FILE_BYTES) return null;
    return await file.readFile();
  } finally {
    await file.close();
  }
}

async function loadGitignore(root: string): Promise<Ignore> {
  const filename = path.join(root, ".gitignore");
  const stat = await fs.lstat(filename).catch((error) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (!stat?.isFile()) return ignore();
  const content = await readRegularFile(filename);
  if (!content) throw new Error("Cannot safely read .gitignore");
  return ignore().add(content.toString("utf8"));
}

function shouldIgnore(relativePath: string, gitignore: Ignore): boolean {
  return mandatoryIgnores.ignores(relativePath) || gitignore.ignores(relativePath);
}

function ignoreReason(relativePath: string): "ignored" | "dependency" | "build-output" {
  if (/(?:^|\/)(?:node_modules|vendor|Pods|bower_components)\//.test(relativePath)) return "dependency";
  if (/(?:^|\/)(?:dist|build|out|coverage|\.next|target|DerivedData)\//.test(relativePath)) return "build-output";
  return "ignored";
}

function isBinary(buffer: Buffer): boolean {
  const sample = buffer.subarray(0, Math.min(buffer.length, 8_192));
  if (buffer.includes(0) || !isUtf8(buffer)) return true;
  let suspicious = 0;
  for (const byte of sample) {
    if (byte < 7 || (byte > 13 && byte < 32)) suspicious += 1;
  }
  return sample.length > 0 && suspicious / sample.length > 0.3;
}

function toPosix(value: string): string {
  return value.split(path.sep).join("/");
}

function scanConcurrency(): number {
  const value = Number(providerSettings().scanConcurrency ?? 8);
  return Number.isInteger(value) ? Math.max(1, Math.min(32, value)) : 8;
}

