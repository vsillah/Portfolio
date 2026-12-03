# SMS consent real-contact issuer review packet

This branch is a code and synthetic-fixture review. The draft migration is **unapplied**. No real contact was read, changed, invited, contacted, or sent a message.

## Canonical disposition to record at a separate approved data gate

The intended canonical `outreach_queue` record is `bcfbe899-4dae-4f57-bacc-3b81e86abaa4` for Kyle Peterson's Option 6. The following records remain historical `superseded` variants, with their existing bodies and timestamps untouched:

- `9bfef705-f059-4b1c-9046-b69db8515aba`
- `7709d5f9-4d92-4693-b5ac-bbd2b628da69`
- `0a2d28df-40e9-4377-be02-24568395a2ef`
- `73fe50ba-c0ee-4ced-a7c2-e68ff5781895`
- `229b6092-45bc-4cfb-ba75-f2c3e7edb6b3`

The rollback owner is Vambah Sillah. `manual_social` is the optional SMS-permission invitation-review channel. The new `sms_outreach_dispositions` table carries these meanings; `outreach_queue.status` remains a delivery lifecycle field. One canonical row per contact is enforced by a partial unique index, and historical rows must point to a canonical row for the same contact.

## Issuance boundary

The admin-only POST route accepts only `approvalId` and `idempotencyKey`. It loads the approval, contact, exact queue row, canonical disposition, duplicate-identity check, and suppression state server-side. The approval binds the admin, recipient identity, message hash, original queue-body hash, rights digest, suppression receipt digest and time, channel, expiry, and revocation state. A private database function claims the approval and inserts the invitation in one transaction. A replay cannot reveal the token again. The response contains a one-time URL fragment; the database stores only its SHA-256 digest. Responses use `no-store` and `no-referrer` headers.

The route also requires `SMS_CONSENT_REAL_ISSUER_ENABLED=true`. This branch does not set that variable in any environment. The public `/sms-opt-in` page does not yet redeem real invitation fragments, so activation and real issuance remain blocked until a separately reviewed recipient flow is verified end to end.

The database contract defaults to no approvals and grants the service role read access plus a narrow claim update. A separate reviewed operator action would be required to populate real dispositions and immutable approval receipts. This branch provides no approval creation route or live sending path. `send_eligible=false` and `provider_calls_enabled=false` remain enforced on every invitation row.

## Before any real issuance

Confirm the six queue IDs and their common contact binding in a privileged, read-only review. Confirm the canonical message body, recipient identity, rights basis, fresh suppression receipt, and manual-social authority. Apply and validate the migration through the captain's staging and production gates. Complete and verify real recipient redemption before enabling the issuer. Populate the disposition and approval rows through a separately reviewed action, with one approval per invitation. Recheck the exact contact immediately before issuance. Any mismatch remains blocked; no automatic retry, send, provider call, schedule, or notification is authorized.
