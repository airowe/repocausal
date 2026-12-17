import type { BenchmarkCaseManifest, BenchmarkReport, IncidentAnalysis, PatchCritique } from "@/lib/contracts";
import type { OwnershipReport } from "@/lib/ownership/ownership";

export interface DemoInvestigation {
  analysis: IncidentAnalysis;
  sources: Record<string, string>;
  manifest: BenchmarkCaseManifest | null;
  alternatives?: IncidentAnalysis[];
  retrievalPaths: string[];
  critic?: PatchCritique | null;
  ownership?: OwnershipReport | null;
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
