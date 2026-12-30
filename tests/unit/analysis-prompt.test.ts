import { describe, expect, it } from "vitest";
import { buildAnalysisPrompt } from "@/lib/analysis/prompt";
import { PROMPT_VERSION } from "@/lib/contracts";

describe("analysis prompt", () => {
  it("requires a missing observation to be traced to its producer", () => {
    const prompt = buildAnalysisPrompt({
      context: "<repo/>",
      bugReport: "The producer leaves the input out of the tree.",
      mode: "full-context",
      repositoryName: "capture-kit",
      truncated: true,
      excludedBudgetFiles: 12
    });
    expect(PROMPT_VERSION).toBe("causehound.prompt.v3");
    expect(prompt.instructions).toContain("earliest producer");
    expect(prompt.instructions).toContain("never entered the tree");
    expect(prompt.instructions).toContain("later filter");
    expect(prompt.instructions).toContain("packed context is truncated");
    expect(prompt.instructions).toContain("12 accepted files were excluded");
    expect(prompt.instructions).toContain("capture-kit");
    expect(prompt.instructions).toContain("failing-test block");
    expect(prompt.instructions).toContain("testPatch");
    expect(prompt.instructions).toContain("must fail on the current tree");
  });
});
