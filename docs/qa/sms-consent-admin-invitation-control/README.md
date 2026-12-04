# SMS permission invitation control QA

Synthetic development route: `/admin/outreach/sms-invitation-control-qa`.

The desktop (1440×900) and mobile (390×844) MP4s show an invalid approval, exact read-only review, confirmation, one-time link display, and link clearing. Both recordings were produced with `npx tsx scripts/qa/sms-consent-admin-invitation-control.ts` while the local issuer and outbound n8n flags were false. The script blocks and fails on every API or external request and verifies no horizontal overflow and playable MP4 output. Screenshots accompany the recordings for still review.

This fixture uses only synthetic IDs and text. It does not exercise the live database, create an approval, issue a real invitation, call a provider, or send a message. The production control remains behind the existing issuer activation flag and server-side approval checks.
