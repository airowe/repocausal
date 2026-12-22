import { createHmac, timingSafeEqual } from "node:crypto";
import { sha256 } from "@/lib/hash";

export const SESSION_COOKIE = "causehound_session";
export const SESSION_TTL_SECONDS = 8 * 60 * 60;
export const ROLES = ["viewer", "responder", "admin"] as const;
export type Role = (typeof ROLES)[number];

export interface Session {
  sub: string;
  role: Role;
  tenant: string;
  exp: number;
  samlNameId?: string;
  samlSessionIndex?: string;
}

export function authenticateAccessToken(token: string): Omit<Session, "exp"> | null {
  const inboxToken = process.env.CAUSEHOUND_INBOX_TOKEN;
  const viewerToken = process.env.CAUSEHOUND_VIEWER_TOKEN;
  const tenant = process.env.CAUSEHOUND_TENANT_ID ?? "default";
  if (inboxToken && constantEqual(token, inboxToken)) return { sub: "inbox-admin", role: "admin", tenant };
  if (viewerToken && constantEqual(token, viewerToken)) return { sub: "inbox-viewer", role: "viewer", tenant };
  return null;
}

export function createSession(input: Omit<Session, "exp">, ttlSeconds = SESSION_TTL_SECONDS): string {
  const session: Session = { ...input, exp: Math.floor(Date.now() / 1000) + ttlSeconds };
  const payload = Buffer.from(JSON.stringify(session)).toString("base64url");
  return `${payload}.${signature(payload)}`;
}

export function verifySession(token: string | undefined): Session | null {
  if (!token) return null;
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra) return null;
  const expected = signatureFor(payload);
  const actual = Buffer.from(signature);
  const wanted = Buffer.from(expected);
  if (actual.length !== wanted.length || !timingSafeEqual(actual, wanted)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Partial<Session>;
    if (!parsed.sub || !parsed.role || !ROLES.includes(parsed.role) || typeof parsed.tenant !== "string" || !parsed.tenant || typeof parsed.exp !== "number" || parsed.exp <= Math.floor(Date.now() / 1000)) return null;
    return {
      sub: parsed.sub,
      role: parsed.role,
      tenant: parsed.tenant,
      exp: parsed.exp,
      ...(typeof parsed.samlNameId === "string" ? { samlNameId: parsed.samlNameId } : {}),
      ...(typeof parsed.samlSessionIndex === "string" ? { samlSessionIndex: parsed.samlSessionIndex } : {})
    };
  } catch {
    return null;
  }
}

export function hasRole(session: Session, required: Role): boolean {
  return ROLES.indexOf(session.role) >= ROLES.indexOf(required);
}

function signature(payload: string): string {
  return signatureFor(payload);
}

function signatureFor(payload: string): string {
  const secret = process.env.CAUSEHOUND_SESSION_SECRET;
  if (!secret || secret.length < 24) throw new Error("CAUSEHOUND_SESSION_SECRET must be at least 24 characters");
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

function constantEqual(provided: string, expected: string): boolean {
  const left = Buffer.from(sha256(provided), "hex");
  const right = Buffer.from(sha256(expected), "hex");
  return timingSafeEqual(left, right);
}
