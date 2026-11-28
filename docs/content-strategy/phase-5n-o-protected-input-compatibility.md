# Phase 5N-O: protected input compatibility, review only

This phase extends the local, synthetic Phase 5N-N diagnostic. It remains `Unscored`, inactive, and outside source admission. No private LinkedIn workbook, provenance packet, live analytics, production data, provider, or external service was used to build or test it.

## Header row contract

The version 2 schema descriptor adds `header_row_1based`, an integer from 1 through 100. The caller supplies the canonical SHA-256 of the complete descriptor, so changing the selector requires a new expected schema hash. The named sheet must be unique. Rows before the selected header must exist at consecutive 1-based row positions and contain structurally valid, nonempty cell sets. Their values are never decoded, interpreted, returned, logged, or included in the result fingerprint. Only the selected header and following table rows are decoded. Missing, duplicate, shifted, or changed headers, missing prefix rows, malformed prefix structure, and row-position drift produce typed exclusions.

## Activity binding contract

The version 2 map preserves exact `export_url`, `first_party_url`, and canonical `entity_urn` fields and adds nullable `activity_url` and `attestation_sha256`. Canonical URL entries use null for both new fields. An activity entry requires an exact activity URL, a distinct first-party URL that parses to the declared canonical `ugcPost` or `share` URN, and a separately supplied attestation packet. The packet has a version, a nonempty provenance version, and exact export URL, activity URL, and canonical URN entries. Its raw SHA-256 must match both the caller's expected attestation hash and the map entry. No activity number is converted, parsed into an entity, or guessed. A same-URL match succeeds only with the separately bound packet. Each export URL and entity identity must be unique; unused or conflicting attestations invalidate the candidate.

The workbook, map, schema descriptor, and optional attestation packet must each match their caller-supplied hash before an activity candidate can match. The packet is an explicit claim supplied by the caller, not independent proof of LinkedIn ownership or metric authority. Any eventual real use still requires separate owner, rights, source-policy, observation-time, retention, and provenance decisions.

## Locked output and validation

The diagnostic returns only aggregate counts, typed exclusions, Boolean invariants, and a deterministic fingerprint of those safe aggregates. It writes no file or database record and uses no network. `metric_observation_authoritative` remains `false`. Scoring, receipts, linkage, notifications, provider actions, production writes, and all other external actions remain disabled. The CLI accepts an optional explicit `--attestation` path paired with `--expected-attestation-sha256`; activity entries fail closed without both. Paths, URLs, URNs, row values, post copy, metrics, and exception text are absent from output.

Focused validation: `python3 -B -m unittest scripts/research/test_linkedin_protected_identity_reconciliation.py`. The invented fixtures cover valid offsets, prefix drift, out-of-range selectors, ambiguous headers and sheets, exact activity attestations, identity inference rejection, duplicates, conflicts, all four hash boundaries, redaction, deterministic fingerprints, zero persistence, and zero network. The next gate is Integration Captain review of the draft PR. This phase does not authorize execution against private inputs.
