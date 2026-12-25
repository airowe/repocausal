import { promises as fs } from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { IncidentAnalysis } from "@/lib/contracts";
import { redactSecrets } from "@/lib/ingestion/redact";
import { sha256 } from "@/lib/hash";
import { acquireFileLock } from "@/lib/persistence/file-lock";
import { authSettings, storageSettings } from "@/lib/runtime/settings";
import type { CodebaseProfile, PracticeProfile } from "./practice-extract";

const PracticeSchema = z.object({
  tenant: z.string(),
  rememberedAt: z.string(),
  repositoryName: z.string(),
  repositoryHash: z.string(),
  packageManager: z.string().nullable(),
  testRunner: z.string().nullable(),
  lint: z.array(z.object({ tool: z.string(), path: z.string(), rules: z.array(z.string()) })),
  format: z.object({
    indent: z.string().nullable(),
    quotes: z.enum(["single", "double"]).nullable(),
    semicolons: z.boolean().nullable(),
    trailingComma: z.boolean().nullable(),
    sources: z.array(z.string())
  }),
  conventions: z.array(z.string()),
  digest: z.string()
});
const CodebaseSchema = z.object({
  tenant: z.string(),
  rememberedAt: z.string(),
  repositoryName: z.string(),
  repositoryHash: z.string(),
  languages: z.array(z.object({ language: z.string(), files: z.number() })),
  directories: z.array(z.string()),
  testFiles: z.number(),
  entryPoints: z.array(z.string()),
  readmeHeading: z.string().nullable(),
  digest: z.string()
});
const OutcomeSchema = z.object({
  id: z.string(),
  tenant: z.string(),
  rememberedAt: z.string(),
  repositoryName: z.string(),
  repositoryHash: z.string(),
  caseId: z.string().nullable(),
  title: z.string(),
  rootCausePath: z.string(),
  patchFiles: z.array(z.string()),
  verificationStatus: z.string().nullable(),
  failingBefore: z.boolean().nullable().optional().default(null),
  passingAfter: z.boolean().nullable(),
  reviewDecision: z.string().nullable(),
  lesson: z.string()
});
const FileSchema = z.object({
  version: z.literal(1),
  practices: z.array(PracticeSchema),
  codebases: z.array(CodebaseSchema),
  outcomes: z.array(OutcomeSchema)
});
export type PracticeMemory = z.infer<typeof PracticeSchema>;
export type CodebaseMemory = z.infer<typeof CodebaseSchema>;
export type OutcomeMemory = z.infer<typeof OutcomeSchema>;
const MAX_PER_TENANT = 500;

export class OperatorMemory {
  private readonly file: string;

  constructor(file?: string) {
    this.file = file ?? storageSettings().operatorMemoryFile;
  }

  async rememberPractice(profile: PracticeProfile, tenant = authSettings().tenant): Promise<PracticeMemory> {
    const entry: PracticeMemory = { tenant, rememberedAt: new Date().toISOString(), ...profile };
    await this.update((data) => {
      data.practices = upsert(data.practices, entry, (item) => `${item.tenant}:${item.repositoryHash}`);
    });
    return entry;
  }

  async rememberCodebase(profile: CodebaseProfile, tenant = authSettings().tenant): Promise<CodebaseMemory> {
    const entry: CodebaseMemory = { tenant, rememberedAt: new Date().toISOString(), ...profile };
    await this.update((data) => {
      data.codebases = upsert(data.codebases, entry, (item) => `${item.tenant}:${item.repositoryHash}`);
    });
    return entry;
  }

