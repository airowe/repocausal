import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, hasRole, verifySession, type Role, type Session } from "./session";
import { isSessionRevoked } from "./revocation";

export async function getSession(): Promise<Session | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  const session = verifySession(token);
  if (!session || !token) return null;
  return (await isSessionRevoked(token)) ? null : session;
}

export async function getSessionToken(): Promise<string | null> {
  return (await cookies()).get(SESSION_COOKIE)?.value ?? null;
}

export async function requireSession(required: Role = "viewer", next = "/inbox"): Promise<Session> {
  const session = await getSession();
  if (!session) redirect(`/login?next=${encodeURIComponent(next)}`);
  if (!hasRole(session, required)) redirect("/inbox?error=forbidden");
  return session;
}
