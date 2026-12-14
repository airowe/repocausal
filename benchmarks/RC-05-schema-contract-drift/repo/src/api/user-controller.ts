import type { Database } from "../db/schema";
import { findUser } from "../repositories/user-repository";

export function getUserResponse(db: Database, id: string): { email: string } | null {
  const user = findUser(db, id);
  return user ? { email: user.email } : null;
}
