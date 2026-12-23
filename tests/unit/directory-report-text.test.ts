import { describe, expect, it } from "vitest";
import {
  DIRECTORY_PROMPT_VERSION,
  DIRECTORY_REPORT_SCHEMA_VERSION,
  DIRECTORY_SECTION_KEYS,
  DirectoryReportSchema,
  type DirectoryReport,
  type DirectorySectionKey
} from "@/lib/contracts";
import { renderDirectoryReportText } from "@/lib/export/directory-report-text";

describe("directory report text rendering", () => {
  it("renders every section, question, finding, evidence quote and inventory entry by default", () => {
    const report = reportFixture();
    const output = renderDirectoryReportText(report);
    expect(output).toContain("Causehound directory report");
    expect(output).toContain("Directory: sample-cache");
    expect(output).toContain("Files: 2 included · 1 excluded");
    expect(output).toContain("Summary");
    expect(output).toContain("The cache never expires entries.");
    expect(output).toContain("Questions (1)");
    expect(output).toContain("Q: how does caching work?");
    expect(output).toContain("Answer [CONFIRMED]:");
    expect(output).toContain("src/cache.ts:1-2 (verified)");
    expect(output).toContain("Check: nl -ba 'src/cache.ts' | sed -n '1,2p'");
    expect(output).toContain("1 │ const entries = new Map<string, string>();");
    expect(output).toContain("2 │ export const marker = 42;");
    for (const title of ["Inventory", "Architecture", "Behavior", "Data", "Operations", "Quality", "Security", "Documentation", "Dependencies", "Gaps"]) {
      expect(output).toContain(`\n${title}\n`);
    }
    expect(output).toContain("[CONFIRMED] Process-local cache");
    expect(output).toContain("[LIKELY] Missing TTL");
    expect(output).toContain("[CONFIRMED · NOT FOUND] No CI workflow");
    expect(output).toContain("How to check: rg -n 'ttl' src");
    expect(output).toContain("Inventory files (2)");
    expect(output).toContain("  src/cache.ts · 12 lines · 120 bytes · source");
    expect(output).toContain("  README.md · 4 lines · 80 bytes · documentation");
    expect(output).toContain("Excluded paths (1)");
    expect(output).toContain("  node_modules/ · dependency · 0 bytes");
    expect(output).toContain("Citations verified: 1/2");
    expect(output).toContain("Rejected evidence (1):");
    expect(output).toContain("  - src/missing.ts:1-1 · path src/missing.ts is not present in the supplied context");
    expect(output).toContain("  - Answer to question was downgraded");
    expect(output).toContain("Provenance");
    expect(output).toContain("  Mode: live");
  });

  it("renders a shortened brief without quote blocks or the file inventory", () => {
    const report = reportFixture();
    const brief = renderDirectoryReportText(report, { brief: true });
    const thorough = renderDirectoryReportText(report);
    expect(brief).toContain("Causehound directory report (brief)");
    expect(brief).toContain("Summary: The cache never expires entries.");
    expect(brief).toContain("- Q: how does caching work?");
    expect(brief).toContain("A [CONFIRMED]: Caching stores profiles in a process-local map.");
    expect(brief).toContain("- Inventory (0 findings):");
    expect(brief).toContain("- Architecture (2 findings): Process memory holds every entry.");
    expect(brief).toContain("  - [LIKELY] Missing TTL");
    expect(brief).toContain("  - [CONFIRMED · NOT FOUND] No CI workflow");
    expect(brief).toContain("Evidence: 1/2 citations verified · 1 rejected");
    expect(brief).not.toContain("const entries = new Map<string, string>();");
    expect(brief).not.toContain("Inventory files (");
    expect(brief).not.toContain("How to check:");
    expect(brief.length).toBeLessThan(thorough.length);
  });
});

