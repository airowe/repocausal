import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  REQUIRED_MARKETING_PAGES,
  checkExternalLinks,
  extractAnchors,
  extractIds,
  extractLinks,
  validateMarketingSite
} from "@/lib/marketing/site-check";

const tempDirs: string[] = [];
afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe("marketing site", () => {
  it("has every required page with valid local links, anchors and external targets", async () => {
    const report = await validateMarketingSite();
    expect(report.issues).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.pages).toEqual(expect.arrayContaining([...REQUIRED_MARKETING_PAGES]));
    expect(report.localLinks).toBeGreaterThan(50);
    expect(report.anchors).toBeGreaterThan(0);
    expect(report.externalLinks).toBeGreaterThan(20);
    expect(report.externalUrls.every((url) => url.startsWith("https://"))).toBe(true);
  });

  it("extracts links, anchors and ids from HTML", () => {
    const html = '<a href="#top">Top</a><link rel="icon" href="./favicon.svg"><a href="https://example.test/doc">Doc</a><h1 id="top">Title</h1>';
    expect(extractLinks(html)).toEqual(["#top", "./favicon.svg", "https://example.test/doc"]);
    expect(extractAnchors(html)).toEqual(["#top", "https://example.test/doc"]);
    expect(extractIds(html)).toEqual(["top"]);
  });

  it("reports missing pages, broken local links, missing anchors and unsafe or malformed pages", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-marketing-"));
    tempDirs.push(root);
    await fs.writeFile(path.join(root, "index.html"), `<!doctype html>
<html lang="en">
<head><title>Broken</title><meta name="description" content="Broken page"></head>
<body>
  <main id="main-content">
    <h1 id="one">One</h1><h1 id="two">Two</h1>
    <section aria-labelledby="missing-label"><p>Missing label target</p></section>
    <a href="./missing.html">Missing</a>
    <a href="./other.html#missing-anchor">Missing anchor</a>
    <a href="http://insecure.example/">Insecure</a>
    <a href="javascript:alert(1)">Script</a>
    <a href="">Empty</a>
  </main>
</body>
</html>`);
    await fs.writeFile(path.join(root, "other.html"), '<!doctype html><html lang="en"><head><title>Other</title><meta name="description" content="Other"></head><body><main id="main-content"><h1 id="present">Present</h1></main></body></html>');
    const report = await validateMarketingSite(root);
    expect(report.ok).toBe(false);
    expect(report.issues).toContain("Missing required page: evidence.html");
    expect(report.issues).toContain("index.html: missing skip link to #main-content");
    expect(report.issues).toContain("index.html: expected exactly one h1, found 2");
    expect(report.issues).toContain("index.html: aria-labelledby target #missing-label is missing");
    expect(report.issues).toContain("index.html: missing local target ./missing.html");
    expect(report.issues).toContain("index.html: missing anchor ./other.html#missing-anchor");
    expect(report.issues).toContain("index.html: insecure external link http://insecure.example/");
    expect(report.issues).toContain("index.html: javascript link is not allowed");
    expect(report.issues).toContain("index.html: empty link target");
  });

  it("checks external targets and reports HTTP and network failures", async () => {
    const requested: string[] = [];
    const fetchImpl = (async (input: string | URL | Request) => {
      const url = String(input);
      requested.push(url);
      if (url.endsWith("/missing")) return new Response("nope", { status: 404 });
      if (url.endsWith("/offline")) throw new Error("fetch failed");
      return new Response("ok", { status: 200 });
    }) as typeof fetch;
    const issues = await checkExternalLinks(["https://example.test/ok", "https://example.test/ok", "https://example.test/missing", "https://example.test/offline"], fetchImpl);
    expect(requested).toHaveLength(3);
    expect(issues).toEqual([
      "https://example.test/missing: HTTP 404",
      "https://example.test/offline: fetch failed"
    ]);
  });
});
