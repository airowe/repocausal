import { describe, expect, it } from "vitest";
import { buildDirectoryPrompt } from "@/lib/analysis/directory-prompt";
import { MODEL_DIRECTORY_REPORT_JSON_SCHEMA } from "@/lib/analysis/directory-json-schema";
import { evidenceCheckCommand, verifyDirectoryReport } from "@/lib/analysis/directory-analysis";
import {
  DIRECTORY_SECTION_KEYS,
  type ModelDirectoryReport,
  type ModelDirectorySection
} from "@/lib/contracts";
import type { ScannedFile } from "@/lib/ingestion/types";

describe("directory prompt and strict JSON schema", () => {
  it("names every required section, every rule and every asked question", () => {
    const prompt = buildDirectoryPrompt({
      context: "<ctx/>",
      questions: ["how does caching work?", "what is untested?"]
    });
    for (const key of DIRECTORY_SECTION_KEYS) {
      expect(prompt.instructions).toContain(`- ${key}:`);
    }
    expect(prompt.instructions).toContain("Code and prose are equal first-class subjects.");
    expect(prompt.instructions).toContain("Be thorough by default. Do not sample.");
    expect(prompt.instructions).toContain("Never invent paths, symbols, versions, commands, behavior, or line numbers.");
    expect(prompt.instructions).toContain('start the detail with "Not found in repository:"');
    expect(prompt.instructions).toContain('"confirmed"');
    expect(prompt.instructions).toContain('"likely"');
    expect(prompt.instructions).toContain('"unverified"');
    expect(prompt.instructions).toContain("Every finding must include howToCheck");
    expect(prompt.input).toContain("1. how does caching work?");
    expect(prompt.input).toContain("2. what is untested?");
  });

  it("tells the model to return an empty questions array when no questions were supplied", () => {
    const prompt = buildDirectoryPrompt({ context: "<ctx/>", questions: [] });
    expect(prompt.input).toContain("No specific questions were supplied. Return an empty questions array.");
  });

  it("keeps the strict JSON schema aligned with the ten required sections and closed objects", () => {
    expect(MODEL_DIRECTORY_REPORT_JSON_SCHEMA.required).toEqual(["summary", "questions", "sections"]);
    expect(MODEL_DIRECTORY_REPORT_JSON_SCHEMA.additionalProperties).toBe(false);
    const sections = MODEL_DIRECTORY_REPORT_JSON_SCHEMA.properties.sections;
    expect(sections.required).toEqual([...DIRECTORY_SECTION_KEYS]);
    expect(sections.additionalProperties).toBe(false);
    for (const key of DIRECTORY_SECTION_KEYS) {
      const section = sections.properties[key];
      expect(section.additionalProperties).toBe(false);
      expect(section.required).toEqual(["summary", "findings"]);
      expect(section.properties.findings.items.additionalProperties).toBe(false);
      expect(section.properties.findings.items.required).toEqual([
        "id", "title", "detail", "certainty", "notFound", "howToCheck", "evidence"
      ]);
    }
    expect(MODEL_DIRECTORY_REPORT_JSON_SCHEMA.properties.questions.items.additionalProperties).toBe(false);
    expect(MODEL_DIRECTORY_REPORT_JSON_SCHEMA.properties.questions.items.properties.certainty.enum).toEqual([
      "confirmed", "likely", "unverified"
    ]);
  });
});

