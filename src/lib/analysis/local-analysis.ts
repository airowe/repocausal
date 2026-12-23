import { IncidentAnalysisSchema, type IncidentAnalysis } from "@/lib/contracts";

export const MAX_LOCAL_ANALYSIS_CHARS = 20_000_000;

export function parseLocalAnalysis(content: string): IncidentAnalysis {
  if (content.length > MAX_LOCAL_ANALYSIS_CHARS) throw new Error("Analysis JSON is too large.");
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new Error("File is not valid JSON.");
  }
  return IncidentAnalysisSchema.parse(parsed);
}
