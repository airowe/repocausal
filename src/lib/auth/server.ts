import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, hasRole, verifySession, type Role, type Session } from "./session";

export async function getSession(): Promise<Session | null> {
  const store = await cookies();
  return verifySession(store.get(SESSION_COOKIE)?.value);
}

export async function requireSession(required: Role = "viewer", next = "/inbox"): Promise<Session> {
  const session = await getSession();
  if (!session) redirect(`/login?next=${encodeURIComponent(next)}`);
  if (!hasRole(session, required)) redirect("/inbox?error=forbidden");
  return session;
}