  async rememberOutcome(analysis: IncidentAnalysis, tenant = authSettings().tenant, reviewDecision: string | null = null): Promise<OutcomeMemory> {
    const lesson = outcomeLesson(analysis, reviewDecision);
    const entry: OutcomeMemory = {
      id: sha256([tenant, analysis.repositoryHash, analysis.provenance.responseHash, analysis.rootCause.filePath].join(":")).slice(0, 24),
      tenant,
      rememberedAt: new Date().toISOString(),
      repositoryName: redactSecrets(analysis.repositoryName).content,
      repositoryHash: analysis.repositoryHash,
      caseId: analysis.caseId ? redactSecrets(analysis.caseId).content : null,
      title: redactSecrets(analysis.title).content,
      rootCausePath: redactSecrets(analysis.rootCause.filePath).content,
      patchFiles: analysis.patch.touchedFiles.slice(0, 12).map((item) => redactSecrets(item).content),
      verificationStatus: analysis.verification?.status ?? null,
      failingBefore: analysis.verification?.failingBefore ?? null,
      passingAfter: analysis.verification?.passingAfter ?? null,
      reviewDecision,
      lesson
    };
    let stored = entry;
    await this.update((data) => {
      const existing = data.outcomes.find((item) => item.id === entry.id);
      stored = existing ? mergeOutcome(existing, entry) : entry;
      data.outcomes = upsert(data.outcomes, stored, (item) => item.id);
    });
    return stored;
  }

  async practiceFor(tenant: string, repositoryHash: string, repositoryName?: string): Promise<PracticeMemory | null> {
    const practices = (await this.load()).practices.filter((item) => item.tenant === tenant);
    return practices.find((item) => item.repositoryHash === repositoryHash)
      ?? uniqueNamed(practices, repositoryName);
  }

  async codebaseFor(tenant: string, repositoryHash: string, repositoryName?: string): Promise<CodebaseMemory | null> {
    const codebases = (await this.load()).codebases.filter((item) => item.tenant === tenant);
    return codebases.find((item) => item.repositoryHash === repositoryHash)
      ?? uniqueNamed(codebases, repositoryName);
  }

  async outcomesFor(tenant: string, repositoryHash: string, limit = 6, repositoryName?: string): Promise<OutcomeMemory[]> {
    const outcomes = (await this.load()).outcomes.filter((item) => item.tenant === tenant);
    const exact = outcomes.filter((item) => item.repositoryHash === repositoryHash);
    const namedHashes = repositoryName ? [...new Set(outcomes.filter((item) => item.repositoryName === repositoryName).map((item) => item.repositoryHash))] : [];
    const matched = exact.length ? exact : namedHashes.length === 1 ? outcomes.filter((item) => item.repositoryName === repositoryName) : [];
    return matched
      .sort((left, right) => right.rememberedAt.localeCompare(left.rememberedAt))
      .slice(0, limit);
  }

  async list(tenant: string): Promise<{ practices: PracticeMemory[]; codebases: CodebaseMemory[]; outcomes: OutcomeMemory[] }> {
    const data = await this.load();
    return {
      practices: data.practices.filter((item) => item.tenant === tenant),
      codebases: data.codebases.filter((item) => item.tenant === tenant),
      outcomes: data.outcomes.filter((item) => item.tenant === tenant)
    };
  }

  async deleteTenant(tenant: string): Promise<number> {
    const release = await this.lock();
    try {
      const data = await this.load();
      const remaining = {
        version: 1 as const,
        practices: data.practices.filter((item) => item.tenant !== tenant),
        codebases: data.codebases.filter((item) => item.tenant !== tenant),
        outcomes: data.outcomes.filter((item) => item.tenant !== tenant)
      };
      const removed = (data.practices.length - remaining.practices.length) + (data.codebases.length - remaining.codebases.length) + (data.outcomes.length - remaining.outcomes.length);
      if (removed > 0) await this.save(remaining);
      return removed;
    } finally {
      await release();
    }
  }

  private async update(mutate: (data: z.infer<typeof FileSchema>) => void): Promise<void> {
    const release = await this.lock();
    try {
      const data = await this.load();
      mutate(data);
      data.practices = cap(data.practices);
      data.codebases = cap(data.codebases);
      data.outcomes = cap(data.outcomes);
      await this.save(data);
    } finally {
      await release();
    }
  }

  private async load(): Promise<z.infer<typeof FileSchema>> {
    try {
      return FileSchema.parse(JSON.parse(await fs.readFile(this.file, "utf8")));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return { version: 1, practices: [], codebases: [], outcomes: [] };
      throw error;
    }
  }

