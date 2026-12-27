import { describe, expect, it } from "vitest";
import { huseWorkerEnabled, shouldStartEmbeddedHuseWorker } from "@/lib/commander/huse-worker";

describe("embedded Huse worker flags", () => {
  it("enables the application worker by default and honors an explicit disable flag", () => {
    expect(huseWorkerEnabled({})).toBe(true);
    expect(huseWorkerEnabled({ CAUSEHOUND_HUSE_WORKER: "0" })).toBe(false);
    expect(huseWorkerEnabled({ CAUSEHOUND_HUSE_WORKER: "false" })).toBe(false);
    expect(huseWorkerEnabled({ CAUSEHOUND_HUSE_WORKER: "1" })).toBe(true);
  });

  it("does not start the worker during builds, tests, or the edge runtime", () => {
    expect(shouldStartEmbeddedHuseWorker({ NEXT_RUNTIME: "nodejs" })).toBe(true);
    expect(shouldStartEmbeddedHuseWorker({ NEXT_RUNTIME: "edge" })).toBe(false);
    expect(shouldStartEmbeddedHuseWorker({ NEXT_RUNTIME: "nodejs", NEXT_PHASE: "phase-production-build" })).toBe(false);
    expect(shouldStartEmbeddedHuseWorker({ NEXT_RUNTIME: "nodejs", VITEST: "true" })).toBe(false);
    expect(shouldStartEmbeddedHuseWorker({ NEXT_RUNTIME: "nodejs", CAUSEHOUND_HUSE_WORKER: "0" })).toBe(false);
  });
});
