import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";

vi.mock("@/lib/auth/server", () => ({
  getSession: async () => ({ sub: "responder", role: "responder", tenant: "default", exp: 9_999_999_999 })
}));

import { POST as analyze } from "@/app/api/analyze/route";
import { POST as analyzeStream } from "@/app/api/analyze/stream/route";

let root = "";
const previousRoot = process.env.CAUSEHOUND_ROOT;
const previousDebug = process.env.CAUSEHOUND_DISABLE_DATA_CACHE;
const bug = "Checkout calculation returns the wrong total";
let log: ReturnType<typeof vi.spyOn>;
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "causehound-analyze-route-"));
  await fs.mkdir(path.join(root, "repo", "src"), { recursive: true });
  await fs.writeFile(path.join(root, "repo", "src", "a.ts"), "export const value = 1;\n");
  await fs.writeFile(path.join(root, "not-a-repository.txt"), "not a directory\n");
  process.env.CAUSEHOUND_ROOT = root;
  process.env.CAUSEHOUND_DISABLE_DATA_CACHE = "1";
  log = vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(async () => {
  log.mockRestore();
  if (previousRoot === undefined) delete process.env.CAUSEHOUND_ROOT; else process.env.CAUSEHOUND_ROOT = previousRoot;
  if (previousDebug === undefined) delete process.env.CAUSEHOUND_DISABLE_DATA_CACHE; else process.env.CAUSEHOUND_DISABLE_DATA_CACHE = previousDebug;
  await fs.rm(root, { recursive: true, force: true });
});

function request(body: unknown): Request {
  return new Request("http://localhost:3000/api/analyze", {
    method: "POST",
    headers: { origin: "http://localhost:3000", host: "localhost:3000", "content-type": "application/json" },
    body: JSON.stringify(body)
  });
}

describe("analysis API public error boundary", () => {
  it("reports unavailable repository paths without exposing the filesystem path", async () => {
    const response = await analyze(request({ repositoryPath: "missing", bugReport: bug, mode: "full-context", authorizeRemoteAnalysis: true }));
    const body = await response.json();
    expect(response.status).toBe(400);
    expect(body).toEqual({ error: "Repository path is not available inside CAUSEHOUND_ROOT.", code: "REPOSITORY_UNAVAILABLE" });
    expect(JSON.stringify(body)).not.toContain(root);
  });

  it("preserves known authorization, counterfactual and cache errors", async () => {
    const unauthorized = await analyze(request({ repositoryPath: "repo", bugReport: bug, mode: "full-context" }));
    expect(unauthorized.status).toBe(400);
    expect(await unauthorized.json()).toEqual({ error: "Remote analysis requires explicit authorization to send repository context to the configured model provider.", code: "AUTHORIZATION_REQUIRED" });

    const counterfactual = await analyze(request({ repositoryPath: "repo", bugReport: bug, mode: "counterfactual", authorizeRemoteAnalysis: true }));
    expect(counterfactual.status).toBe(400);
    expect(await counterfactual.json()).toMatchObject({ code: "OMIT_PATH_REQUIRED" });
  });

  it("hides unexpected analysis failures and logs only the exception class", async () => {
    const response = await analyze(request({ repositoryPath: "not-a-repository.txt", bugReport: bug, mode: "full-context", authorizeRemoteAnalysis: true }));
    const body = await response.json();
    expect(response.status).toBe(400);
    expect(body).toEqual({ error: "Analysis failed. Check the server log for details.", code: "ANALYSIS_FAILED" });
    expect(JSON.stringify(body)).not.toContain("not-a-repository.txt");
    expect(log).toHaveBeenCalledWith("[api] ANALYSIS_FAILED: Error");
  });

  it("streams the same safe error classification over NDJSON", async () => {
    const unavailable = await analyzeStream(request({ repositoryPath: "missing", bugReport: bug, mode: "full-context", authorizeRemoteAnalysis: true }));
    expect(unavailable.status).toBe(400);
    expect(await unavailable.json()).toMatchObject({ code: "REPOSITORY_UNAVAILABLE" });

    const known = await analyzeStream(request({ repositoryPath: "repo", bugReport: bug, mode: "counterfactual", authorizeRemoteAnalysis: true }));
    expect(known.status).toBe(200);
    expect(await known.text()).toContain("Counterfactual analysis requires an included repository-relative path");

    const missingCommand = await analyzeStream(request({ repositoryPath: "repo", bugReport: bug, mode: "full-context", offline: true, runTests: true }));
    expect(missingCommand.status).toBe(200);
    expect(await missingCommand.text()).toContain("--run-tests requires --test-command");

    const unexpected = await analyzeStream(request({ repositoryPath: "not-a-repository.txt", bugReport: bug, mode: "full-context", authorizeRemoteAnalysis: true }));
    const line = await unexpected.text();
    expect(line).toContain('"type":"error"');
    expect(line).toContain("Analysis failed. Check the server log for details.");
    expect(line).not.toContain("not-a-repository.txt");
    expect(log).toHaveBeenCalledWith("[api] ANALYSIS_STREAM_FAILED: Error");
  });

  it("does not run a repair-loop command before live analysis is authorized", async () => {
    const marker = path.join(root, "unauthorized-ran");
    const response = await analyze(request({
      repositoryPath: "repo",
      bugReport: bug,
      mode: "full-context",
      runTests: true,
      testCommand: `touch ${marker}`
    }));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "AUTHORIZATION_REQUIRED" });
    await expect(fs.access(marker)).rejects.toThrow();
  });

  it("rejects a repair-loop request that has no trusted test command", async () => {
    const response = await analyze(request({ repositoryPath: "repo", bugReport: bug, mode: "full-context", authorizeRemoteAnalysis: true, runTests: true }));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "TEST_COMMAND_REQUIRED" });

    const streamed = await analyzeStream(request({ repositoryPath: "repo", bugReport: bug, mode: "full-context", authorizeRemoteAnalysis: true, runTests: true }));
    expect(streamed.status).toBe(200);
    expect(await streamed.text()).toContain("--run-tests requires --test-command");
  });

  it("returns validation issues for malformed request JSON", async () => {
    const malformed = new Request("http://localhost:3000/api/analyze", {
      method: "POST",
      headers: { origin: "http://localhost:3000", host: "localhost:3000", "content-type": "application/json" },
      body: "{"
    });
    const response = await analyze(malformed);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "INVALID_REQUEST" });
  });
});
