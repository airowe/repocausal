import type { Session } from "./session";

export function samlLogoutProfile(session: Pick<Session, "sub" | "samlNameId" | "samlSessionIndex">): { nameID: string; sessionIndex?: string } {
  return {
    nameID: session.samlNameId ?? session.sub,
    ...(session.samlSessionIndex ? { sessionIndex: session.samlSessionIndex } : {})
  };
}
