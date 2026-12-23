import { DIRECTORY_SECTION_KEYS, type DirectoryEvidence, type DirectoryFinding, type DirectoryQuestionAnswer, type DirectoryReport, type DirectorySectionKey } from "@/lib/contracts";

export interface RenderDirectoryReportOptions {
  brief?: boolean;
}

const SECTION_TITLES: Record<DirectorySectionKey, string> = {
  inventory: "Inventory",
  architecture: "Architecture",
  behavior: "Behavior",
  data: "Data",
  operations: "Operations",
  quality: "Quality",
  security: "Security",
  documentation: "Documentation",
  dependencies: "Dependencies",
  gaps: "Gaps"
};

export function renderDirectoryReportText(report: DirectoryReport, options: RenderDirectoryReportOptions = {}): string {
  return options.brief ? renderBrief(report) : renderThorough(report);
}

function renderThorough(report: DirectoryReport): string {
  const lines: string[] = [
    "Causehound directory report",
    `Directory: ${report.directory.name}`,
    `Files: ${report.directory.filesIncluded} included · ${report.directory.filesExcluded} excluded · ${report.directory.estimatedTokens.toLocaleString("en-US")} estimated tokens`,
    `Report: ${report.id} · ${report.provenance.label} · ${report.provenance.model}`,
    `Repository hash: ${report.directory.repositoryHash}`,
    `Evidence: ${report.verification.evidenceVerified}/${report.verification.evidenceTotal} citations verified`
  ];
  if (report.directory.truncated) {
    lines.push("Warning: the context package was truncated; some files were excluded from the model input.");
  }
  lines.push("", "Summary", "=======", report.summary);

  if (report.questions.length > 0) {
    const heading = `Questions (${report.questions.length})`;
    lines.push("", heading, "=".repeat(heading.length));
    lines.push(...renderThoroughQuestions(report.questions));
  }

  lines.push("", "Sections", "========");
  for (const key of DIRECTORY_SECTION_KEYS) {
    const section = report.sections[key];
    lines.push("", `${SECTION_TITLES[key]}`, "-".repeat(SECTION_TITLES[key].length));
    lines.push(`Summary: ${section.summary}`);
    if (section.findings.length === 0) {
      lines.push("Findings: none reported.");
      continue;
    }
    lines.push(`Findings (${section.findings.length}):`);
    section.findings.forEach((finding, index) => {
      lines.push("", ...renderThoroughFinding(finding, index + 1));
    });
  }

  lines.push("", `Inventory files (${report.files.length})`, "====================");
  for (const file of report.files) {
    lines.push(`  ${file.path} · ${file.lines} lines · ${file.bytes} bytes · ${file.category}`);
  }
  lines.push("", `Excluded paths (${report.excluded.length})`, "==================");
  if (report.excluded.length === 0) {
    lines.push("  none");
  } else {
    for (const item of report.excluded) {
      lines.push(`  ${item.path} · ${item.reason} · ${item.bytes} bytes`);
    }
  }

  lines.push("", "Verification", "============");
  lines.push(`Citations verified: ${report.verification.evidenceVerified}/${report.verification.evidenceTotal}`);
  if (report.verification.rejectedEvidence.length === 0) {
    lines.push("Rejected evidence: none");
  } else {
    lines.push(`Rejected evidence (${report.verification.rejectedEvidence.length}):`);
    for (const rejected of report.verification.rejectedEvidence) {
      lines.push(`  - ${rejected.filePath}:${rejected.startLine}-${rejected.endLine} · ${rejected.reason}`);
    }
  }
  if (report.verification.issues.length > 0) {
    lines.push("Issues:");
    for (const issue of report.verification.issues) {
      lines.push(`  - ${issue}`);
    }
  }

  lines.push("", "Provenance", "==========");
  lines.push(`  Mode: ${report.provenance.mode}`);
  lines.push(`  Label: ${report.provenance.label}`);
  lines.push(`  Model: ${report.provenance.model}`);
  lines.push(`  Prompt/schema: ${report.provenance.promptVersion} / ${report.provenance.schemaVersion}`);
  lines.push(`  Generated: ${report.provenance.generatedAt}`);
  lines.push(`  Cache key: ${report.provenance.cacheKey ?? "none"}`);
  lines.push(`  Response hash: ${report.provenance.responseHash}`);
  lines.push(`  Usage: ${JSON.stringify(report.provenance.usage)}`);
  lines.push(`  Context manifest: ${report.contextReceipt.manifestSha256}`);
  lines.push(`  Context truncated: ${report.contextReceipt.truncated}`);
  return lines.join("\n");
}

