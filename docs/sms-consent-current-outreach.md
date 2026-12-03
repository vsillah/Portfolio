# SMS consent across current outreach — local review contract

The current branch extends the read-only consent projection with a **local synthetic invitation exercise**. The operator route is `/admin/outreach/sms-consent-qa`; the recipient exercise is `/sms-opt-in?qa=1`. Both are unavailable outside development. No route connects to real contacts, provider delivery, or SMS sending.

## Current reach-outs

`lib/sms-consent-outreach.ts` accepts only an explicit current Lead Pipeline plan or an exact `outreach_queue` record. It rejects completed, cancelled, opted-out, removed, test, invalid, duplicate, ambiguous-identity, and unrelated records. Queue records must be in a reviewable state; an email address, social profile, or phone value alone never enables an invitation channel. A complete-cohort reader in `lib/sms-consent-outreach-cohort.ts` requires an exact stable count, detects changed or duplicate identities, and refuses partial reads or cohorts above its bound. The existing paginated leads GET is not used because it can reconcile state.

The local projection displays verified/current, pending verification, not invited, expired, revoked, suppressed, identity or phone unresolved, and ineligible states. Unknown or stale suppression is ineligible. Even a verified/current projection has `smsSendEligible: false`; provider readiness and exact recipient Human approval remain separate.

## Exact binding and optional copy

The **unapplied** migration `20261203111940_sms_outreach_consent_invitation_binding.sql` drafts two private records:

1. `sms_opt_in_contact_bindings` maps existing opt-in evidence and its exact `contact_key` to `contact_submissions.id` and, when present, the matching `outreach_queue` row. A binding receipt must come from a future trusted server process; merely writing a contact key is not identity or phone-control proof.
2. `sms_consent_invitation_receipts` binds a non-enumerable, server-held token digest to one contact and one contact-plan or queue record, approved review channel, disclosure version, immutable message digest, original-message digest, rights-basis digest, suppression check, seven-day maximum expiry, revocation, and one-use redemption state. The table cannot grant SMS send or provider calls.

Both tables enable RLS and revoke public/anonymous/authenticated grants. Migration `20261203163126_sms_consent_invitation_activation.sql` adds a fresh server-generated `contact_key`, unique idempotency key, approval fields, exact evidence/invitation/contact foreign key, queue match trigger, and narrow service-role lifecycle update grants. The merged migration is unchanged. One private invoker function conditionally claims the unexpired, issued invitation and inserts evidence plus the exact contact binding in the same transaction. Any insert failure rolls back the claim; replay cannot add another evidence row. The local exercise uses an isolated in-memory synthetic adapter. The production adapter is not exposed by a route.

The local operator explicitly prepares one recipient, checks the exact recipient approval, then receives a one-time fragment URL. The raw token exists only in that URL and one POST request; the recipient page removes the fragment from browser history before submission. Only its SHA-256 digest is stored. The local recipient may select the disclosure and attest phone control, but redemption creates **pending evidence**, not phone-control proof. The challenge adapter throws on delivery, and every output keeps SMS send authority false. The public `/sms-opt-in` page without the local QA query remains provider-disabled.

`prepareConsentInvitation` checks identity, suppression freshness, channel authority, message and rights digests, recipient and record binding, disclosure, expiration, revocation, and replay. Its safe cohort preview remains read-only. The activation service repeats those gates on issue and redemption, derives contact and queue IDs from the private receipt, and refuses client-supplied identities. The original message is hashed for comparison and never rewritten.

## Bounded production-data preparation plan

1. Captain reviews the unapplied migration and validates it against a disposable local database, then staging. Audit foreign keys, RLS/grants, indexes, rollback, and existing receipt rows. Do not backfill a contact binding by email or phone matching.
2. A separate approved trusted binding adapter reconciles exact contact and outreach record identities with immutable receipts. Ambiguous matches remain blocked. Query the complete active cohort through a read-only, count-checked adapter; do not use the ordinary leads GET or export raw phone fields to the browser.
3. Review the new migration and qualify a trusted live suppression/record adapter before any real invitation route is enabled. The local synthetic route is an interaction fixture only. Its in-memory receipts are not durable evidence. Keep `/sms-opt-in` phone-control verification disabled until its own trusted challenge is qualified. A consent invitation never becomes SMS authority.
4. After staging evidence and client-facing Human QA, request explicit current authorization for any production migration affecting consent or privacy. Provider activation, 10DLC spend, real invitation delivery, production contact writes, and SMS sends each retain separate gates.

## Validation and limits

Focused contract coverage tests current-record exclusions, all projected states, suppression precedence, full-cohort pagination, changed counts, cross-recipient and wrong-record rejection, expiry/revocation/replay, immutable copy, channel authority, redaction, zero provider calls, and zero sends/writes. The synthetic QA route demonstrates counts, filters, per-recipient status, blocker recovery, and the closed secure-link and final-send gates at desktop and mobile widths.

The current branch **does not connect** the projection to production Lead Pipeline or Warm Outreach data. The private migrations are not applied, no production suppression-clearance adapter is qualified, and no real invitation route is exposed. The local recipient exercise uses only a synthetic fixture. No remote migration or production-data preparation was performed.
