import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const BASE = "http://127.0.0.1:4173";
const PAGES = [
  { path: "/", heading: "Find the real cause in your repository, with evidence you can inspect." },
  { path: "/how-it-works.html", heading: "From untrusted repository text to an inspectable repair." },
  { path: "/evidence.html", heading: "Claims you can check against recorded runs." },
  { path: "/quickstart.html", heading: "First useful result in 15 minutes, without a Savant key." },
  { path: "/security.html", heading: "What is verified, what is limited, and what is not claimed." },
  { path: "/docs.html", heading: "Every claim has a document behind it." }
];

async function expectNoSeriousViolations(page: Page, route: string) {
  await page.goto(`${BASE}${route}`);
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  const serious = results.violations.filter((violation) => violation.impact === "serious" || violation.impact === "critical");
  expect(serious.map((violation) => ({ id: violation.id, impact: violation.impact, targets: violation.nodes.map((node) => node.target) })), `${route} has serious accessibility violations`).toEqual([]);
}

test("every marketing page has no serious accessibility violations", async ({ page }) => {
  test.slow();
  for (const entry of PAGES) await expectNoSeriousViolations(page, entry.path);
});

test("every marketing page renders its heading and one main landmark", async ({ page }) => {
  for (const entry of PAGES) {
    await page.goto(`${BASE}${entry.path}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(entry.heading);
    await expect(page.locator("main")).toHaveCount(1);
    await expect(page.locator("script")).toHaveCount(0);
  }
});

test("every marketing page avoids horizontal overflow at 320 and 640 pixels", async ({ page }) => {
  test.slow();
  for (const width of [320, 640]) {
    await page.setViewportSize({ width, height: 800 });
    for (const entry of PAGES) {
      await page.goto(`${BASE}${entry.path}`);
      const metrics = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth }));
      expect(metrics.scrollWidth, `${entry.path} overflows at ${width}px`).toBeLessThanOrEqual(metrics.innerWidth);
      await expect(page.getByRole("navigation", { name: "Primary" })).toBeVisible();
    }
  }
});

test("marketing pages keep structural accessibility and a working skip link", async ({ page }) => {
  test.slow();
  for (const entry of PAGES) {
    await page.goto(`${BASE}${entry.path}`);
    const issues = await page.evaluate(() => {
      const visible = (element: Element) => element.getClientRects().length > 0;
      const ids = [...document.querySelectorAll<HTMLElement>("[id]")].map((element) => element.id).filter(Boolean);
      const duplicates = [...new Set(ids.filter((id, index) => ids.indexOf(id) !== index))];
      const unnamed = [...document.querySelectorAll<HTMLElement>("a[href], button")]
        .filter(visible)
        .filter((element) => !(element.getAttribute("aria-label")?.trim() || element.textContent?.trim() || element.getAttribute("title")?.trim()))
        .map((element) => element.outerHTML.slice(0, 120));
      const positiveTabIndex = [...document.querySelectorAll<HTMLElement>("[tabindex]")]
        .filter(visible)
        .filter((element) => Number(element.getAttribute("tabindex")) > 0)
        .map((element) => element.outerHTML.slice(0, 120));
      return { duplicates, unnamed, positiveTabIndex };
    });
    expect(issues, `${entry.path} has structural issues`).toEqual({ duplicates: [], unnamed: [], positiveTabIndex: [] });

    await page.goto(`${BASE}${entry.path}`);
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Skip to main content" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator("#main-content")).toBeFocused();
  }
});

test("the static server serves every page, stylesheet and favicon", async ({ request }) => {
  for (const route of ["/", "/how-it-works.html", "/evidence.html", "/quickstart.html", "/security.html", "/docs.html", "/styles.css", "/favicon.svg", "/fonts/SpaceGrotesk.ttf", "/fonts/Geist-Regular.ttf", "/fonts/JetBrainsMono-Regular.ttf"]) {
    const response = await request.get(`${BASE}${route}`);
    expect(response.status(), route).toBe(200);
  }
});
