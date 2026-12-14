import type { FileCategory } from "./types";

export const DEFAULT_IGNORES = [
  ".git/",
  ".hg/",
  ".svn/",
  "node_modules/",
  ".venv/",
  "venv/",
  "__pycache__/",
  "*.tsbuildinfo",
  "*.pyc",
  ".pnpm-store/",
  ".tox/",
  ".gradle/",
  ".yarn/cache/",
  "test-results/",
  "playwright-report/",
  "bower_components/",
  "vendor/",
  ".next/",
  ".nuxt/",
  ".turbo/",
  ".cache/",
  ".repocausal/",
  "dist/",
  "build/",
  "out/",
  "coverage/",
  "target/",
  "Pods/",
  "DerivedData/",
  "*.min.js",
  "*.min.css",
  "*.map",
  "*.lock",
  "pnpm-lock.yaml",
  "package-lock.json",
  "yarn.lock",
  "*.snap",
  "*.log"
];

const GENERATED_MARKERS = [
  "@generated",
  "code generated",
  "do not edit",
  "automatically generated",
  "this file was generated"
];

export function categorizeFile(path: string): FileCategory {
  const lower = path.toLowerCase();
  if (/(?:^|\/)(?:package\.json|pyproject\.toml|cargo\.toml|go\.mod|gemfile|pom\.xml|build\.gradle|composer\.json)$/.test(lower)) {
    return "manifest";
  }
  if (/(?:^|\/)(?:tsconfig|jsconfig|next\.config|vite\.config|vitest\.config|playwright\.config|tailwind\.config|eslint\.config|\.env\.example)[^/]*$/.test(lower)) {
    return "config";
  }
  if (/(?:^|\/)(?:dockerfile|makefile|justfile|procfile|\.github\/)/.test(lower)) return "config";
  if (/(?:^|\/)(?:schema|migrations?|prisma)\b/.test(lower) || /\.(?:sql|prisma)$/.test(lower)) return "schema";
  if (/(?:^|\/)(?:test|tests|spec|specs|__tests__|fixtures?)\//.test(lower) || /\.(?:test|spec)\.[^.]+$/.test(lower)) {
    return "test";
  }
  if (/\.(?:md|mdx|rst|adoc|txt)$/.test(lower) || /(?:^|\/)(?:docs?|documentation)\//.test(lower)) {
    return "documentation";
  }
  if (/\.(?:ts|tsx|js|jsx|mjs|cjs|py|go|rs|java|kt|kts|swift|rb|php|cs|cpp|c|h|hpp|vue|svelte|astro|graphql|gql)$/.test(lower)) {
    return "source";
  }
  if (/(?:^|\/)(?:package\.json|requirements\.txt|pyproject\.toml|go\.sum)$/.test(lower)) {
    return "manifest";
  }
  return "other";
}

export function isLikelyGenerated(path: string, content: string): boolean {
  const head = content.slice(0, 2_000).toLowerCase();
  return GENERATED_MARKERS.some((marker) => head.includes(marker));
}

export function priorityFor(category: FileCategory, path: string): number {
  const lower = path.toLowerCase();
  let score = 0;
  if (category === "manifest") score += 90;
  if (category === "config") score += 80;
  if (category === "schema") score += 75;
  if (category === "source") score += 70;
  if (category === "test") score += 60;
  if (category === "documentation") score += 40;
  if (category === "other") score += 10;
  if (/(?:^|\/)(?:readme|architecture|adr|contributing)/.test(lower)) score += 12;
  if (/(?:^|\/)(?:index|main|app|server|routes?|config|env|auth|db|database|cache|time|date|feature|migration)\b/.test(lower)) {
    score += 15;
  }
  score -= Math.min(20, path.split("/").length * 2);
  return score;
}
