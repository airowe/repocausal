import { promises as fs } from "node:fs";
import path from "node:path";

export const REQUIRED_MARKETING_PAGES = [
  "index.html",
  "how-it-works.html",
  "evidence.html",
  "quickstart.html",
  "security.html",
  "docs.html"
] as const;

export interface MarketingSiteReport {
  root: string;
  pages: string[];
  localLinks: number;
  anchors: number;
  externalLinks: number;
  externalUrls: string[];
  issues: string[];
  ok: boolean;
}

const LINK_PATTERN = /\b(?:href|src)="([^"]*)"/g;
const ANCHOR_PATTERN = /<a\b[^>]*\bhref="([^"]*)"/g;
const ID_PATTERN = /\bid="([^"]*)"/g;

export function extractLinks(html: string): string[] {
  return [...html.matchAll(LINK_PATTERN)].map((match) => match[1]);
}

export function extractAnchors(html: string): string[] {
  return [...html.matchAll(ANCHOR_PATTERN)].map((match) => match[1]);
}

export function extractIds(html: string): string[] {
  return [...html.matchAll(ID_PATTERN)].map((match) => match[1]);
}

export async function validateMarketingSite(root = path.join(process.cwd(), "marketing")): Promise<MarketingSiteReport> {
  const issues: string[] = [];
  const entries = await fs.readdir(root, { withFileTypes: true });
  const pages = entries.filter((entry) => entry.isFile() && entry.name.endsWith(".html")).map((entry) => entry.name).sort();
  for (const required of REQUIRED_MARKETING_PAGES) {
    if (!pages.includes(required)) issues.push(`Missing required page: ${required}`);
  }

  const documents = new Map<string, string>();
  for (const page of pages) documents.set(page, await fs.readFile(path.join(root, page), "utf8"));
  const ids = new Map<string, Set<string>>();
  for (const [page, content] of documents) ids.set(page, new Set(extractIds(content)));

  let localLinks = 0;
  let anchors = 0;
  let externalLinks = 0;
  const externalUrls = new Set<string>();

  for (const page of pages) {
    const content = documents.get(page)!;
    if (!/<html[^>]*\blang="en"/.test(content)) issues.push(`${page}: missing lang="en"`);
    if (!/<title>[^<]+<\/title>/.test(content)) issues.push(`${page}: missing <title>`);
    if (!/<meta name="description" content="[^"]+"/.test(content)) issues.push(`${page}: missing meta description`);
    if (!/id="main-content"/.test(content)) issues.push(`${page}: missing #main-content`);
    if (!/class="skip-link" href="#main-content"/.test(content)) issues.push(`${page}: missing skip link to #main-content`);
    const h1Count = (content.match(/<h1[\s>]/g) ?? []).length;
    if (h1Count !== 1) issues.push(`${page}: expected exactly one h1, found ${h1Count}`);
    for (const labelledBy of [...content.matchAll(/\baria-labelledby="([^"]+)"/g)].flatMap((match) => match[1].split(/\s+/))) {
      if (labelledBy && !ids.get(page)?.has(labelledBy)) issues.push(`${page}: aria-labelledby target #${labelledBy} is missing`);
    }

    const anchorsOnPage = new Set(extractAnchors(content));
    for (const href of extractLinks(content)) {
      if (!href) {
        issues.push(`${page}: empty link target`);
        continue;
      }
      if (href.startsWith("http://") || href.startsWith("https://")) {
        if (href.startsWith("http://")) issues.push(`${page}: insecure external link ${href}`);
        if (anchorsOnPage.has(href)) {
          externalLinks += 1;
          externalUrls.add(href);
        }
        continue;
      }
      if (href.startsWith("mailto:") || href.startsWith("tel:")) continue;
      if (href.startsWith("javascript:")) {
        issues.push(`${page}: javascript link is not allowed`);
        continue;
      }
      if (href.startsWith("#")) {
        anchors += 1;
        const id = href.slice(1);
        if (!ids.get(page)?.has(id)) issues.push(`${page}: missing anchor ${href}`);
        continue;
      }
      localLinks += 1;
      const [rawPath, fragment] = href.split("#");
      const pathname = rawPath.split("?")[0];
      const target = pathname === "" ? page : path.posix.normalize(path.posix.join(path.posix.dirname(page), pathname));
      if (target.startsWith("..")) {
        issues.push(`${page}: link escapes the marketing root: ${href}`);
        continue;
      }
      if (!documents.has(target)) {
        const exists = await fs.stat(path.join(root, target)).then((stat) => stat.isFile()).catch(() => false);
        if (!exists) {
          issues.push(`${page}: missing local target ${href}`);
          continue;
        }
      }
      if (fragment) {
        let targetIds = ids.get(target);
        if (!targetIds) {
          const targetHtml = await fs.readFile(path.join(root, target), "utf8");
          targetIds = new Set(extractIds(targetHtml));
          ids.set(target, targetIds);
        }
        if (!targetIds.has(fragment)) issues.push(`${page}: missing anchor ${href}`);
      }
    }
  }

  return {
    root,
    pages,
    localLinks,
    anchors,
    externalLinks,
    externalUrls: [...externalUrls],
    issues,
    ok: issues.length === 0
  };
}

export async function checkExternalLinks(urls: string[], fetchImpl: typeof fetch = fetch): Promise<string[]> {
  const issues: string[] = [];
  for (const url of [...new Set(urls)]) {
    try {
      const response = await fetchImpl(url, { method: "GET", redirect: "follow", signal: AbortSignal.timeout(15_000) });
      if (!response.ok) issues.push(`${url}: HTTP ${response.status}`);
      await response.arrayBuffer().catch(() => undefined);
    } catch (error) {
      issues.push(`${url}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return issues;
}