  private async save(data: z.infer<typeof FileSchema>): Promise<void> {
    await fs.mkdir(path.dirname(this.file), { recursive: true, mode: 0o700 });
    const temp = `${this.file}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(temp, `${JSON.stringify(FileSchema.parse(data), null, 2)}\n`, { mode: 0o600 });
    await fs.rename(temp, this.file);
  }

  private async lock(): Promise<() => Promise<void>> {
    return acquireFileLock(`${this.file}.lock`);
  }
}

function upsert<T extends { tenant: string; rememberedAt: string }>(items: T[], entry: T, key: (item: T) => string): T[] {
  const merged = new Map(items.map((item) => [key(item), item]));
  merged.set(key(entry), entry);
  return [...merged.values()];
}

function cap<T extends { tenant: string; rememberedAt: string }>(items: T[]): T[] {
  const byTenant = new Map<string, T[]>();
  for (const item of items) {
    const list = byTenant.get(item.tenant) ?? [];
    list.push(item);
    byTenant.set(item.tenant, list);
  }
  return [...byTenant.values()].flatMap((list) => list.sort((left, right) => right.rememberedAt.localeCompare(left.rememberedAt)).slice(0, MAX_PER_TENANT));
}

function uniqueNamed<T extends { repositoryName: string; rememberedAt: string }>(items: T[], repositoryName?: string): T | null {
  if (!repositoryName) return null;
  const matches = items.filter((item) => item.repositoryName === repositoryName);
  return matches.length === 1 ? matches[0]! : null;
}

function mergeOutcome(existing: OutcomeMemory, incoming: OutcomeMemory): OutcomeMemory {
  const verificationStatus = incoming.verificationStatus ?? existing.verificationStatus;
  const passingAfter = incoming.passingAfter ?? existing.passingAfter;
  const reviewDecision = incoming.reviewDecision ?? existing.reviewDecision;
  const failingBefore = incoming.failingBefore ?? existing.failingBefore;
  const merged = { ...incoming, verificationStatus, failingBefore, passingAfter, reviewDecision };
  const lesson = lessonRank(merged) >= lessonRank(existing) ? lessonFromStored(merged, incoming.lesson) : existing.lesson;
  return { ...merged, lesson, rememberedAt: incoming.rememberedAt };
}

function lessonFromStored(entry: Pick<OutcomeMemory, "verificationStatus" | "failingBefore" | "passingAfter" | "reviewDecision">, fallback: string): string {
  if (entry.verificationStatus === "passed" && entry.passingAfter && entry.failingBefore !== false) return "A previous repair for this repository passed isolated red-to-green verification.";
  if (entry.verificationStatus === "not-run") return "A previous repair was checked for applicability only; tests were not run.";
  if (entry.verificationStatus === "patch-invalid") return "A previous repair did not apply in an isolated checkout.";
  if (entry.passingAfter === false || entry.verificationStatus === "failed") return "A previous repair applied, but red-to-green verification did not pass.";
  if (entry.reviewDecision === "reject") return "Local review rejected a previous repair for this repository.";
  return fallback;
}

function lessonRank(entry: Pick<OutcomeMemory, "verificationStatus" | "passingAfter" | "reviewDecision" | "lesson">): number {
  if (entry.passingAfter === false || entry.verificationStatus === "failed" || entry.verificationStatus === "patch-invalid") return 4;
  if (entry.reviewDecision === "reject") return 3;
  if (entry.passingAfter && entry.verificationStatus === "passed") return 2;
  if (entry.verificationStatus === "not-run") return 1;
  return 0;
}

function outcomeLesson(analysis: IncidentAnalysis, reviewDecision: string | null): string {
  const verification = analysis.verification;
  if (verification?.failingBefore && verification.passingAfter) return "A previous repair for this repository passed isolated red-to-green verification.";
  if (verification?.status === "not-run") return "A previous repair was checked for applicability only; tests were not run.";
  if (verification?.status === "patch-invalid") return "A previous repair did not apply in an isolated checkout.";
  if (verification?.patchApplied && verification.testsRun) return "A previous repair applied, but red-to-green verification did not pass.";
  if (verification) return "A previous repair failed isolated verification.";
  if (!analysis.rootCause.verified) return "A previous diagnosis cited a root cause that did not resolve in the packed source.";
  if (reviewDecision === "reject") return "Local review rejected a previous repair for this repository.";
  return "A previous diagnosis was recorded for this repository.";
}
