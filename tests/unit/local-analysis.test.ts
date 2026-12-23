import { promises as fs } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseLocalAnalysis } from "@/lib/analysis/local-analysis";

describe("local analysis import", () => {
  it("parses a complete incident analysis JSON file", async () => {
    const content = await fs.readFile("data/demo/RC-02.json", "utf8");
    expect(parseLocalAnalysis(content)).toMatchObject({ caseId: "RC-02", title: expect.any(String) });
  });

  it("rejects invalid JSON and schema-invalid input", () => {
    expect(() => parseLocalAnalysis("{")).toThrow("File is not valid JSON.");
    expect(() => parseLocalAnalysis(JSON.stringify({ title: "missing fields" }))).toThrow();
  });
});
