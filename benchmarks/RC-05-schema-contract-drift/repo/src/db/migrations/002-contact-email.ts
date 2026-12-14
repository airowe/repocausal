import type { Database } from "../schema";

export function migrateToContactEmail(db: Database): void {
  // The previous `email` column is renamed in place. Downstream readers must
  // consume `contact_email` after this migration.
  for (const user of db.users) {
    const legacy = user as unknown as { email?: string; contact_email?: string };
    legacy.contact_email = legacy.contact_email ?? legacy.email ?? "";
    delete legacy.email;
  }
}
