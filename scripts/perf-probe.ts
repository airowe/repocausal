import { chromium } from "@playwright/test";
const url = process.argv[2] ?? "http://localhost:3200/";
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.addInitScript(() => {
  (window as unknown as { __longTasks: number[] }).__longTasks = [];
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) (window as unknown as { __longTasks: number[] }).__longTasks.push(entry.duration);
  }).observe({ entryTypes: ["longtask"] });
});
await page.goto(url, { waitUntil: "networkidle" });
await page.waitForTimeout(1000);
const metrics = await page.evaluate(`(() => {
  const nav = performance.getEntriesByType("navigation")[0];
  const resources = performance.getEntriesByType("resource");
  const scripts = resources.filter((entry) => entry.initiatorType === "script" || entry.name.endsWith(".js"));
  const sum = (items, key) => items.reduce((total, item) => total + (item[key] || 0), 0);
  return {
    ttfb: nav.responseStart,
    domContentLoaded: nav.domContentLoadedEventEnd,
    load: nav.loadEventEnd,
    scripts: scripts.length,
    scriptTransfer: sum(scripts, "transferSize"),
    scriptDecoded: sum(scripts, "decodedBodySize"),
    resourceTransfer: sum(resources, "transferSize"),
    resourceDecoded: sum(resources, "decodedBodySize"),
    longTasks: window.__longTasks,
    heap: performance.memory ? performance.memory.usedJSHeapSize : null,
    domNodes: document.getElementsByTagName("*").length,
    topResources: resources.map((entry) => ({ name: entry.name.split("/").pop(), type: entry.initiatorType, transfer: entry.transferSize, decoded: entry.decodedBodySize })).sort((a, b) => b.decoded - a.decoded).slice(0, 12)
  };
})()`);
console.log(JSON.stringify(metrics, null, 2));
await browser.close();
