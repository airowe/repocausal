import { chromium } from "@playwright/test";
import { mkdir } from "node:fs/promises";
const browser = await chromium.launch();
try {
  await mkdir("artifacts",{recursive:true});
  const size = {width:1600,height:1000};
  const context = await browser.newContext({viewport:size,recordVideo:{dir:".causehound/video",size}});
  const page = await context.newPage();
  await page.goto("http://localhost:3000/",{waitUntil:"networkidle"});
  await page.getByRole("button",{name:"Judge mode"}).click();
  const replay = page.getByRole("region",{name:"Guided replay"});
  await replay.getByText("JUDGE 8/8").waitFor({timeout:85000});
  const download = page.waitForEvent("download");
  await replay.getByRole("button",{name:"Export report"}).click();
  await (await download).saveAs("artifacts/incident.md");
  await page.waitForTimeout(4300);
  await context.close();
  await page.video()?.saveAs("artifacts/replay.webm");
} finally { await browser.close(); }
