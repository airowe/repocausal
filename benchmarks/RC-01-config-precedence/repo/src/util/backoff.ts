export function exponentialBackoff(attempt: number, baseMs = 100): number {
  return Math.min(5_000, baseMs * 2 ** Math.max(0, attempt));
}
