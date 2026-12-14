import type { ContextFile, ContextReceipt, ExcludedFile } from "@/lib/contracts";

export type FileCategory = ContextFile["category"];

export interface ScannedFile {
  path: string;
  absolutePath: string;
  content: string;
  bytes: number;
  estimatedTokens: number;
  sha256: string;
  category: FileCategory;
  redactions: number;
  priority: number;
}

export interface RepositoryScan {
  root: string;
  name: string;
  files: ScannedFile[];
  excluded: ExcludedFile[];
  totalBytes: number;
  redactions: number;
}

export interface PackedContext {
  context: string;
  receipt: ContextReceipt;
  includedFiles: ScannedFile[];
  repositoryHash: string;
}

export interface PackOptions {
  contextWindowTokens?: number;
  reserveOutputTokens?: number;
  mode?: "full-context" | "retrieval" | "counterfactual";
  retrievalFileLimit?: number;
  omitPaths?: string[];
  bugReport?: string;
}
