# SMS consent across current outreach — local review contract

This round prepares a **read-only** consent projection and a private invitation identity. It does not issue a link, change an outreach message, enroll a number, run verification, or authorize a send. The local synthetic review route is `/admin/outreach/sms-consent-qa`; it is unavailable outside development.

## Current reach-outs

`lib/sms-consent-outreach.ts` accepts only an explicit current Lead Pipeline plan or an exact `outreach_queue` record. It rejects completed, cancelled, opted-out, removed, test, invalid, duplicate, ambiguous-identity, and unrelated records. Queue records must be in a reviewable state; an email address, social profile, or phone value alone never enables an invitation channel. A complete-cohort reader in `lib/sms-consent-outreach-cohort.ts` requires an exact stable count, detects changed or duplicate identities, and refuses partial reads or cohorts above its bound. The existing paginated leads GET is not used because it can reconcile state.

The local projection displays verified/current, pending verification, not invited, expired, revoked, suppressed, identity or phone unresolved, and ineligible states. Unknown or stale suppression is ineligible. Even a verified/current projection has `smsSendEligible: false`; provider readiness and exact recipient Human approval remain separate.

## Exact binding and optional copy

The **unapplied** migration `20261203111940_sms_outreach_consent_invitation_binding.sql` drafts two private records:

1. `sms_opt_in_contact_bindings` maps existing opt-in evidence and its exact `contact_key` to `contact_submissions.id` and, when present, the matching `outreach_queue` row. A binding receipt must come from a future trusted server process; merely writing a contact key is not identity or phone-control proof.
2. `sms_consent_invitation_receipts` binds a non-enumerable, server-held token digest to one contact and one contact-plan or queue record, approved review channel, disclosure version, immutable message digest, original-message digest, rights-basis digest, suppression check, seven-day maximum expiry, revocation, and one-use redemption state. The table cannot grant SMS send or provider calls.

Both tables enable RLS, revoke public/anonymous/authenticated grants, and expose no client-visible token, phone, or service key. No issuer or redemption endpoint is included. A future server adapter must verify exact record ownership, current channel authority and suppression, use a cryptographically random token, store only its digest, perform atomic single-use redemption and revocation, and deliver only after separate per-recipient Human review. The current `/sms-opt-in` route remains provider-disabled and cannot redeem a link or capture a number.

`prepareConsentInvitation` checks identity, suppression freshness, channel authority, message and rights digests, recipient and record binding, disclosure, expiration, revocation, and replay. Its safe preview intentionally reports `invitationReady: false` even if a synthetic receipt matches. It never returns a token, raw phone, original message, provider control, or send authority. The original message is hashed for comparison and never rewritten.

## Bounded production-data preparation plan

1. Captain reviews the unapplied migration and validates it against a disposable local database, then staging. Audit foreign keys, RLS/grants, indexes, rollback, and existing receipt rows. Do not backfill a contact binding by email or phone matching.
2. A separate approved trusted binding adapter reconciles exact contact and outreach record identities with immutable receipts. Ambiguous matches remain blocked. Query the complete active cohort through a read-only, count-checked adapter; do not use the ordinary leads GET or export raw phone fields to the browser.
3. A separate approved invitation issuer and redemption path use server-only token digests, transactional single use, revocation, current suppression and channel checks. Keep `/sms-opt-in` verification disabled until its own trusted phone-control challenge is qualified. A consent invitation never becomes SMS authority.
4. After staging evidence and client-facing Human QA, request explicit current authorization for any production migration affecting consent or privacy. Provider activation, 10DLC spend, real invitation delivery, production contact writes, and SMS sends each retain separate gates.

## Validation and limits

Focused contract coverage tests current-record exclusions, all projected states, suppression precedence, full-cohort pagination, changed counts, cross-recipient and wrong-record rejection, expiry/revocation/replay, immutable copy, channel authority, redaction, zero provider calls, and zero sends/writes. The synthetic QA route demonstrates counts, filters, per-recipient status, blocker recovery, and the closed secure-link and final-send gates at desktop and mobile widths.

The current round **does not connect** the projection to production Lead Pipeline or Warm Outreach data. The private migration is not applied, no trusted recipient binding or suppression-clearance adapter exists, and the opt-in route cannot redeem an invitation. Those are explicit blockers before a live cohort can be described as complete or any invitation can be issued. No remote migration or production-data preparation was performed.