function renderBrief(report: DirectoryReport): string {
  const lines: string[] = [
    "Causehound directory report (brief)",
    `Directory: ${report.directory.name} · ${report.directory.filesIncluded} files included · ${report.directory.filesExcluded} excluded · ${report.directory.estimatedTokens.toLocaleString("en-US")} estimated tokens`,
    `Report: ${report.id} · ${report.provenance.label} · ${report.provenance.model}`,
    `Summary: ${report.summary}`
  ];
  if (report.directory.truncated) {
    lines.push("Warning: the context package was truncated; some files were excluded from the model input.");
  }
  if (report.questions.length > 0) {
    lines.push("", "Questions:");
    for (const question of report.questions) {
      lines.push(`- Q: ${question.question}`);
      lines.push(`  A [${question.certainty.toUpperCase()}]: ${question.answer}`);
      lines.push(`  Evidence: ${question.evidence.length} verified citation(s)`);
    }
  }
  lines.push("", "Sections:");
  for (const key of DIRECTORY_SECTION_KEYS) {
    const section = report.sections[key];
    lines.push(`- ${SECTION_TITLES[key]} (${section.findings.length} finding${section.findings.length === 1 ? "" : "s"}): ${section.summary}`);
    for (const finding of section.findings) {
      lines.push(`  - [${certaintyLabel(finding)}] ${finding.title}`);
    }
  }
  lines.push("", `Evidence: ${report.verification.evidenceVerified}/${report.verification.evidenceTotal} citations verified · ${report.verification.rejectedEvidence.length} rejected`);
  if (report.verification.issues.length > 0) {
    lines.push(`Verification issues: ${report.verification.issues.length}`);
  }
  lines.push(`Provenance: ${report.provenance.mode} · ${report.provenance.label} · ${report.provenance.model} · generated ${report.provenance.generatedAt}`);
  return lines.join("\n");
}

function renderThoroughQuestions(questions: DirectoryQuestionAnswer[]): string[] {
  const lines: string[] = [];
  questions.forEach((item, index) => {
    lines.push(`${index + 1}. Q: ${item.question}`);
    lines.push(`   Answer [${item.certainty.toUpperCase()}]: ${item.answer}`);
    if (item.evidence.length === 0) {
      lines.push("   Evidence: none verified.");
      return;
    }
    for (const evidence of item.evidence) {
      lines.push(...renderEvidence(evidence, "   "));
    }
  });
  return lines;
}

function renderThoroughFinding(finding: DirectoryFinding, index: number): string[] {
  const lines = [
    `${index}. [${certaintyLabel(finding)}] ${finding.title}`,
    `   ${finding.detail}`,
    `   How to check: ${finding.howToCheck}`
  ];
  if (finding.evidence.length === 0) {
    lines.push("   Evidence: none verified.");
    return lines;
  }
  for (const evidence of finding.evidence) {
    lines.push(...renderEvidence(evidence, "   "));
  }
  return lines;
}

function renderEvidence(evidence: DirectoryEvidence, indent: string): string[] {
  const lines = [
    `${indent}Evidence: ${evidence.filePath}:${evidence.startLine}-${evidence.endLine} (${evidence.verified ? "verified" : "unverified"})`,
    `${indent}Check: ${evidence.check}`,
    `${indent}Quote:`
  ];
  const quoteLines = evidence.quote.split("\n");
  quoteLines.forEach((line, index) => {
    const lineNumber = evidence.startLine + index;
    lines.push(`${indent}  ${String(lineNumber).padStart(5, " ")} │ ${line}`);
  });
  return lines;
}

function certaintyLabel(finding: DirectoryFinding): string {
  const label = finding.certainty.toUpperCase();
  return finding.notFound ? `${label} · NOT FOUND` : label;
}
