export type CheckoutSession = {
  id: string;
  customerId: string;
  token: string;
  expiresAt: string;
  refundHold: boolean;
};

export function createCheckoutSession(customerId: string, token: string): CheckoutSession {
  return { id: `cs_${customerId}`, customerId, token, expiresAt: new Date(Date.now() + 1000 * 60 * 30).toISOString(), refundHold: false };
}

export function markRefundHold(session: CheckoutSession): CheckoutSession {
  return { ...session, refundHold: true };
}

export function canUseCheckoutSession(session: CheckoutSession, now = new Date()): boolean {
  return new Date(session.expiresAt) > now;
}
