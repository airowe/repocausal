import path from "node:path";
import { redactSecrets } from "@/lib/ingestion/redact";
import type { RepositoryScan, ScannedFile } from "@/lib/ingestion/types";
import { sha256, stableStringify } from "@/lib/hash";

export interface LintMemory {
  tool: string;
  path: string;
  rules: string[];
}

export interface PracticeProfile {
  repositoryName: string;
  repositoryHash: string;
  packageManager: string | null;
  testRunner: string | null;
  lint: LintMemory[];
  format: {
    indent: string | null;
    quotes: "single" | "double" | null;
    semicolons: boolean | null;
    trailingComma: boolean | null;
    sources: string[];
  };
  conventions: string[];
  digest: string;
}

export interface CodebaseProfile {
  repositoryName: string;
  repositoryHash: string;
  languages: Array<{ language: string; files: number }>;
  directories: string[];
  testFiles: number;
  entryPoints: string[];
  readmeHeading: string | null;
  digest: string;
}

const CONFIG_BYTES = 64_000;
const SAMPLE_FILES = 40;
const LOCKFILES: Array<[string, string]> = [
  ["pnpm-lock.yaml", "pnpm"],
  ["package-lock.json", "npm"],
  ["yarn.lock", "yarn"],
  ["bun.lockb", "bun"],
  ["bun.lock", "bun"],
  ["uv.lock", "uv"],
  ["poetry.lock", "poetry"]
];

export async function extractPracticeProfile(scan: RepositoryScan, repositoryHash: string): Promise<PracticeProfile> {
  const files = new Map(scan.files.map((file) => [file.path, file]));
  const lint = extractLint(scan.files, files.get("package.json")?.content ?? null);
  const format = extractFormat(scan.files, files);
  const packageManager = detectPackageManager(scan);
  const testRunner = detectTestRunner(files.get("package.json")?.content ?? null, scan.files);
  const conventions = [
    ...lint.slice(0, 8).map((item) => `${item.tool} via ${item.path}${item.rules.length ? ` (${item.rules.slice(0, 12).join(", ")})` : ""}`),
    format.indent ? `indent ${format.indent}` : null,
    format.quotes ? `${format.quotes} quotes` : null,
    format.semicolons === true ? "semicolons required" : format.semicolons === false ? "semicolons omitted" : null,
    packageManager ? `package manager ${packageManager}` : null,
    testRunner ? `test runner ${testRunner}` : null,
    tsStrict(files.get("tsconfig.json")?.content ?? files.get("jsconfig.json")?.content)
  ].filter((item): item is string => Boolean(item)).map(oneLine);
  const profile = {
    repositoryName: scan.name,
    repositoryHash,
    packageManager,
    testRunner,
    lint,
    format,
    conventions: conventions.slice(0, 24)
  };
  return { ...profile, digest: sha256(stableStringify({ ...profile, repositoryName: undefined })) };
}

export function extractCodebaseProfile(scan: RepositoryScan, repositoryHash: string): CodebaseProfile {
  const languages = new Map<string, number>();
  const directories = new Map<string, number>();
  for (const file of scan.files) {
    const ext = path.posix.extname(file.path).replace(".", "") || "none";
    languages.set(ext, (languages.get(ext) ?? 0) + 1);
    const top = file.path.split("/")[0] ?? file.path;
    if (file.path.includes("/")) directories.set(top, (directories.get(top) ?? 0) + 1);
  }
  const packageJson = scan.files.find((file) => file.path === "package.json")?.content;
  const readme = scan.files.find((file) => /(?:^|\/)readme(?:\.[^.]+)?$/i.test(file.path));
  const profile = {
    repositoryName: scan.name,
    repositoryHash,
    languages: [...languages.entries()].sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0])).slice(0, 12).map(([language, files]) => ({ language, files })),
    directories: [...directories.entries()].sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0])).slice(0, 16).map(([name]) => name),
    testFiles: scan.files.filter((file) => isTestFile(file)).length,
    entryPoints: entryPoints(packageJson),
    readmeHeading: readme ? firstHeading(readme.content) : null
  };
  return { ...profile, digest: sha256(stableStringify({ ...profile, repositoryName: undefined })) };
}

