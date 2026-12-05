# Merchandise address qualification review

Code commit: `8583e9bdd16dfaa5dff455e47a09fc10c2453dc5` (draft PR #1398). Captain Review and both Vercel contexts passed at this commit.

The desktop and 390×844 MP4s show the admin review route progressing through pending, explicit evidence attestation, approval, and revocation. The address, user, cart, evidence reference, session, and API responses are synthetic. Playwright allowed localhost traffic only and intercepted the review endpoints; no USPS, Stripe, Printful, production Supabase, or customer-data request was made for these recordings.

This is a UI walkthrough. The server-authoritative charge, current provider-rate requirement, tampering blocks, and existing-intent checks are covered by the 74 focused synthetic tests cited in the PR. The migration was not applied, the dedicated HMAC secret was not configured, and no chargeable live workflow was exercised.

- `desktop.mp4`: 1280×800 H.264 walkthrough
- `mobile-390x844.mp4`: 390×844 H.264 walkthrough
- Matching PNGs: final revoked state at each width
- Desktop MP4 SHA-256: `64d184e43932ecde1579c026c44caecc8be4a215b62565ccf671522f31311e6b`
- Mobile MP4 SHA-256: `9a09a76a703962716c74cdaa310611f5f4dcb0316f155b49e418e201ede8ac81`
- Both MP4s passed FFmpeg decoding; pending, approved, and revoked frames were inspected for legibility.
- New unedited WebM capture sources: `3950690a7e54461b268218fe0968649d.webm` (desktop) and `0229fe9f9dce37cea4840af7ec41d863.webm` (mobile). Earlier WebM files are retained as historical captures.
