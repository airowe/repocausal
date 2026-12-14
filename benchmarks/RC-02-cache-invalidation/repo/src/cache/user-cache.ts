import type { UserRecord } from "../store/user-store";

const entries = new Map<string, UserRecord>();

export const userCache = {
  get(id: string): UserRecord | undefined {
    const value = entries.get(id);
    return value ? { ...value } : undefined;
  },
  set(id: string, value: UserRecord): void {
    entries.set(id, { ...value });
  },
  delete(id: string): void {
    entries.delete(id);
  },
  size(): number {
    return entries.size;
  }
};
