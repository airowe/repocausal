import { formatDayKey, parseDayKey } from "../domain/day";

export interface StoredEvent {
  id: string;
  day: string;
  title: string;
}

const events = new Map<string, StoredEvent>();

export function saveEvent(id: string, dayKey: string, title: string): StoredEvent {
  const event = { id, day: formatDayKey(parseDayKey(dayKey)), title };
  events.set(id, event);
  return event;
}

export function findEvent(id: string): StoredEvent | undefined {
  return events.get(id);
}
