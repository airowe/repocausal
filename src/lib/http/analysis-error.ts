import { PublicApiError, publicError } from "./api-error";

const KNOWN_ANALYSIS_ERRORS: Array<{ prefix: string; code: string }> = [
  { prefix: "No cached analysis matches", code: "CACHE_MISS" },
  { prefix: "Remote analysis requires explicit authorization", code: "AUTHORIZATION_REQUIRED" },
  { prefix: "Counterfactual analysis requires an included repository-relative path", code: "OMIT_PATH_REQUIRED" },
  { prefix: "--run-tests requires --test-command", code: "TEST_COMMAND_REQUIRED" },
  { prefix: "--test-command requires --run-tests", code: "RUN_TESTS_REQUIRED" },
  { prefix: "--full-test-command requires --run-tests", code: "RUN_TESTS_REQUIRED" },
  { prefix: "The trusted test command did not run", code: "TEST_COMMAND_FAILED" },
  { prefix: "Remote analysis is disabled in air-gapped mode.", code: "AIR_GAPPED" }
];

export function analysisPublicError(error: unknown): PublicApiError | null {
  if (!(error instanceof Error)) return null;
  const known = KNOWN_ANALYSIS_ERRORS.find((item) => error.message.startsWith(item.prefix));
  return known ? publicError(400, known.code, error.message) : null;
}

export function analysisStreamError(error: unknown): string {
  const known = analysisPublicError(error);
  if (known) return known.message;
  console.error(`[api] ANALYSIS_STREAM_FAILED: ${error instanceof Error ? error.name : "UnknownError"}`);
  return "Analysis failed. Check the server log for details.";
}
