import { test, expect, type Download, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("primary pages have no serious accessibility violations", async ({ page }) => {
  test.slow();
  for (const path of ["/", "/benchmarks", "/dependencies", "/connect", "/login"]) await expectNoSeriousViolations(page, path);
  await page.goto("/login");
  await page.getByLabel("Access token").fill("test-inbox-token");
  await page.getByRole("button", { name: "Unlock inbox" }).click();
  await expect(page).toHaveURL(/\/inbox/);
  for (const path of ["/inbox", "/admin", "/?case=RC-02&tab=patch", "/?case=RC-02&tab=context", "/?case=RC-02&tab=compare", "/?case=RC-02&tab=review"]) await expectNoSeriousViolations(page, path);
  await page.goto("/");
  await page.getByRole("button", { name: "New analysis" }).click();
  await page.waitForTimeout(500);
  await expectNoSeriousViolationsHere(page, "new analysis dialog");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /Judge mode/i }).first().click();
  await page.waitForTimeout(500);
  await expectNoSeriousViolationsHere(page, "Judge mode overlay");
});

async function expectNoSeriousViolations(page: Page, path: string) {
  await page.goto(path);
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  const serious = results.violations.filter((violation) => violation.impact === "serious" || violation.impact === "critical");
  expect(serious.map((violation) => ({ id: violation.id, impact: violation.impact, targets: violation.nodes.map((node) => node.target) })), `${path} has serious accessibility violations`).toEqual([]);
}

async function expectNoSeriousViolationsHere(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  const serious = results.violations.filter((violation) => violation.impact === "serious" || violation.impact === "critical");
  expect(serious.map((violation) => ({ id: violation.id, impact: violation.impact, targets: violation.nodes.map((node) => node.target) })), `${label} has serious accessibility violations`).toEqual([]);
}

test("interactive controls keep names, labels, unique IDs and natural tab order", async ({ page }) => {
  for (const path of ["/", "/benchmarks", "/dependencies", "/connect", "/login"]) await expectStructuralAccessibility(page, path);
  await page.goto("/login");
  await page.getByLabel("Access token").fill("test-inbox-token");
  await page.getByRole("button", { name: "Unlock inbox" }).click();
  await expect(page).toHaveURL(/\/inbox/);
  for (const path of ["/inbox", "/admin", "/?case=RC-02&tab=patch", "/?case=RC-02&tab=context", "/?case=RC-02&tab=review"]) await expectStructuralAccessibility(page, path);
});

async function expectStructuralAccessibility(page: Page, label: string) {
  await page.goto(label);
  await expect(page.locator("main"), `${label} should render one main landmark`).toHaveCount(1);
  const issues = await page.evaluate(() => {
    const visible = (element: Element) => element.getClientRects().length > 0;
    const ids = [...document.querySelectorAll<HTMLElement>("[id]")].map((element) => element.id).filter(Boolean);
    const duplicates = [...new Set(ids.filter((id, index) => ids.indexOf(id) !== index))];
    const unnamed = [...document.querySelectorAll<HTMLElement>("button, a[href], input:not([type=hidden]), select, textarea")]
      .filter(visible)
      .flatMap((element) => {
        const labelledBy = element.getAttribute("aria-labelledby")?.split(/\s+/).map((id) => document.getElementById(id)?.textContent?.trim()).filter(Boolean).join(" ");
        const nativeLabel = element instanceof HTMLInputElement || element instanceof HTMLSelectElement || element instanceof HTMLTextAreaElement
          ? [...element.labels ?? []].map((item) => item.textContent?.trim()).filter(Boolean).join(" ")
          : "";
        const name = element.getAttribute("aria-label")?.trim() || labelledBy || nativeLabel || element.textContent?.trim() || element.getAttribute("title")?.trim();
        return name ? [] : [{ tag: element.tagName, type: element.getAttribute("type"), className: element.className, html: element.outerHTML.slice(0, 160) }];
      });
    const positiveTabIndex = [...document.querySelectorAll<HTMLElement>("[tabindex]")]
      .filter(visible)
      .map((element) => ({ element, value: Number(element.getAttribute("tabindex")) }))
      .filter(({ value }) => value > 0)
      .map(({ element, value }) => ({ value, tag: element.tagName, className: element.className, html: element.outerHTML.slice(0, 160) }));
    return { duplicates, unnamed, positiveTabIndex, mainCount: document.querySelectorAll("main").length };
  });
  expect(issues, `${label} has structural accessibility issues`).toEqual({ duplicates: [], unnamed: [], positiveTabIndex: [], mainCount: 1 });
}

