import type { Database, UserRow } from "../db/schema";

export interface User {
  id: string;
  email: string;
  displayName: string;
}

export function toUser(row: UserRow): User {
  return {
    id: row.id,
    email: (row as UserRow & { email: string }).email,
    displayName: row.display_name
  };
}

export function findUser(db: Database, id: string): User | undefined {
  const row = db.users.find((candidate) => candidate.id === id);
  return row ? toUser(row) : undefined;
}