function extractLint(files: ScannedFile[], packageJson: string | null): LintMemory[] {
  const found: LintMemory[] = [];
  const parsedPackage = packageJson ? parseJson(packageJson) : null;
  if (parsedPackage?.eslintConfig && typeof parsedPackage.eslintConfig === "object") {
    found.push({ tool: "eslint", path: "package.json#eslintConfig", rules: ruleKeys(parsedPackage.eslintConfig) });
  }
  for (const file of files) {
    const base = file.path.split("/").at(-1)?.toLowerCase() ?? "";
    if (/^(?:\.eslintrc(?:\.(?:json|yml|yaml|js|cjs))?|eslint\.config\.(?:js|cjs|mjs|ts|mts))$/.test(base) && !file.path.includes("/")) {
      found.push({ tool: "eslint", path: file.path, rules: eslintRules(file.content) });
    } else if (/^(?:biome\.jsonc?|biome\.json)$/.test(base) && !file.path.includes("/")) {
      found.push({ tool: "biome", path: file.path, rules: nestedRuleNames(parseJson(file.content), ["linter", "rules"]) });
    } else if ((base === "ruff.toml" || base === ".ruff.toml") && !file.path.includes("/")) {
      found.push({ tool: "ruff", path: file.path, rules: tomlList(file.content, "select") });
    } else if (base === "pyproject.toml" && /\[tool\.(?:ruff|pylint)/.test(file.content)) {
      found.push({ tool: file.content.includes("[tool.ruff") ? "ruff" : "pylint", path: file.path, rules: tomlList(file.content, "select") });
    } else if (base === ".flake8" && !file.path.includes("/")) {
      found.push({ tool: "flake8", path: file.path, rules: iniList(file.content, "select") });
    } else if (/^(?:\.golangci\.ya?ml|rustfmt\.toml|\.rustfmt\.toml)$/.test(base) && !file.path.includes("/")) {
      found.push({ tool: base.includes("rust") ? "rustfmt" : "golangci", path: file.path, rules: [] });
    }
  }
  return found.slice(0, 12);
}

function extractFormat(files: ScannedFile[], byPath: Map<string, ScannedFile>): PracticeProfile["format"] {
  const sources: string[] = [];
  let indent: string | null = null;
  let quotes: "single" | "double" | null = null;
  let semicolons: boolean | null = null;
  let trailingComma: boolean | null = null;
  const packageJson = parseJson(byPath.get("package.json")?.content ?? "");
  applyPrettierObject(packageJson?.prettier && typeof packageJson.prettier === "object" ? packageJson.prettier as Record<string, unknown> : null, "package.json#prettier");
  for (const name of [".prettierrc", ".prettierrc.json", ".prettierrc.yaml", ".prettierrc.yml", "prettier.config.js", "prettier.config.cjs", "prettier.config.mjs", "biome.json", "biome.jsonc", ".editorconfig"]) {
    const file = byPath.get(name);
    if (!file) continue;
    if (name.startsWith("prettier.config.")) {
      continue;
    }
    sources.push(file.path);
    if (name === ".editorconfig") {
      applyEditorconfig(file.content);
      continue;
    }
    if (name.startsWith("biome.")) {
      applyBiome(parseJson(file.content));
      continue;
    }
    const parsed = parseJson(file.content);
    if (parsed) applyPrettierObject(parsed, file.path);
    else if (name.endsWith(".yaml") || name.endsWith(".yml")) applyPrettierYaml(file.content);
  }
  const sample = files.filter((file) => file.category === "source").slice(0, SAMPLE_FILES);
  const counts = { tab: 0, single: 0, double: 0, semi: 0, noSemi: 0, trailing: 0, noTrailing: 0 };
  const spaceIndents: number[] = [];
  for (const file of sample) {
    const lines = stripComments(file.content).split("\n").slice(0, 80);
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index] ?? "";
      if (/^\t+\S/.test(line)) counts.tab += 1;
      const spaces = line.match(/^( +)\S/);
      if (spaces) spaceIndents.push(spaces[1]!.length);
      const quoted = stringQuoteCounts(line);
      counts.single += quoted.single;
      counts.double += quoted.double;
      if (/;\s*$/.test(line)) counts.semi += 1;
      else if (/\S$/.test(line) && !/[{}()[\],]$/.test(line) && !line.trim().startsWith("*")) counts.noSemi += 1;
      if (/,\s*$/.test(line)) {
        const next = lines.slice(index + 1).find((item) => item.trim());
        if (next && /^[}\])]/.test(next.trim())) counts.trailing += 1;
        else counts.noTrailing += 1;
      }
    }
  }
  if (!indent) {
    const unit = indentUnit(spaceIndents);
    if (counts.tab > spaceIndents.length) indent = "tabs";
    else if (unit) indent = `${unit} spaces`;
  }
  if (!quotes && (counts.single > 0 || counts.double > 0)) quotes = counts.single >= counts.double ? "single" : "double";
  if (semicolons === null && (counts.semi > 0 || counts.noSemi > 0)) semicolons = counts.semi >= counts.noSemi;
  if (trailingComma === null && counts.trailing > counts.noTrailing) trailingComma = true;
  if (trailingComma === null && counts.noTrailing > 0) trailingComma = false;
  if (sample.length) sources.push("sampled-source");
  return { indent, quotes, semicolons, trailingComma, sources: [...new Set(sources)].slice(0, 8) };

  function applyPrettierObject(parsed: Record<string, unknown> | null, source: string): void {
    if (!parsed) return;
    if (!sources.includes(source) && source.includes("#")) sources.push(source);
    if (parsed.useTabs === true) indent = "tabs";
    else if (typeof parsed.tabWidth === "number") indent = `${parsed.tabWidth} spaces`;
    if (parsed.singleQuote === true) quotes = "single";
    if (parsed.singleQuote === false) quotes = "double";
    if (typeof parsed.semi === "boolean") semicolons = parsed.semi;
    if (parsed.trailingComma === "none") trailingComma = false;
    if (typeof parsed.trailingComma === "string" && parsed.trailingComma !== "none") trailingComma = true;
  }

  function applyPrettierYaml(content: string): void {
    if (/useTabs:\s*true/.test(content)) indent = "tabs";
    const width = content.match(/tabWidth:\s*(\d+)/);
    if (indent !== "tabs" && width) indent = `${width[1]} spaces`;
    if (/singleQuote:\s*true/.test(content)) quotes = "single";
    if (/singleQuote:\s*false/.test(content)) quotes = "double";
    if (/semi:\s*true/.test(content)) semicolons = true;
    if (/semi:\s*false/.test(content)) semicolons = false;
  }

  function applyBiome(parsed: Record<string, unknown> | null): void {
    const formatter = parsed?.formatter && typeof parsed.formatter === "object" ? parsed.formatter as Record<string, unknown> : parsed;
    if (!formatter) return;
    const javascript = parsed?.javascript && typeof parsed.javascript === "object" ? parsed.javascript as Record<string, unknown> : null;
    const jsFormatter = javascript?.formatter && typeof javascript.formatter === "object" ? javascript.formatter as Record<string, unknown> : null;
    const style = jsFormatter ?? formatter;
    if (indent === null && style.indentStyle === "tab") indent = "tabs";
    if (indent === null && style.indentStyle === "space" && typeof style.indentWidth === "number") indent = `${style.indentWidth} spaces`;
    if (quotes === null && style.quoteStyle === "single") quotes = "single";
    if (quotes === null && style.quoteStyle === "double") quotes = "double";
    if (semicolons === null && style.semicolons === "always") semicolons = true;
    if (semicolons === null && style.semicolons === "asNeeded") semicolons = false;
    if (trailingComma === null && style.trailingCommas === "none") trailingComma = false;
    if (trailingComma === null && typeof style.trailingCommas === "string" && style.trailingCommas !== "none") trailingComma = true;
  }

  function applyEditorconfig(content: string): void {
    const section = editorconfigSection(content);
    if (indent === null && /indent_style\s*=\s*tab/.test(section)) indent = "tabs";
    const size = section.match(/indent_size\s*=\s*(\d+)/);
    if (indent === null && size) indent = `${size[1]} spaces`;
    if (quotes === null && /quote_type\s*=\s*single/.test(section)) quotes = "single";
    if (quotes === null && /quote_type\s*=\s*double/.test(section)) quotes = "double";
  }
}

