import { parseDayKey } from "../domain/day";

export function dateLabel(dayKey: string): string {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric"
  }).format(parseDayKey(dayKey));
}