test("investigation workspace renders a verified causal replay", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("Causehound", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByText("Root cause", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Causal graph")).toBeVisible();

  await page.getByRole("tab", { name: /Patch/ }).click();
  await expect(page.getByText("Repair proposal")).toBeVisible();
  await expect(page.getByText("Publication readiness")).toBeVisible();
  await expect(page.getByText("Check run preview")).toBeVisible();
  await expect(page.getByText("proposed.patch")).toBeVisible();

  await page.getByRole("tab", { name: /Verify/ }).click();
  await expect(page.getByText("Patch verification")).toBeVisible();
  await expect(page.getByText("Regression suite after repair")).toBeVisible();

  await page.getByRole("tab", { name: /Context/ }).click();
  await expect(page.getByText("Auditable context receipt")).toBeVisible();
  await expect(page.getByText("Provenance hashes")).toBeVisible();
  await expect(page.getByText("Context atlas")).toBeVisible();
  await expect(page.getByText("Documentation and ADR surfaces")).toBeVisible();
  await page.goto("/?case=RC-02&tab=context");
  await expect(page.getByText("Counterfactual explorer")).toBeVisible();
  // A click before hydration changes the box but not the page, so click again until both agree.
  const exclude = page.getByRole("checkbox", { name: "Exclude src/services/user-service.ts" });
  await expect(async () => {
    await exclude.uncheck();
    await exclude.check();
    await expect(page.getByText("The root-cause file is excluded from the projected manifest.")).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  const budget = page.getByRole("slider", { name: "Context budget percentage" });
  await expect(budget).toBeVisible();
  await budget.evaluate((element) => {
    const input = element as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(input, "45");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await expect(page.getByText(/projected out/)).toBeVisible();
});

test("large context manifests render incrementally", async ({ page }) => {
  await page.goto("/?case=ZOD-01&tab=context");
  await expect(page.getByText("Auditable context receipt")).toBeVisible();
  const rows = page.locator('section:has-text("Included manifest") tbody tr');
  await expect(rows).toHaveCount(100);
  const showMore = page.getByRole("button", { name: "Show more (145 remaining)" });
  await expect(showMore).toBeVisible();
  await expect(async () => {
    await showMore.click();
    await expect(rows).toHaveCount(245);
  }).toPass({ timeout: 15_000 });
  await expect(page.getByRole("button", { name: /Show more/ })).toHaveCount(0);
});

test("keyboard navigation can skip to content and open a causal node", async ({ page }) => {
  await page.goto("/?case=RC-02&tab=graph");
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to main content" });
  await expect(skip).toBeFocused();
  await page.keyboard.press("Enter");
  await expect.poll(() => page.evaluate(() => ({ id: document.activeElement?.id, tag: document.activeElement?.tagName, insideHeader: document.activeElement?.closest("header") !== null }))).toEqual({ id: "main-content", tag: "MAIN", insideHeader: false });
  const node = page.locator(".react-flow__node button").first();
  await node.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("tab", { name: /Source/ })).toHaveAttribute("aria-selected", "true");
});

test("new-analysis dialog traps focus and restores it to the trigger", async ({ page }) => {
  await page.goto("/");
  const trigger = page.getByRole("button", { name: "New analysis" });
  await trigger.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Run the repair loop after analysis.").check();
  await expect(dialog.getByLabel("Trusted test command")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Run repair loop" })).toBeDisabled();
  await expect.poll(() => dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);
  for (let index = 0; index < 12; index += 1) {
    await page.keyboard.press("Tab");
    expect(await dialog.evaluate((element) => element.contains(document.activeElement)), `focus escaped after ${index + 1} tabs`).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
});

test("judge mode drives the workspace and can be paused", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Judge mode/i }).first().click();
  await expect(page.getByText(/JUDGE 1\/8/)).toBeVisible();
  await expect(page.getByText("A repository-scale incident")).toBeVisible();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByText(/JUDGE 2\/8/)).toBeVisible();
  await page.getByRole("button", { name: /Pause/ }).click();
  await expect(page.getByRole("button", { name: /Resume/ })).toBeVisible();
});

test("replay exports the demonstrated incident and provenance", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Judge mode" }).click();
  const replay = page.getByRole("region", { name: "Guided replay" });
  await replay.getByRole("button", { name: "Pause" }).click();
  for (let index = 2; index <= 8; index++) {
    await replay.getByRole("button", { name: "Next" }).click();
    await expect(replay.getByText(`JUDGE ${index}/8`)).toBeVisible();
    if (index === 4) await expect(page.locator("code").first()).toBeVisible();
  }
  const downloaded = page.waitForEvent("download");
  await replay.getByRole("button", { name: "Export report" }).click();
  const file = await downloaded;
  expect(file.suggestedFilename()).toBe("ZOD-01-incident.md");
  const text = await (await import("node:fs/promises")).readFile(await file.path(), "utf8");
  expect(text).toContain("## Provenance");
  expect(text).toContain("## Regression recommendations");
  expect(text).toContain("## Source evidence");
});

test("mobile incident stays within viewport and exports JSON", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.getByRole("tab", { name: "Causal graph" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  const mobile = page.getByRole("navigation", { name: "Mobile" });
  await expect(async () => {
    await page.getByLabel("Open navigation").click();
    await expect(mobile).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 10_000 });
  await page.keyboard.press("Escape");
  await expect(mobile).toBeHidden();
  await expect(page.getByLabel("Open navigation")).toBeFocused();
  await page.getByLabel("Open navigation").click();
  await page.getByRole("main").click({ position: { x: 5, y: 5 } });
  await expect(mobile).toBeHidden();
  await page.getByLabel("Open navigation").click();
  await mobile.getByRole("link", { name: "Benchmarks" }).click();
  await expect(page).toHaveURL(/\/benchmarks/);
  await page.goto("/");
  const downloaded = page.waitForEvent("download");
  await page.getByRole("button", { name: "JSON", exact: true }).click();
  expect((await downloaded).suggestedFilename()).toMatch(/-incident.json$/);
});

test("workspace reflows at 200% and 400% equivalent widths with keyboard-accessible navigation", async ({ page }) => {
  for (const width of [640, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/");
    const reflow = await page.evaluate(() => ({
      width: document.documentElement.scrollWidth,
      offenders: [...document.querySelectorAll<HTMLElement>("body *")]
        .filter((element) => element.getBoundingClientRect().right > window.innerWidth + 0.5)
        .slice(0, 20)
        .map((element) => ({ tag: element.tagName, text: element.textContent?.trim().slice(0, 80), className: element.className, right: Math.round(element.getBoundingClientRect().right) }))
    }));
    expect(reflow.width, `${width}px: ${JSON.stringify(reflow.offenders)}`).toBeLessThanOrEqual(width);
  }
  await expect(page.getByRole("main")).toBeVisible();
  const mobile = page.getByRole("navigation", { name: "Mobile" });
  await expect(async () => {
    await page.getByLabel("Open navigation").focus();
    await page.keyboard.press("Enter");
    await expect(mobile).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 10_000 });
  await expect(mobile.getByRole("link", { name: "Inbox" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(mobile).toBeHidden();
});

test("input switch changes the replay and restores the full-context repair", async ({page})=>{
  await page.goto("/");
  await page.getByRole("button",{name:"RC-02",exact:true}).click();
  const nav = page.getByRole("navigation",{name:"Context policy"});
  const original = await page.locator("h1").innerText();
  await nav.getByRole("button",{name:/Top two/}).click();
  await expect(page.locator("h1")).not.toHaveText(original);
  await nav.getByRole("button",{name:/Full context/}).click();
  await expect(page.locator("h1")).toHaveText(original);
  await page.getByRole("tab", { name: /Compare/ }).click();
  const arena = page.getByRole("region", { name: "Context arena" });
  await expect(arena).toBeVisible();
  await arena.locator("article").filter({ hasText: "Trace prompt" }).getByRole("button", { name: /Open/ }).click();
  await expect(nav.getByRole("button", { name: /Trace prompt/ })).toHaveAttribute("aria-pressed", "true");
});

test("shareable replay state opens the autonomous review and stays in the URL", async ({ page }) => {
  await page.goto("/?case=RC-02&tab=review");
  await expect(page.getByText("Autonomous local review")).toBeVisible();
  await expect(page.getByText("Test impact map")).toBeVisible();
  await expect(page.getByText("Triage queue")).toBeVisible();
  await expect(page.getByText("Model critic")).toBeVisible();
  await expect(page.getByText("aligned", { exact: true })).toBeVisible();
  let file: Download | undefined;
  await expect(async () => {
    [file] = await Promise.all([
      page.waitForEvent("download", { timeout: 2_000 }),
      page.getByRole("button", { name: /Audit bundle/ }).click()
    ]);
  }).toPass();
  expect(file?.suggestedFilename()).toBe("RC-02-audit-bundle.json");
  const bundle = JSON.parse(await (await import("node:fs/promises")).readFile(await file!.path(), "utf8"));
  expect(bundle.savantCritique.verdict).toBe("accept");
  await page.getByRole("tab", { name: /Source/ }).click();
  await expect.poll(() => page.url()).toContain("tab=source");
  await expect.poll(() => page.url()).toContain("case=RC-02");
});

test("context delta and repair tournament explain what fragmented context missed", async ({ page }) => {
  await page.goto("/?case=RC-02&tab=compare");
  await expect(page.getByRole("region", { name: "Context delta" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Repair tournament" })).toBeVisible();
  await expect(page.getByText("decisive file missing").first()).toBeVisible();
  await expect(page.getByText(/More than one repair passes the regression/)).toBeVisible();
  await expect(page.getByText("src/services/user-service.ts").first()).toBeVisible();
});

test("causal path panel walks from a contributing node to the root-cause spine", async ({ page }) => {
  await page.goto("/?case=RC-02&tab=graph");
  const panel = page.getByRole("complementary", { name: "Causal paths" });
  await expect(panel).toBeVisible();
  await expect(panel.getByText("Root-cause spine").first()).toBeVisible();
  await expect(panel.getByText("Contributing path").first()).toBeVisible();
  await expect(async () => {
    await panel.getByRole("button", { name: /Missing cache invalidation/ }).first().click();
    await expect(page.getByRole("tab", { name: /Source/ })).toHaveAttribute("aria-selected", "true", { timeout: 1_000 });
  }).toPass({ timeout: 10_000 });
});

test("hypothesis tournament ranks explanations and opens their support", async ({ page }) => {
  await page.goto("/?case=RC-02&tab=evidence");
  await expect(page.getByText("Hypothesis tournament").first()).toBeVisible();
  await expect(page.getByText(/Supported explanations rank first/).first()).toBeVisible();
  await page.getByRole("tabpanel").getByRole("button", { name: /E1/ }).first().click();
  await expect(page.getByRole("tab", { name: /Source/ })).toHaveAttribute("aria-selected", "true");
});

test("incident export carries the context delta and repair tournament", async ({ page }) => {
  await page.goto("/?case=RC-02");
  let text = "";
  // A cold dev server can render the button before it is interactive.
  await expect(async () => {
    const [file] = await Promise.all([
      page.waitForEvent("download", { timeout: 2_000 }),
      page.getByRole("button", { name: "MD", exact: true }).click()
    ]);
    expect(file.suggestedFilename()).toBe("RC-02-incident.md");
    text = await (await import("node:fs/promises")).readFile(await file.path(), "utf8");
  }).toPass({ timeout: 20_000 });
  expect(text).toContain("## Context comparison");
  expect(text).toContain("### Repair tournament");
  expect(text).toContain("Multiple verified repairs use different patch surfaces");
});

test("independent model critic is visible with the verified repair", async ({ page }) => {
  await page.goto("/?case=RC-02&tab=patch");
  await expect(page.getByText("Independent model critic")).toBeVisible();
  await expect(page.getByText("accept", { exact: true })).toBeVisible();
  await expect(page.getByText(/confidence/i).last()).toBeVisible();
});

test("connect page shows SDLC paths without a login", async ({ page }) => {
  await page.goto("/connect");
  await expect(page.getByRole("heading", { name: "Put Causehound in the delivery loop" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Developer" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Team CI" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Company" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Admin sign-in" })).toBeVisible();
});

test("HTTP authorization matrix rejects anonymous and viewer mutations and accepts admin", async ({ request }) => {
  const anonymous = await request.patch("/api/inbox/aaaaaaaaaaaaaaaa", { data: { status: "triaged" } });
  expect(anonymous.status()).toBe(401);
  const anonymousAdmin = await request.get("/admin", { maxRedirects: 0 });
  expect(anonymousAdmin.status()).toBe(307);

  const viewerLogin = await request.post("/api/auth/login", { data: { token: "test-viewer-token" } });
  expect(viewerLogin.status()).toBe(200);
  expect(await viewerLogin.json()).toMatchObject({ role: "viewer" });
  expect((await request.patch("/api/inbox/aaaaaaaaaaaaaaaa", { data: { status: "triaged" } })).status()).toBe(403);
  expect((await request.get("/api/admin/tenant-policy")).status()).toBe(403);
  expect((await request.get("/api/admin/team-map")).status()).toBe(403);

  const adminLogin = await request.post("/api/auth/login", { data: { token: "test-inbox-token" } });
  expect(adminLogin.status()).toBe(200);
  expect(await adminLogin.json()).toMatchObject({ role: "admin" });
  expect((await request.get("/api/admin/tenant-policy")).status()).toBe(200);
  expect((await request.get("/api/admin/team-map")).status()).toBe(200);
  expect((await request.get("/api/metrics")).status()).toBe(503);
  const wrongTenant = await request.post("/api/webhooks/incidents?source=generic", {
    headers: { authorization: "Bearer test-webhook-secret", "x-causehound-tenant": "acme" },
    data: { id: "wrong-tenant", title: "Must not ingest" }
  });
  expect(wrongTenant.status()).toBe(403);
});


test("opens a local incident analysis JSON in the workspace", async ({ page }) => {
  await page.goto("/");
  const fsp = await import("node:fs/promises");
  const analysis = JSON.parse(await fsp.readFile("data/demo/RC-02.json", "utf8"));
  analysis.caseId = "LOCAL-99";
  analysis.title = "Imported local analysis";
  await page.locator('input[aria-label="Open incident analysis JSON"]').setInputFiles({
    name: "incident.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(analysis))
  });
  await expect(page.getByRole("heading", { name: "Imported local analysis" })).toBeVisible();
  await expect(page.getByRole("button", { name: "LOCAL-99" })).toBeVisible();
});

test("incident inbox requires login and supports the incident lifecycle", async ({ page, request }) => {
  test.slow();
  const inboxDir = ".causehound/e2e-inbox";
  const fsp = await import("node:fs/promises");
  await fsp.rm(inboxDir, { recursive: true, force: true });
  const externalId = `e2e-incident-${Date.now()}`;
  try {
    const ingested = await request.post("/api/webhooks/incidents?source=generic", {
      headers: { "content-type": "application/json", authorization: "Bearer test-webhook-secret" },
      data: {
        id: externalId,
        title: "Checkout crash after update",
        description: "The checkout screen crashed after the latest release.",
        severity: "high",
        service: "checkout",
        repository: "mobile/checkout",
        platform: "ios",
        stack_trace: "at CheckoutView.render(CheckoutView.swift:42)"
      }
    });
    expect([200, 202]).toContain(ingested.status());
    const ingestedBody = await ingested.json() as { incidentId: string };
    const duplicate = await request.post("/api/webhooks/incidents?source=generic", {
      headers: { "content-type": "application/json", authorization: "Bearer test-webhook-secret" },
      data: {
        id: externalId, title: "Checkout crash after update", description: "The checkout screen crashed after the latest release.",
        severity: "high", service: "checkout", repository: "mobile/checkout", platform: "ios", stack_trace: "at CheckoutView.render(CheckoutView.swift:42)"
      }
    });
    expect(duplicate.status()).toBe(409);
    const repeated = await request.post("/api/webhooks/incidents?source=generic", {
      headers: { "content-type": "application/json", authorization: "Bearer test-webhook-secret" },
      data: {
        id: externalId, title: "Checkout crash after update", description: "The checkout screen crashed after the latest release.",
        severity: "high", service: "checkout", repository: "mobile/checkout", platform: "ios", stack_trace: "at CheckoutView.render(CheckoutView.swift:42)",
        occurredAt: new Date().toISOString()
      }
    });
    expect(repeated.status()).toBe(200);

    await page.goto("/inbox");
    await expect(page).toHaveURL(/\/login/);
    await page.getByLabel("Access token").fill("test-inbox-token");
    await page.getByRole("button", { name: "Unlock inbox" }).click();
    await expect(page.getByText("Incident inbox")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Checkout crash after update" })).toBeVisible();
    await page.getByRole("button", { name: "Start Huse" }).click();
    await expect(page.getByText(/Huse job .* queued\. The application worker will claim it/)).toBeVisible();
    await page.getByRole("button", { name: "Acknowledge incident" }).click();
    await expect(page.getByText("Acknowledged", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "investigating", exact: true })).toHaveAttribute("aria-pressed", "true");
    await page.getByLabel("Escalation target").fill("secondary@example.com");
    await page.getByLabel("Escalation reason").fill("Needs database owner");
    await page.getByRole("button", { name: "Escalate", exact: true }).click();
    await expect(page.getByText(/Escalated to secondary@example\.com/)).toBeVisible();
    await expect(page.getByText("· Needs database owner", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Preview notify" }).click();
    await expect(page.getByText(/notify · sinks slack/)).toBeVisible();
    await expect(page.getByText(/1-1 of 1/)).toBeVisible();
    await expect(page.getByLabel("Sort incidents")).toBeVisible();
    await expect(page.getByText(/inbox-admin · admin/)).toBeVisible();
    await page.getByRole("button", { name: "triaged", exact: true }).click();
    await expect(page.getByRole("button", { name: "triaged", exact: true })).toHaveAttribute("aria-pressed", "true");
    await page.getByLabel(/Select event/).first().check();
    await page.getByRole("button", { name: /Split selected/ }).click();
    await expect(page.getByText("2 signals")).toBeVisible();
    await page.getByLabel("Merge target").selectOption(ingestedBody.incidentId);
    await page.getByRole("button", { name: "Merge", exact: true }).click();
    await expect(page.getByText("1 signals")).toBeVisible();
    await page.goto("/admin");
    await expect(page.getByText("Tenant administration")).toBeVisible();
    await expect(page.getByText("First-run checklist")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Start Huse" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Huse queue control" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Huse approvals" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Huse activity" })).toBeVisible();
    await expect(page.getByText("Execution providers")).toBeVisible();
    await expect(page.getByText("Team map", { exact: true })).toBeVisible();
    await expect(page.getByText("SSO posture")).toBeVisible();
    await expect(page.getByText(/Tenant policy/)).toBeVisible();
    await expect(page.getByText("Evidence ledger")).toBeVisible();
  } finally {
    await fsp.rm(inboxDir, { recursive: true, force: true });
  }
});

test("flagship graph opens with every node inside the frame and a root-cause spine", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/?case=ZOD-01&tab=graph");
  await expect(page.getByRole("complementary", { name: "Causal paths" }).getByText("Root-cause spine").first()).toBeVisible();
  const minimumMargin = 8;
  await expect.poll(async () => {
    const frame = (await page.locator(".react-flow").boundingBox())!;
    const nodes = await Promise.all((await page.locator(".react-flow__node").all()).map((node) => node.boundingBox()));
    return Math.min(...nodes.flatMap((node) => [node!.x - frame.x, frame.x + frame.width - node!.x - node!.width]));
  }).toBeGreaterThan(minimumMargin);
});

test("benchmark arena renders measured case champions", async ({ page }) => {
  await page.goto("/benchmarks");
  await expect(page.getByRole("heading", { name: /Long context versus fragmented retrieval/ })).toBeVisible();
  await expect(page.getByText("Case champions")).toBeVisible();
  await expect(page.getByText("composite score").first()).toBeVisible();
});

test("ownership replay exposes blame, code owners and rollback", async ({ page }) => {
  await page.goto("/?case=RC-02&tab=ownership");
  await expect(page.getByText("Ownership and rollback")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Rollback candidates" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Blame lineage" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Notification draft" })).toBeVisible();
});

test("dependency explorer traces paths and blast radius from a manifest", async ({ page }) => {
  await page.goto("/dependencies");
  await expect(page.getByText("Cross-repository causal graph")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Dependency path" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Reverse blast radius" })).toBeVisible();
  await expect(page.getByText("payments", { exact: true }).first()).toBeVisible();
});
