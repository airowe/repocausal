const MAX_TIMER_MS = 2_147_483_647;

/** Node runs a longer timer immediately, so a larger value must not reach it. */
export function parseTimeout(option: string, value: string): number {
  const milliseconds = Number(value);
  if (!Number.isInteger(milliseconds) || milliseconds < 1 || milliseconds > MAX_TIMER_MS) {
    throw new Error(`${option} must be a whole number of milliseconds from 1 to ${MAX_TIMER_MS}`);
  }
  return milliseconds;
}
