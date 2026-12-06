# Historical merchandise recovery contract

This control is for merchandise orders created before fulfillment receipts existed (`fulfillment_contract_version = 0`). It records review and preparation decisions. It does not fulfill, charge, refund, cancel, confirm, transmit an address, notify, or call Printful.

## Evidence boundary

The paid classifications require an immutable `merchandise_recovery_evidence` receipt from a separately authorized, read-only provider reconciliation. This lane has no receipt producer and grants the application service role no INSERT on that table. A receipt must bind `portfolio-order-{id}`, a check time, an expiry no more than 24 hours later, a digest, a supplier, and one outcome:

- `no_match` permits only the paid, missing-provider, incomplete-address classification.
- `exactly_one_unconfirmed_draft` permits only draft-adoption preparation and carries a privacy-safe provider fingerprint.
- `not_checked` or `inconclusive` permits neither paid classification.

Missing, expired, newer, conflicting, or wrong-scope evidence blocks the case. A null local `orders.printful_order_id` is never evidence that no provider order exists. A local provider order ID blocks these historical case paths until separately reconciled.

For unpaid cases, the local order must be `pending` or `failed`, have no payment intent and no provider order ID. An uncertain payment intent blocks the classification. No case can open if a fulfillment job already exists. Opening and preparation recheck the current order in a database transaction.

## Persistence and access

The evidence, case, and state-event tables are append-only. A unique order ID allows one case per order; a unique provider fingerprint prevents one draft being adopted across cases; an idempotency key makes retries safe. Admin API authorization precedes service-role access. Anonymous and authenticated database roles have no grants on the new tables or functions. The API returns masked payment and provider evidence, never raw payment intent or provider data.

The migration remains unapplied until the separate migration gate. The future reconciliation producer, any address collection, qualification receipt, shipping quote, draft confirmation, checkout cleanup, and provider action each require their own design and authorization. The rollback owner in the case is an accountable person, not an automated rollback action.
