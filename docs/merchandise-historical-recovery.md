# Historical merchandise recovery contract

This control is for merchandise orders created before fulfillment receipts existed (`fulfillment_contract_version = 0`). It records review and preparation decisions. It does not fulfill, charge, refund, cancel, confirm, transmit an address, notify, or call Printful.

## Evidence boundary

The paid classifications require an immutable `merchandise_recovery_evidence` receipt from a separately authorized, read-only provider reconciliation. This lane has no receipt producer and grants the application service role no INSERT on that table. A receipt must bind `portfolio-order-{id}`, a check time, an expiry no more than 24 hours later, a digest, a supplier, and one outcome:

- `no_match` permits only the paid, missing-provider, incomplete-address classification.
- `exactly_one_unconfirmed_draft` permits only draft-adoption preparation and carries a privacy-safe provider fingerprint.
- `not_checked` or `inconclusive` permits neither paid classification.

Missing, expired, newer, conflicting, or wrong-scope evidence blocks the case. A null local `orders.printful_order_id` is never evidence that no provider order exists. The contract repair permits an existing draft when a retained local Printful order ID matches the independently supplied `exactly_one_unconfirmed_draft` fingerprint and the local fulfillment status is unset or pending. The canonical fingerprint is the lowercase hexadecimal SHA-256 of UTF-8 `printful-order:v1:{id}`. A mismatched ID or progressed fulfillment status remains blocked, and the case cannot create or replace a provider draft.

The legacy-processing extension also permits a retained matching Printful ID with local `fulfillment_status = 'processing'`, but only with current independent evidence that the exact PaymentIntent was captured without a refund or dispute (`captured_no_refund_no_dispute`) and that no shipment exists (`shipment_outcome = 'none'`). The payment fingerprint uses the same `stripe-payment-intent:v1:{id}` format below. A local fulfillment job, tracking number or URL, another Portfolio order holding that Printful ID, absent or uncertain shipment evidence, or payment evidence that does not match the order blocks opening and preparation. Both functions recheck the order and receipt; neither contacts a provider or changes the order.

For unpaid cases, the local order must be `pending` or `failed` and have no provider order ID. An order without a PaymentIntent still uses local order state alone. If it retains a PaymentIntent, an independently supplied, current receipt must report `no_match` for the provider and `incomplete_no_charge` for that exact intent. Its payment fingerprint is lowercase hexadecimal SHA-256 of UTF-8 `stripe-payment-intent:v1:{id}`. Charged, inconclusive, absent, expired, or mismatched payment evidence blocks the case. Presence of a PaymentIntent never proves capture. No case can open if a fulfillment job already exists. Opening and preparation recheck the current order in a database transaction.

## Persistence and access

The evidence, case, and state-event tables are append-only. A unique order ID allows one case per order; a unique provider fingerprint prevents one draft being adopted across cases; an idempotency key makes retries safe. Admin API authorization precedes service-role access. Anonymous and authenticated database roles have no grants on the new tables or functions. The API returns masked payment and provider evidence, never raw payment intent or provider data.

The legacy-processing migration remains unapplied in this development lane until the separate migration gate. The future reconciliation producer, any address collection, qualification receipt, shipping quote, draft confirmation, checkout cleanup, and provider action each require their own design and authorization. The rollback owner in the case is an accountable person, not an automated rollback action.
