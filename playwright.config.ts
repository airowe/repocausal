import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  reporter: "list",
  use: {
    baseURL: "http://localhost:3210",
    trace: "on-first-retry"
  },
  webServer: [
    {
      command: "rm -rf .causehound/e2e-inbox .causehound/e2e-rate-limits && CAUSEHOUND_INBOX_TOKEN=test-inbox-token CAUSEHOUND_VIEWER_TOKEN=test-viewer-token CAUSEHOUND_SESSION_SECRET=test-session-secret-at-least-24-chars CAUSEHOUND_WEBHOOK_SECRET=test-webhook-secret CAUSEHOUND_INBOX_DIR=.causehound/e2e-inbox CAUSEHOUND_RATE_LIMIT_DIR=.causehound/e2e-rate-limits CAUSEHOUND_SLACK_WEBHOOK_URL=https://hooks.example/slack pnpm dev --port 3210",
      url: "http://localhost:3210",
      reuseExistingServer: !process.env.CI,
      timeout: 120_000
    },
    {
      command: "pnpm exec tsx scripts/serve-marketing.ts",
      url: "http://127.0.0.1:4173/",
      reuseExistingServer: !process.env.CI,
      timeout: 30_000
    }
  ],
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] }
    }
  ]
});
