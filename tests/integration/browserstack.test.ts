import { describe, expect, it, vi } from "vitest";
import { BrowserStackMaestroAdapter } from "@/lib/execution/browserstack";
describe("BrowserStack Maestro adapter", () => {
  it("requires credentials", async () => {
    const previous = { user: process.env.BROWSERSTACK_USERNAME, key: process.env.BROWSERSTACK_ACCESS_KEY };
    delete process.env.BROWSERSTACK_USERNAME; delete process.env.BROWSERSTACK_ACCESS_KEY;
    expect((await new BrowserStackMaestroAdapter().availability()).available).toBe(false);
    if (previous.user === undefined) delete process.env.BROWSERSTACK_USERNAME; else process.env.BROWSERSTACK_USERNAME = previous.user;
    if (previous.key === undefined) delete process.env.BROWSERSTACK_ACCESS_KEY; else process.env.BROWSERSTACK_ACCESS_KEY = previous.key;
  });

  it("starts, polls and collects a Maestro build", async () => {
    let buildPolls = 0;
    const fetchImpl = vi.fn(async (url: string | URL | Request) => {
      const value = String(url);
      if (value.endsWith("/ios/build")) return Response.json({ build_id: "build-1" });
      if (value.endsWith("/builds/build-1")) {
        buildPolls += 1;
        return Response.json(buildPolls === 1 ? { id: "build-1", status: "running", devices: [] } : { id: "build-1", status: "passed", devices: [{ device: "iPhone 15", sessions: [{ id: "session-1", status: "passed" }] }] });
      }
      if (value.endsWith("/sessions/session-1")) return Response.json({ id: "session-1", testcases: { data: [{ testcases: [{ video: "https://example.com/video", device_log: "https://example.com/device.log" }] }] } });
      return Response.json({}, { status: 404 });
    }) as unknown as typeof fetch;
    const adapter = new BrowserStackMaestroAdapter(fetchImpl, "https://api.example/app-automate/maestro/v2", { username: "user", accessKey: "key" }, 0);
    expect((await adapter.availability()).available).toBe(true);
    const evidence = await adapter.execute({
      repositoryPath: process.cwd(),
      allowExternal: true,
      timeoutMs: 5_000,
      parameters: { platform: "ios", app: "bs://app", testSuite: "bs://suite", devices: ["iPhone 15-17.0"] }
    });
    expect(evidence.status).toBe("completed");
    expect(evidence.metadata.buildId).toBe("build-1");
    expect(evidence.artifacts).toHaveLength(2);
    expect(evidence.steps.map((step) => step.phase)).toEqual(["trigger", "wait", "artifact"]);
    const [url, init] = (fetchImpl as unknown as { mock: { calls: Array<[string, RequestInit]> } }).mock.calls[0];
    expect(url).toContain("/ios/build");
    expect((init.headers as Record<string, string>).Authorization).toBe(`Basic ${Buffer.from("user:key").toString("base64")}`);
  });

  it("rejects a build without required parameters", async () => {
    const adapter = new BrowserStackMaestroAdapter(vi.fn() as unknown as typeof fetch, "https://api.example", { username: "u", accessKey: "k" }, 0);
    await expect(adapter.execute({ repositoryPath: process.cwd(), parameters: { platform: "ios", devices: ["iPhone"] } })).rejects.toThrow("app");
  });
});

describe("BrowserStack artifact evidence", () => {
  it("downloads and quarantines session artifacts when requested", async () => {
    const { ArtifactQuarantine } = await import("@/lib/mobile/artifact-quarantine");
    const { promises: fs } = await import("node:fs");
    const os = await import("node:os");
    const path = await import("node:path");
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "repocausal-bs-artifacts-"));
    let polls = 0;
    const fetchImpl = vi.fn(async (url: string | URL | Request) => {
      const value = String(url);
      if (value.endsWith("/ios/build")) return Response.json({ build_id: "build-2" });
      if (value.endsWith("/builds/build-2")) {
        polls += 1;
        return Response.json(polls === 1 ? { status: "running", devices: [] } : { status: "passed", devices: [{ sessions: [{ id: "session-2" }] }] });
      }
      if (value.endsWith("/sessions/session-2")) return Response.json({ testcases: { data: [{ testcases: [{ video: "https://api.example/video.mp4", device_log: "https://api.example/device.log" }] }] } });
      if (value.includes("video.mp4")) return new Response("video-bytes", { status: 200 });
      if (value.includes("device.log")) return new Response("log-bytes", { status: 200 });
      return Response.json({}, { status: 404 });
    }) as unknown as typeof fetch;
    try {
      const adapter = new BrowserStackMaestroAdapter(fetchImpl, "https://api.example", { username: "u", accessKey: "k" }, 0, new ArtifactQuarantine(root));
      const evidence = await adapter.execute({ repositoryPath: process.cwd(), parameters: { platform: "ios", app: "bs://app", testSuite: "bs://suite", devices: ["iPhone"], collectArtifacts: true } });
      expect(evidence.artifacts).toHaveLength(2);
      expect(evidence.artifacts.every((item) => item.path && item.digest)).toBe(true);
      expect(await new ArtifactQuarantine(root).list()).toHaveLength(2);
    } finally { await fs.rm(root, { recursive: true, force: true }); }
  });
});
