# Payments Refund Hold Fixture

Sanitized subset derived from the user's local `orbit-review-compass/sample-payments-api` sample. This is a seeded benchmark defect, not an upstream bug. The refund webhook marks a session with `refundHold`, but session reuse ignores that state.
