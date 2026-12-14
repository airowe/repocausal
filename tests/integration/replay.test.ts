import { describe, expect, it } from "vitest";
import { loadDemoDataset } from "@/lib/demo/load-demo-data";
import { POST } from "@/app/api/analyze/route";
import { sha256 } from "@/lib/hash";

describe("public replay integrity", () => {
  it("keeps evidence attached to the received source, across policies", async () => {
    const dataset = await loadDemoDataset();
    expect(dataset.investigations[0].analysis.caseId).toBe("ZOD-01");
    for (const item of dataset.investigations) {
      for (const analysis of [item.analysis,...item.alternatives ?? []]) {
        for (const evidence of analysis.evidence) {
          const file = analysis.contextReceipt.filesIncluded.find(f=>f.path===evidence.filePath);
          expect(file).toBeDefined();
          const content = item.sources[evidence.filePath];
          expect(sha256(content)).toBe(file?.sha256);
          expect(evidence.endLine).toBeLessThanOrEqual(content.split("\n").length);
        }
        if (analysis.provenance.mode === "cached") expect(analysis.provenance.responseHash).toMatch(/^[a-f0-9]{64}$/);
      }
    }
  });
  it("denies remote filesystem access before reading a request", async () => {
    const response = await POST(new Request("https://example.invalid/api/analyze", {
      method:"POST", headers:{origin:"https://example.invalid",host:"example.invalid","content-type":"application/json"},
      body:"{}"
    }));
    expect(response.status).toBe(403);
  });
});
