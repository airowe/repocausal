export interface UserRecord {
  id: string;
  email: string;
  displayName: string;
}

const users = new Map<string, UserRecord>();

export const userStore = {
  seed(record: UserRecord): void {
    users.set(record.id, { ...record });
  },
  find(id: string): UserRecord | undefined {
    const record = users.get(id);
    return record ? { ...record } : undefined;
  },
  update(id: string, patch: Partial<Omit<UserRecord, "id">>): UserRecord | undefined {
    const current = users.get(id);
    if (!current) return undefined;
    const next = { ...current, ...patch };
    users.set(id, next);
    return { ...next };
  }
};
