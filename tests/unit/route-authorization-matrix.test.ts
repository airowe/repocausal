import { describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import path from "node:path";

interface RoutePolicy { name: string; matches: (file: string) => boolean; required: string[] }

const policies: RoutePolicy[] = [
  { name: "admin API", matches: (file) => file.startsWith("src/app/api/admin/"), required: ["getSession", "hasRole"] },
  { name: "inbox mutation API", matches: (file) => file.startsWith("src/app/api/inbox/"), required: ["getSession", "hasRole"] },
  { name: "job stream API", matches: (file) => file === "src/app/api/jobs/stream/route.ts", required: ["getSession", "hasRole"] },
  { name: "code-host API", matches: (file) => file.startsWith("src/app/api/codehost/"), required: ["getSession", "hasRole"] },
  { name: "webhook API", matches: (file) => file.startsWith("src/app/api/webhooks/") || file.startsWith("src/app/api/mobile/"), required: ["verifyWebhookAuthorization", "authorization.tenant"] },
  { name: "Slack command API", matches: (file) => file === "src/app/api/integrations/slack/commands/route.ts", required: ["verifySlackSignature", "slackCanApprove"] },
  { name: "metrics API", matches: (file) => file === "src/app/api/metrics/route.ts", required: ["metricsSettings"] },
  { name: "local analysis API", matches: (file) => file.startsWith("src/app/api/analyze/"), required: ["storageSettings", "isLoopbackOrigin", "getSession", "hasRole"] },
  { name: "auth API", matches: (file) => file.startsWith("src/app/api/auth/"), required: [] },
  { name: "health API", matches: (file) => file.startsWith("src/app/api/health/"), required: [] }
];

describe("route authorization matrix", () => {
  it("classifies every API route and keeps its required guard", async () => {
    const routes = await findRoutes("src/app/api");
    for (const file of routes) {
      const matches = policies.filter((policy) => policy.matches(file));
      expect(matches, `${file} must have exactly one authorization policy`).toHaveLength(1);
      const content = await fs.readFile(file, "utf8");
      for (const required of matches[0].required) expect(content, `${file} must contain ${required}`).toContain(required);
      if (/export async function (POST|PUT|PATCH|DELETE)/.test(content) && (matches[0].name === "admin API" || matches[0].name === "inbox mutation API")) {
        expect(content, `${file} mutates state without an origin check`).toContain("isSameOrigin");
      }
    }
  });
});

async function findRoutes(root: string): Promise<string[]> {
  const entries = await fs.readdir(root, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && entry.name === "route.ts")
    .map((entry) => path.join(entry.parentPath, entry.name).split(path.sep).join("/"))
    .sort();
}