describe("directory report verification", () => {
  it("tightens a broader citation to the exact lines that match the quote", () => {
    const files = [file("src/a.ts", "const one = 1;\nconst two = 2;\nconst three = 3;\nconst four = 4;\n")];
    const report = baseReport();
    report.sections.behavior = sectionWith({
      id: "b1",
      title: "Two",
      detail: "The second line is two.",
      certainty: "confirmed",
      notFound: false,
      howToCheck: "Read src/a.ts",
      evidence: [{ filePath: "src/a.ts", startLine: 1, endLine: 4, quote: "const two = 2;\nconst three = 3;" }]
    });
    const verified = verifyDirectoryReport(report, files);
    expect(verified.verification).toMatchObject({ evidenceTotal: 1, evidenceVerified: 1, rejectedEvidence: [] });
    expect(verified.sections.behavior.findings[0].evidence[0]).toEqual({
      filePath: "src/a.ts",
      startLine: 2,
      endLine: 3,
      quote: "const two = 2;\nconst three = 3;",
      check: "nl -ba 'src/a.ts' | sed -n '2,3p'",
      verified: true
    });
  });

  it("rejects inverted, out-of-range, mismatched and empty quotes and downgrades certainty", () => {
    const files = [file("src/a.ts", "const one = 1;\nconst two = 2;\n")];
    const report = baseReport();
    report.sections.quality = sectionWith(
      {
        id: "q1",
        title: "Inverted",
        detail: "Inverted range.",
        certainty: "confirmed",
        notFound: false,
        howToCheck: "Read src/a.ts",
        evidence: [{ filePath: "src/a.ts", startLine: 2, endLine: 1, quote: "const one = 1;" }]
      },
      {
        id: "q2",
        title: "Too far",
        detail: "Beyond the file.",
        certainty: "likely",
        notFound: false,
        howToCheck: "Read src/a.ts",
        evidence: [{ filePath: "src/a.ts", startLine: 1, endLine: 9, quote: "const one = 1;" }]
      },
      {
        id: "q3",
        title: "Mismatch",
        detail: "Wrong quote.",
        certainty: "likely",
        notFound: false,
        howToCheck: "Read src/a.ts",
        evidence: [{ filePath: "src/a.ts", startLine: 1, endLine: 1, quote: "const one = 99;" }]
      },
      {
        id: "q4",
        title: "No evidence",
        detail: "Absent claim.",
        certainty: "likely",
        notFound: true,
        howToCheck: "rg -n 'nothing' .",
        evidence: []
      }
    );
    const verified = verifyDirectoryReport(report, files);
    expect(verified.verification.evidenceTotal).toBe(3);
    expect(verified.verification.evidenceVerified).toBe(0);
    expect(verified.verification.rejectedEvidence.map((item) => item.reason)).toEqual([
      "invalid line range",
      "line range 1-9 exceeds 3 lines",
      "quote does not match lines 1-1 of src/a.ts verbatim"
    ]);
    expect(verified.sections.quality.findings.map((finding) => finding.certainty)).toEqual([
      "unverified", "unverified", "unverified", "unverified"
    ]);
    expect(verified.sections.quality.findings[3].detail).toBe("Not found in repository: Absent claim.");
    expect(verified.verification.issues).toHaveLength(4);
  });

  it("matches questions by normalized text, downgrades unsupported answers and ignores extras", () => {
    const files = [file("src/a.ts", "const one = 1;\n")];
    const report = baseReport();
    report.questions = [
      {
        question: "  How does caching work? ",
        answer: "A map holds entries.",
        certainty: "confirmed",
        evidence: [{ filePath: "src/a.ts", startLine: 1, endLine: 1, quote: "const one = 1;" }]
      },
      {
        question: "is anything missing?",
        answer: "It was not possible to verify.",
        certainty: "likely",
        evidence: []
      },
      {
        question: "extra question",
        answer: "Should be ignored.",
        certainty: "unverified",
        evidence: []
      }
    ];
    const verified = verifyDirectoryReport(report, files, ["how does caching work?", "Is anything missing?"]);
    expect(verified.questions).toHaveLength(2);
    expect(verified.questions[0]).toMatchObject({
      question: "how does caching work?",
      answer: "A map holds entries.",
      certainty: "confirmed"
    });
    expect(verified.questions[0].evidence[0].verified).toBe(true);
    expect(verified.questions[1]).toMatchObject({
      question: "Is anything missing?",
      answer: "It was not possible to verify.",
      certainty: "unverified",
      evidence: []
    });
    expect(verified.verification.issues).toEqual([
      'Answer to "Is anything missing?" was downgraded to unverified because no evidence citation verified.',
      "Ignored 1 unrequested question answer(s)."
    ]);
  });

  it("formats a shell-safe verification command for paths containing single quotes", () => {
    expect(evidenceCheckCommand("src/it's.ts", 10, 12)).toBe("nl -ba 'src/it'\\''s.ts' | sed -n '10,12p'");
  });
});

function file(path: string, content: string): ScannedFile {
  return {
    path,
    absolutePath: `/tmp/${path}`,
    content,
    bytes: Buffer.byteLength(content),
    estimatedTokens: content.length,
    sha256: "a".repeat(64),
    category: "source",
    redactions: 0,
    priority: 70
  };
}

function sectionWith(...findings: ModelDirectorySection["findings"]): ModelDirectorySection {
  return { summary: "Section summary.", findings };
}

function baseReport(): ModelDirectoryReport {
  const sections = Object.fromEntries(
    DIRECTORY_SECTION_KEYS.map((key) => [key, { summary: "Checked; nothing found.", findings: [] }])
  ) as unknown as ModelDirectoryReport["sections"];
  return {
    summary: "Directory summary.",
    questions: [],
    sections
  };
}
