import { beforeEach, describe, expect, it } from "vitest";
import { canUseCheckoutSession, createCheckoutSession } from "../src/auth/session";
import { resetIdempotencyStateForTests } from "../src/webhooks/idempotency";
import { handleRefundWebhook } from "../src/webhooks/refunds";

describe("refund webhook", () => {
  beforeEach(() => resetIdempotencyStateForTests());
  it("holds the checkout session after a refund and stays idempotent", () => {
    const session = createCheckoutSession("customer_123", "checkout_token");
    const afterRefund = handleRefundWebhook({ id: "evt_refund_1", checkoutSessionId: session.id, reason: "customer_request" }, session);
    expect(canUseCheckoutSession(afterRefund, new Date())).toBe(false);
    const replayed = handleRefundWebhook({ id: "evt_refund_1", checkoutSessionId: session.id, reason: "customer_request" }, afterRefund);
    expect(replayed).toBe(afterRefund);
  });
});
