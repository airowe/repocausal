import { userCache } from "../cache/user-cache";
import { userStore, type UserRecord } from "../store/user-store";

export function getUser(id: string): UserRecord | undefined {
  const cached = userCache.get(id);
  if (cached) return cached;
  const record = userStore.find(id);
  if (record) userCache.set(id, record);
  return record;
}

export function updateUser(id: string, patch: Partial<Omit<UserRecord, "id">>): UserRecord | undefined {
  const updated = userStore.update(id, patch);
  return updated;
}
