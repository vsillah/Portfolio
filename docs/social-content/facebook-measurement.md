# Facebook redacted measurement acquisition

The offline API is `qualifyFacebookAcquisition(input, approvedPacketDigest)`. It accepts already-normalized, redacted Facebook image observations and baselines only; raw responses and exports are rejected at any nesting level.

`approvedPacketDigest` must be supplied separately from the input and must equal `facebookAcquisitionPacketSha256({ candidate, comparables, baselines, coverage, public_signal })`. The packet digest covers normalized observations, trusted provenance, baselines, exact account and official post binding, current policy and coverage receipt, and the public-signal input. It excludes the evaluation clock and redacted count snapshots. Missing or mismatched digests remain `Unscored`.

The result exposes aggregate counts, typed blocker counts, validator status/score/outlier verdict, receipt hash, and public-signal validity. It never returns record IDs, URLs, raw values, raw responses, or private identifiers. Redacted count snapshots reconcile retained, structurally eligible, and zero-metric counts; they never qualify a cohort, and any mismatch blocks the result.

The minimum is one candidate plus five matched comparables. Exact Facebook Page ownership, canonical post URLs, image format, seven-day windows, measured audiences, positive denominators, current policy, baseline timing, duplicate identity, rights/privacy, and public-signal coverage are required. A validator score below the existing outlier threshold remains `Unscored`.

There is intentionally no generic stdin CLI: accepting a serialized digest beside the serialized data would create a self-attestation path. Use the pure function from an owner-controlled protected harness that supplies the independently approved packet digest.
