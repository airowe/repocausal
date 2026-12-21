const handledEvents = new Set<string>();
export function alreadyHandled(eventId: string): boolean { return handledEvents.has(eventId); }
export function markHandled(eventId: string): void { handledEvents.add(eventId); }
export function resetIdempotencyStateForTests(): void { handledEvents.clear(); }
