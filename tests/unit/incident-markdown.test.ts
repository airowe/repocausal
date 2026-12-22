import { describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import { IncidentAnalysisSchema } from "@/lib/contracts";
import { buildIncidentMarkdown } from "@/lib/export/incident-markdown";

describe("incident markdown export", () => {
  it("renders investigation, review, comparison and provenance sections", async () => {
    const analysis = IncidentAnalysisSchema.parse(JSON.parse(await fs.readFile("data/demo/RC-02.json", "utf8")));
    const comparison = IncidentAnalysisSchema.parse(JSON.parse(await fs.readFile("data/demo/RC-01.json", "utf8")));
    const markdown = buildIncidentMarkdown(analysis, [analysis, comparison]);
    expect(markdown).toContain("# RC-02: updateUser bypasses cache invalidation");
    expect(markdown).toContain("## Root cause");
    expect(markdown).toContain("## Causal chain");
    expect(markdown).toContain("## Source evidence");
    expect(markdown).toContain("## Hypotheses");
    expect(markdown).toContain("## Proposed patch");
    expect(markdown).toContain("## Verification");
    expect(markdown).toContain("## Autonomous review");
    expect(markdown).toContain("## Test impact");
    expect(markdown).toContain("## Context comparison");
    expect(markdown).toContain("### Repair tournament");
    expect(markdown).toContain("## Context receipt");
    expect(markdown).toContain("## Provenance");
    expect(markdown).toContain(`Repository hash: \`${analysis.contextReceipt.repositoryHash}\``);
    expect(markdown).toContain(`Response hash: \`${analysis.provenance.responseHash}\``);
  });

  it("omits comparison sections when no alternative incident is provided", async () => {
    const analysis = IncidentAnalysisSchema.parse(JSON.parse(await fs.readFile("data/demo/RC-02.json", "utf8")));
    const markdown = buildIncidentMarkdown(analysis);
    expect(markdown).toContain("## Autonomous review");
    expect(markdown).not.toContain("## Context comparison");
    expect(markdown).not.toContain("### Repair tournament");
  });
});
