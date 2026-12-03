# SMS opt-in verification gate

This branch prepares a provider-disabled SMS authorization path. It does not enroll a number, issue a challenge, create a provider message, or enable a send.

## Current behavior

- `/#contact` still records optional SMS interest as `pending_verification`; its existing evidence and submission behavior are unchanged. The added link opens the dedicated `/sms-opt-in` route.
- `/sms-opt-in` shows the exact AmaduTown program, disclosure version, frequency, rates, STOP/HELP, purchase choice, sharing rule, privacy and SMS terms. Its unchecked choices and number field are disabled while verification is unavailable. No number is held in client state or submitted from this route.
- The server-side capture, challenge, confirmation and invalidation contracts require exact evidence, contact, number binding, program, disclosure and suppression matches. A YES response alone cannot verify a record. Every receipt remains `sendEligible: false`.
- The Telnyx 10DLC recipient projection requires current opt-in, phone control, number ownership, suppression and campaign evidence; an approved sender/profile and opt-in flow; STOP/HELP readiness; message version, idempotency and exact recipient Human approval. Provider execution and the final send gate remain closed.
- `/admin/outreach/sms-authorization` shows a safe empty state. `/admin/outreach/sms-authorization-qa` is a development-only synthetic projection of blockers and recovery actions without phone values.

## Migration and security

`20261202233945_sms_opt_in_verification_gate.sql` was created with `supabase migration new`. It creates private evidence, challenge, receipt and exact-recipient approval tables. Every table enables RLS, revokes default public/anonymous/authenticated grants, and grants only narrow service-role operations. Evidence and receipts are append-only. Challenge updates are limited to retry and consumption fields. The schema checks `send_eligible = false` and `provider_submission_enabled = false`. No public policy, public SECURITY DEFINER function, or provider credential is added.

The migration has **not** been applied to a local, staging or production database. A future integration must validate it against a local/staging database and provide a transactional trusted-proof and challenge-consumption path before it can support real verification. A production migration affecting consent and privacy requires explicit current authorization.

## Captain-ready self-review

- Changed scope: dedicated opt-in presentation, exact route link, pure verification and Telnyx readiness contracts, synthetic admin projection, analytics suppression on the privacy-sensitive routes, focused tests, and one unapplied migration.
- Privacy: synthetic UI labels contain no numbers, tokens or credentials. The private normalized number exists only in a server-side evidence contract and protected schema. Fingerprints use a caller-supplied HMAC key; no key is stored or printed. Public errors return typed blockers without the submitted number.
- Authorization: `/#contact` remains pending-only. Suppression takes precedence. Invalidated evidence is terminal. A matching challenge confirmation still has no send authority. There is no bulk approval or provider request path.
- Validation: 78 focused tests passed across the new contracts, route presentation, legacy contact consent and analytics boundaries; `npx tsc --noEmit` passed; `npm run lint` passed with existing unrelated warnings; `NODE_OPTIONS=--max-old-space-size=8192 npm run build` passed with existing unrelated warnings. The migration static security tests passed.
- Intentionally not tested: live contacts, provider accounts, challenge delivery, callback verification, remote migration, staging/production data, or an external send.

## Next protected gate

Do not activate Telnyx or apply this migration remotely as part of this PR. A later approval must bind the exact migration, trusted proof adapter, transactional replay protection, current 10DLC campaign and sender/profile evidence, STOP/HELP and suppression ingestion, credential scope, no-send canary, and exact per-recipient Human send gate. No approval of this review-only PR grants outreach authority.
