import type { BenchmarkCaseManifest, BenchmarkReport, IncidentAnalysis, PatchCritique } from "@/lib/contracts";

export interface DemoInvestigation {
  analysis: IncidentAnalysis;
  sources: Record<string, string>;
  manifest: BenchmarkCaseManifest | null;
  alternatives?: IncidentAnalysis[];
  retrievalPaths: string[];
  critic?: PatchCritique | null;
}

export interface DemoDataset {
  investigations: DemoInvestigation[];
  benchmarkReport: BenchmarkReport | null;
}

export interface ReplayLinkState {
  caseId?: string;
  tab?: string;
  evidenceId?: string;
}
