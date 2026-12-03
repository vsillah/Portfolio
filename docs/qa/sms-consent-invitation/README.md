# SMS consent invitation — captain QA handoff

Branch: `codex/sms-consent-invitation-activation`. Commit: use the draft PR head SHA after push.

## Safe local runtime

From this exact worktree, start a fresh development server with nonfunctional build values and outbound automation disabled:

```bash
NEXT_PUBLIC_SUPABASE_URL=https://example.invalid \
NEXT_PUBLIC_SUPABASE_ANON_KEY=synthetic-dev-key \
SUPABASE_SERVICE_ROLE_KEY=synthetic-dev-key \
MOCK_N8N=true N8N_DISABLE_OUTBOUND=true \
npm run dev -- -p 3019
```

Open `/admin/outreach/sms-consent-qa?rev=<PR_HEAD_SHA>` in the integrated in-app browser. The synthetic fixture is local only; the new `/api/sms-consent-qa` route returns 404 in production and for non-local origins. The production database repository is not wired to any route. No Telnyx, email, n8n, or SMS provider is used.

## Operator and recipient path

1. At 1440, 768, and 390×844, inspect the top invitation control and the consent status filters. The card and chips must fit the content lane without clipping.
2. Click **Prepare one invitation**. Confirm Recipient A, reviewed email, unchanged original copy, and seven-day expiry. Confirm **Approve one invitation** is disabled until the exact-recipient checkbox is selected.
3. Select the checkbox and approve. Confirm one synthetic link appears and the status says no message was sent. Do not copy the token into the QA packet or video metadata.
4. Open the one-time recipient link. The recipient page should remove the fragment from browser history. Enter only the reserved synthetic number `+1 202 555 0123`, select both choices, and submit. Confirm the result is **pending verification**, with no phone-control proof or SMS authority.
5. Attempt to reopen the same link; replay must fail. For a separate invitation, test revocation before redemption. Check blocked states for missing link, unchecked choices, invalid number, and unavailable service.
6. Capture the exact operator and recipient path as a privacy-safe MP4. Keep the raw token and browser address bar out of the recording; show desktop and a 390×844 mobile pass. Verify the encoded file plays and is legible before Human QA.

## Boundaries and remaining gates

The migration is unapplied. The local synthetic repository is memory-only and resets with the server. It does not establish live recipient identity or suppression clearance. Before any production use, the captain must qualify the trusted current-record and suppression adapters, stage the migration, and obtain the separate production migration authorization. Provider activation, real invitation delivery, real contact writes, and SMS sends remain closed.
