# Merchandise address qualification review

Code commit: `8d1b6eae43ad5e0984668105f2c037bb84d35a92` (draft PR #1398).

The desktop and 390×844 MP4s show the admin review route progressing through pending, explicit evidence attestation, approval, and revocation. The address, user, cart, evidence reference, and API responses are synthetic. Playwright intercepted the review endpoints; no USPS, Stripe, Printful, Supabase, or customer-data request was made for these recordings.

This is a UI walkthrough, not database or payment-path proof. The migration was not applied, the dedicated HMAC secret was not configured, and no chargeable operation was exercised. Human QA remains pending until captain review and the exact commit-bound browser handoff are accepted.

- `desktop.mp4`: 1280×800 H.264 walkthrough
- `mobile-390x844.mp4`: 390×844 H.264 walkthrough
- Matching PNGs: final revoked state at each width
- Hash-named WebM files: unedited capture sources for the MP4 conversions