function detectPackageManager(scan: RepositoryScan): string | null {
  const excluded = new Set(scan.excluded.map((item) => item.path));
  for (const [file, manager] of LOCKFILES) {
    if (excluded.has(file) || scan.files.some((item) => item.path === file)) return manager;
  }
  const declared = declaredPackageManager(scan.files.find((file) => file.path === "package.json")?.content ?? null);
  if (declared) return declared;
  if (scan.files.some((file) => file.path === "pyproject.toml" || file.path === "requirements.txt")) return "pip";
  if (scan.files.some((file) => file.path === "go.mod")) return "go";
  if (scan.files.some((file) => file.path === "Cargo.toml")) return "cargo";
  return null;
}

function detectTestRunner(packageJson: string | null, files: ScannedFile[]): string | null {
  const parsed = packageJson ? parseJson(packageJson) : null;
  const scripts = parsed?.scripts && typeof parsed.scripts === "object" ? parsed.scripts as Record<string, unknown> : {};
  const test = typeof scripts.test === "string" ? scripts.test : "";
  if (/\bvitest\b/.test(test)) return "vitest";
  if (/\bjest\b/.test(test)) return "jest";
  if (/\bpytest\b/.test(test)) return "pytest";
  if (/\bgo test\b/.test(test)) return "go test";
  if (/\bcargo test\b/.test(test)) return "cargo test";
  if (/\bnode\b/.test(test) && /--test\b/.test(test)) return "node test";
  if (files.some((file) => /^vitest\.config\./.test(file.path))) return "vitest";
  if (files.some((file) => /^jest\.config\./.test(file.path))) return "jest";
  if (files.some((file) => file.path === "pytest.ini" || file.path.endsWith("/conftest.py"))) return "pytest";
  if (files.some((file) => file.path.endsWith("_test.go"))) return "go test";
  const tests = files.filter((file) => isTestFile(file));
  if (tests.some((file) => /(?:from|require\()\s*["']vitest["']/.test(file.content))) return "vitest";
  if (tests.some((file) => /(?:from|require\()\s*["']@jest\/globals["']|(?:from|require\()\s*["']jest["']/.test(file.content))) return "jest";
  if (tests.some((file) => /\bimport pytest\b|\bfrom pytest\b/.test(file.content))) return "pytest";
  if (tests.length) return "project tests";
  return null;
}

function isTestFile(file: ScannedFile): boolean {
  if (/(?:^|\/)fixtures?\//.test(file.path) && !/\.(?:test|spec)\.[^.]+$/.test(file.path)) return false;
  return file.category === "test"
    || /(?:^|\/)(?:test|tests|spec|specs|__tests__)\//.test(file.path)
    || /\.(?:test|spec)\.[^.]+$/.test(file.path)
    || file.path.endsWith("_test.go")
    || file.path.endsWith("/conftest.py");
}

function declaredPackageManager(packageJson: string | null): string | null {
  const parsed = packageJson ? parseJson(packageJson) : null;
  const value = typeof parsed?.packageManager === "string" ? parsed.packageManager : "";
  const name = value.split("@")[0]?.trim();
  return name && /^(?:npm|pnpm|yarn|bun)$/.test(name) ? name : null;
}

function indentUnit(values: number[]): number | null {
  const positive = values.filter((value) => value > 0);
  if (!positive.length) return null;
  const gcd = positive.reduce((left, right) => greatestCommonDivisor(left, right));
  return gcd === 2 || gcd === 4 || gcd === 8 ? gcd : positive.filter((value) => value === 2).length >= positive.filter((value) => value === 4).length ? 2 : 4;
}

function greatestCommonDivisor(left: number, right: number): number {
  let a = Math.abs(left);
  let b = Math.abs(right);
  while (b) {
    const next = a % b;
    a = b;
    b = next;
  }
  return a || 1;
}

function eslintRules(content: string): string[] {
  const parsed = parseJson(content);
  if (parsed?.rules && typeof parsed.rules === "object") return Object.keys(parsed.rules as Record<string, unknown>).map(oneLine).slice(0, 40);
  return [...content.matchAll(/["'](@?[\w/-]+)["']\s*:/g)].map((match) => match[1]).filter((name) => name.includes("-") || name.startsWith("@")).slice(0, 40);
}

function nestedRuleNames(parsed: Record<string, unknown> | null, keys: string[]): string[] {
  let current: unknown = parsed;
  for (const key of keys) {
    if (!current || typeof current !== "object") return [];
    current = (current as Record<string, unknown>)[key];
  }
  return current && typeof current === "object" ? Object.keys(current as Record<string, unknown>).map(oneLine).slice(0, 40) : [];
}

function ruleKeys(value: unknown): string[] {
  if (!value || typeof value !== "object") return [];
  const rules = (value as Record<string, unknown>).rules;
  return rules && typeof rules === "object" ? Object.keys(rules as Record<string, unknown>).map(oneLine).slice(0, 40) : [];
}

function parseJson(content: string): Record<string, unknown> | null {
  const trimmed = stripJsonComments(content).trim();
  if (!trimmed.startsWith("{") || trimmed.length > CONFIG_BYTES) return null;
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

function stripJsonComments(content: string): string {
  let output = "";
  let quote: "'" | "\"" | null = null;
  for (let index = 0; index < content.length; index += 1) {
    const char = content[index]!;
    const next = content[index + 1];
    if (quote) {
      output += char;
      if (char === "\\" && next) {
        output += next;
        index += 1;
      } else if (char === quote) quote = null;
      continue;
    }
    if (char === "'" || char === "\"") {
      quote = char;
      output += char;
      continue;
    }
    if (char === "/" && next === "/") {
      while (index < content.length && content[index] !== "\n") index += 1;
      output += "\n";
      continue;
    }
    if (char === "/" && next === "*") {
      index += 2;
      while (index < content.length && !(content[index] === "*" && content[index + 1] === "/")) index += 1;
      index += 1;
      continue;
    }
    output += char;
  }
  return output.replace(/,\s*([}\]])/g, "$1");
}

function stripComments(content: string): string {
  return content.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/.*$/gm, "");
}

function stringQuoteCounts(line: string): { single: number; double: number } {
  const single = (line.match(/'(?:\\.|[^'\\])*'/g) ?? []).length;
  const double = (line.match(/"(?:\\.|[^"\\])*"/g) ?? []).length;
  return { single, double };
}

function tomlList(content: string, key: string): string[] {
  const match = content.match(new RegExp(`${key}\\s*=\\s*\\[([^\\]]*)\\]`));
  return match ? [...match[1].matchAll(/["']([^"']+)["']/g)].map((item) => oneLine(item[1])).slice(0, 40) : [];
}

function iniList(content: string, key: string): string[] {
  const match = content.match(new RegExp(`^${key}\\s*=\\s*(.+)$`, "m"));
  return match ? match[1].split(/[,\s]+/).map((item) => oneLine(item)).filter(Boolean).slice(0, 40) : [];
}

function tsStrict(content: string | undefined): string | null {
  const parsed = content ? parseJson(content) : null;
  const compiler = parsed?.compilerOptions && typeof parsed.compilerOptions === "object" ? parsed.compilerOptions as Record<string, unknown> : null;
  if (!compiler) return null;
  return compiler.strict === true ? "TypeScript strict mode" : "TypeScript config present";
}

function entryPoints(packageJson: string | undefined): string[] {
  const parsed = packageJson ? parseJson(packageJson) : null;
  if (!parsed) return [];
  return [parsed.main, parsed.module, parsed.types, parsed.bin]
    .flatMap((value) => typeof value === "string" ? [value] : value && typeof value === "object" ? Object.values(value as Record<string, unknown>).filter((item): item is string => typeof item === "string") : [])
    .map((value) => redactSecrets(value).content)
    .slice(0, 8);
}

function firstHeading(content: string): string | null {
  const line = content.split("\n").map((item) => item.trim()).find((item) => item.startsWith("#"));
  return line ? oneLine(redactSecrets(line.replace(/^#+\s*/, "")).content).slice(0, 160) : null;
}

function editorconfigSection(content: string): string {
  const sections = content.split(/^\s*\[/m);
  const preferred = sections.find((section) => /^\*\]/.test(section)) ?? sections.find((section) => /^\*\.[^\]]+\]/.test(section) && !/makefile/i.test(section));
  return preferred ?? content;
}

function oneLine(value: string): string {
  return value.replace(/[\r\n\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim();
}
