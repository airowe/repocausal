import { CheckoutSession, markRefundHold } from "../auth/session";
import { alreadyHandled, markHandled } from "./idempotency";
export type RefundWebhook = { id: string; checkoutSessionId: string; reason: "duplicate" | "customer_request" | "fraud" };
export function handleRefundWebhook(event: RefundWebhook, session: CheckoutSession): CheckoutSession {
  if (alreadyHandled(event.id)) return session;
  markHandled(event.id);
  return markRefundHold(session);
}
