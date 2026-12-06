# Historical merchandise recovery visual evidence

Source commit: `890cc9c88` on `codex/merchandise-historical-recovery`.

Local review route: `http://127.0.0.1:4173/admin/content/merchandise/historical-review?historicalQa=synthetic&rev=890cc9c88`. This development-only route uses synthetic cases and does not load order or customer data. The QA script aborts and fails on every non-local request. Both runs completed with zero non-local requests.

- `desktop.mp4`: 1280 × 800 H.264, 8.24 seconds.
- `mobile-390x844.mp4`: 390 × 844 H.264, 5.12 seconds.
- The PNGs show the initial state at each viewport.

Both videos show the three typed cases, the address plan, exact-draft adoption preparation, stale-checkout cleanup recommendation, and disabled provider action. The script verified no horizontal overflow before and after the actions. `ffprobe` confirmed H.264 and exact dimensions; a full FFmpeg decode passed. No Printful, Stripe, Supabase, payment, address, notification, or other external request was made during capture. No migration was applied.

Reproduce from this worktree with an inert local server on `127.0.0.1:4173`:

```bash
REVIEW_REVISION=890cc9c88 REVIEW_BASE=http://127.0.0.1:4173 node scripts/qa/merchandise-historical-recovery.mjs
```

The script creates WebM intermediates; remove those after verifying the MP4s. Keep only the intended PNG and MP4 review artifacts.
