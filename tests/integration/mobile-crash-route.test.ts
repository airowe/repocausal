import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { POST } from "@/app/api/mobile/crashes/route";
import { IncidentInbox } from "@/lib/intake/store";
import { ArtifactQuarantine } from "@/lib/mobile/artifact-quarantine";

let root = "";
const previous = { inbox: process.env.REPOCAUSAL_INBOX_DIR, quarantine: process.env.REPOCAUSAL_QUARANTINE_DIR, secret: process.env.REPOCAUSAL_WEBHOOK_SECRET };
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "repocausal-crash-route-"));
  process.env.REPOCAUSAL_INBOX_DIR = path.join(root, "inbox");
  process.env.REPOCAUSAL_QUARANTINE_DIR = path.join(root, "quarantine");
  process.env.REPOCAUSAL_WEBHOOK_SECRET = "test-secret";
});
afterEach(async () => {
  for (const [key, value] of Object.entries({ REPOCAUSAL_INBOX_DIR: previous.inbox, REPOCAUSAL_QUARANTINE_DIR: previous.quarantine, REPOCAUSAL_WEBHOOK_SECRET: previous.secret })) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
  await fs.rm(root, { recursive: true, force: true });
});

describe("mobile crash route", () => {
  it("normalizes, quarantines and plans symbolication", async () => {
    await new ArtifactQuarantine().ingest({ content: "dwarf", filename: "Checkout.dSYM", source: "test", labels: { tenant: "default", platform: "ios", release: "4.8.1", kind: "dsym" } });
    const payload = {
      platform: "ios",
      exception: { name: "NSInvalidArgumentException", message: "bad selector" },
      stack_trace: "0 Checkout 0x0000000104a2b3c4 CheckoutView.render + 88 (CheckoutView.swift:88)",
      app_version: "4.8.1",
      tags: { environment: "production" },
      artifacts: [{ filename: "device.log", contentBase64: Buffer.from("device log").toString("base64") }]
    };
    const response = await POST(new Request("http://localhost/api/mobile/crashes", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer test-secret" },
      body: JSON.stringify(payload)
    }));
    expect(response.status).toBe(202);
    const body = await response.json() as { incidentId: string; quarantineIds: string[]; availableDebugArtifacts: string[]; symbolication: { frames: unknown[]; requirements: Array<{ name: string; present: boolean }> } };
    expect(body.quarantineIds).toHaveLength(2);
    expect(body.symbolication.frames).toHaveLength(1);
    expect(body.symbolication.requirements[0].name).toContain("dSYM");
    expect(body.symbolication.requirements[0].present).toBe(true);
    expect(body.availableDebugArtifacts).toContain("dsym");
    expect(await new IncidentInbox().get(body.incidentId)).toMatchObject({ platform: "ios", release: "4.8.1" });
    expect(await new ArtifactQuarantine().list()).toHaveLength(3);
  });

  it("rejects an unauthenticated crash upload", async () => {
    const response = await POST(new Request("http://localhost/api/mobile/crashes", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }));
    expect(response.status).toBe(401);
  });
});

describe("mobile crash route symbol artifact application", () => {
  it("applies a stored ProGuard mapping to Android frames", async () => {
    await new ArtifactQuarantine().ingest({ content: "com.example.checkout.Cart -> a.b:\n    void update(int) -> a\n", filename: "mapping.txt", source: "test", labels: { tenant: "default", platform: "android", release: "2.0.0", kind: "proguard" } });
    const response = await POST(new Request("http://localhost/api/mobile/crashes", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer test-secret" },
      body: JSON.stringify({ platform: "android", release: "2.0.0", exception: { name: "IllegalStateException", message: "bad" }, stack_trace: "at a.b.a(Cart.kt:42)" })
    }));
    expect(response.status).toBe(202);
    const body = await response.json() as { symbolication: { frames: Array<{ functionName: string }> } };
    expect(body.symbolication.frames[0].functionName).toBe("com.example.checkout.Cart.update");
  });
});