function reportFixture(): DirectoryReport {
  const emptySection = { summary: "Checked; nothing found.", findings: [] };
  const sections = Object.fromEntries(
    DIRECTORY_SECTION_KEYS.map((key) => [key, { ...emptySection }])
  ) as unknown as Record<DirectorySectionKey, DirectoryReport["sections"][DirectorySectionKey]>;
  sections.inventory = { summary: "Two files and one excluded dependency directory.", findings: [] };
  sections.architecture = {
    summary: "Process memory holds every entry.",
    findings: [
      {
        id: "arch-1",
        title: "Process-local cache",
        detail: "The cache is a module-level Map.",
        certainty: "confirmed",
        notFound: false,
        howToCheck: "Read src/cache.ts",
        evidence: [{
          filePath: "src/cache.ts",
          startLine: 1,
          endLine: 2,
          quote: "const entries = new Map<string, string>();\nexport const marker = 42;",
          check: "nl -ba 'src/cache.ts' | sed -n '1,2p'",
          verified: true
        }]
      },
      {
        id: "arch-2",
        title: "Missing TTL",
        detail: "No expiry check was found.",
        certainty: "likely",
        notFound: false,
        howToCheck: "rg -n 'ttl' src",
        evidence: []
      }
    ]
  };
  sections.operations = {
    summary: "No CI workflow exists.",
    findings: [{
      id: "ops-1",
      title: "No CI workflow",
      detail: "Not found in repository: no CI workflow files.",
      certainty: "confirmed",
      notFound: true,
      howToCheck: "find . -path '*/.github/workflows/*'",
      evidence: []
    }]
  };
  return DirectoryReportSchema.parse({
    id: "dir-abcdef123456",
    schemaVersion: DIRECTORY_REPORT_SCHEMA_VERSION,
    generatedAt: "2026-12-23T12:00:00.000Z",
    directory: {
      name: "sample-cache",
      repositoryHash: "a".repeat(64),
      filesIncluded: 2,
      filesExcluded: 1,
      estimatedTokens: 1200,
      truncated: false
    },
    summary: "The cache never expires entries.",
    questions: [{
      question: "how does caching work?",
      answer: "Caching stores profiles in a process-local map.",
      certainty: "confirmed",
      evidence: [{
        filePath: "src/cache.ts",
        startLine: 1,
        endLine: 2,
        quote: "const entries = new Map<string, string>();\nexport const marker = 42;",
        check: "nl -ba 'src/cache.ts' | sed -n '1,2p'",
        verified: true
      }]
    }],
    sections,
    files: [
      { path: "src/cache.ts", bytes: 120, lines: 12, estimatedTokens: 40, category: "source", sha256: "b".repeat(64) },
      { path: "README.md", bytes: 80, lines: 4, estimatedTokens: 20, category: "documentation", sha256: "c".repeat(64) }
    ],
    excluded: [{ path: "node_modules/", reason: "dependency", bytes: 0 }],
    verification: {
      evidenceTotal: 2,
      evidenceVerified: 1,
      rejectedEvidence: [{
        filePath: "src/missing.ts",
        startLine: 1,
        endLine: 1,
        reason: "path src/missing.ts is not present in the supplied context"
      }],
      issues: ["Answer to question was downgraded to unverified because no evidence citation verified."]
    },
    contextReceipt: {
      schemaVersion: "causehound.analysis.v1",
      repositoryName: "sample-cache",
      repositoryHash: "a".repeat(64),
      generatedAt: "2026-12-23T12:00:00.000Z",
      packingStrategy: "single-request full repository context, deterministic priority packing",
      contextWindowTokens: 4_000_000,
      estimatedTokens: 1200,
      utilization: 0.0003,
      totalBytes: 200,
      filesIncluded: [
        { path: "src/cache.ts", bytes: 120, estimatedTokens: 40, sha256: "b".repeat(64), category: "source", reason: "source participates in the causal surface" },
        { path: "README.md", bytes: 80, estimatedTokens: 20, sha256: "c".repeat(64), category: "documentation", reason: "included within the full-context budget" }
      ],
      filesExcluded: [{ path: "node_modules/", reason: "dependency", bytes: 0 }],
      redactions: 0,
      manifestSha256: "d".repeat(64),
      truncated: false
    },
    provenance: {
      mode: "live",
      model: "subq-savant-1.4",
      promptVersion: DIRECTORY_PROMPT_VERSION,
      schemaVersion: DIRECTORY_REPORT_SCHEMA_VERSION,
      generatedAt: "2026-12-23T12:00:00.000Z",
      responseHash: "e".repeat(64),
      cacheKey: "f".repeat(64),
      latencyMs: 10,
      usage: { inputTokens: 100, outputTokens: 50, reasoningTokens: 10, cachedTokens: 0 },
      label: "Live Savant directory report"
    }
  });
}
