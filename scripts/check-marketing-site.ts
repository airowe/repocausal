import { checkExternalLinks, validateMarketingSite } from "../src/lib/marketing/site-check";

const args = new Set(process.argv.slice(2));
const report = await validateMarketingSite();
console.log(`Marketing site: ${report.pages.length} pages, ${report.localLinks} local links, ${report.anchors} in-page anchors, ${report.externalLinks} external links`);
if (report.issues.length > 0) {
  for (const issue of report.issues) console.error(`- ${issue}`);
  process.exitCode = 1;
}
if (args.has("--check-external")) {
  const externalIssues = await checkExternalLinks(report.externalUrls);
  if (externalIssues.length > 0) {
    for (const issue of externalIssues) console.error(`- ${issue}`);
    process.exitCode = 1;
  } else {
    console.log(`External links: ${report.externalUrls.length} unique targets resolved`);
  }
}
if (process.exitCode) console.error("Marketing site check failed.");
else console.log("Marketing site check passed.");
