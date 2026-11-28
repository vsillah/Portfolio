# Phase 5N-D: staged synthetic shadow replay

**Review only · Unscored throughout · no policy or production action.** This replay calls the merged Phase 5N-C pure diagnostics with invented inputs held in memory. Calibration and holdout each contain six distinct already-published synthetic image posts and never share a post. The unpublished “Signals. Alignment. Momentum.” target is only an exact synthetic content-version and separate structural-pattern binding; it has no post identity, observation, age, rank, or score. Every scenario uses T0, T0+7, and T0+14 unless the scenario deliberately tests changed cadence.

All maturity, age-band, sample-size, top-k, tau, reversal, displacement, and holdout-generalization values are **unapproved candidates**. The permissive, strict, and alternate settings are sensitivity probes. Test-only authority booleans do not issue a source policy, rights grant, metric-equivalence approval, or receipt.

## Replay outcomes

Each row was replayed twice and the full aggregate JSON was byte identical. `Pass` below means only that invented inputs passed the selected candidate rules; the diagnostic status remains `Unscored`. `Closed` means diagnostics for both cohorts were withheld and only redacted reasons returned. No partial cohort was substituted or repaired.

| Scenario | Observed outcome |
| --- | --- |
| Stable ranks | Pass; calibration and holdout each have zero reversals, tau-b 1, top-three overlap 3, and zero displacement. |
| One inversion | Pass under permissive candidate; calibration has one reversal, tau-b 13/15, maximum displacement 1, median 0; holdout stays stable. |
| Multiple inversions in holdout | Pass under permissive candidate; holdout has 15 reversals, tau-b −1, top-three overlap 0, maximum displacement 5, median 3; calibration stays stable. |
| Ties | Pass under permissive candidate; calibration has one tied pair, average-rank maximum displacement 1/2, median 0. |
| Top-k movement and displacement | Pass under permissive candidate; calibration top-three overlap falls to 2, with maximum displacement 1 and median 0. |
| Age-band exit | Closed: finite-band boundary exit. |
| Immature row | Closed: immature or outside band at T0. |
| Missing impressions | Closed: missing denominator; absent value was not converted to zero. |
| Missing numerator | Closed: missing numerator; absent value was not converted to zero. |
| Removed post | Closed: missing historical observation. |
| Duplicate observation | Closed: duplicate or unknown observation. |
| Unknown observation | Closed: duplicate or unknown observation. |
| Account drift | Closed: cohort binding and observation identity drift. |
| Identity drift | Closed: observation identity drift. |
| Format drift | Closed: cohort binding and observation identity drift. |
| Topic drift | Closed: cohort binding and observation identity drift. |
| Promise drift | Closed: cohort binding and observation identity drift. |
| Pattern drift | Closed: cohort binding and observation identity drift. |
| Schema drift | Closed: source or schema drift. |
| Source drift | Closed: source or schema drift. |
| Metric-definition drift | Closed: changed or missing metric definition. |
| Changed cadence | Closed: observation cadence changed; no seven-day window was inferred. |
| Calibration-holdout overlap | Closed: cohorts overlap. |
| Authority absent | Closed: owning source-policy authority absent. |
| Conflicting decisions | Closed: conflicting policy decisions. |
| Strict candidate threshold | Closed: the one-inversion calibration violates the strict candidate rank rule. |
| Alternate candidate threshold | Pass: the same one-inversion calibration passes another unapproved candidate rule set. |
| Holdout threshold disagreement | Closed: multiple holdout inversions violate the strict candidate generalization rule, with no calibration substitution. |
| Target entered cohort | Closed: unpublished target entered historical cohort. |
| Unpublished historical post | Closed: historical post is not already published. |

**Unsupported-change rate:** 22 of 22 injected unsupported input changes were rejected, or 100% in this invented test matrix. Across all 30 scenarios, 24 were closed and six passed only their candidate rules. The two additional closures are threshold-sensitivity failures. The strict and alternate one-inversion outcomes disagree, and permissive rules even admit a fully reversed holdout. This is a demonstration of unapproved-rule sensitivity, not evidence that any threshold is fit for use.

## Isolation and unresolved gates

The replay and diagnostic modules import only Python standard-library utilities and each other. Static checks reject other imports and I/O or action calls. Dynamic tests block filesystem access, database connection, and network socket creation while replaying. The returned schema has no score, receipt, packet link, persistence, calendar, notification, or execution field. The aggregate output excludes fixture identifiers, raw observations, raw metric fields, source versions, source-like paths, and the target binding. No filesystem or database write, provider access, external execution, packet link, scoring activation, calendar mutation, or notification is performed.

This fixture does not prove real-post rank stability, predictive validity, account or entity ownership, privacy or reuse rights, metric equivalence, source/schema authority, appropriate maturity or finite age bands, useful top-k or rank thresholds, holdout generalization, retention, deletion, or rollback. The owner-export, lifetime-cohort, exact-publication-timestamp, and complete first-seven-day contracts remain unchanged. No production integration path is introduced.

**Next gate:** Integration Captain review of this synthetic-only draft PR. Any move toward authorized observations or policy requires the separate source, rights, metric, identity, threshold, privacy, and integration decisions recorded in Phase 5N-C. No migration, environment change, staging database use, deployment, or Human QA belongs to this phase.
