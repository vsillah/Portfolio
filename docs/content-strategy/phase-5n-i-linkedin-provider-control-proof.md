# Phase 5N-I: synthetic provider-control proof

**Decision: review-only synthetic candidate. No live provider selected or configured.** This proof evaluates the Phase 5N-E isolation and lifecycle contract, 5N-F selection hold, 5N-G complete-lineage drill categories, and 5N-H owner policy using invented records in memory. It models an isolated encrypted object boundary and separate private metadata and append-only audit planes; it does not establish that any provider actually enforces encryption, identity, residency, erasure, backup, or cost controls. All evidence remains `Unscored`.

The conditional owner export and schema identifiers are SHA-256 `235d0302a761205ed835a8c7e05502024690823d6d9358c8af48b31da035a79c` and `4f49c84ac68a2a76507c32a7ad846d64e2e539106cda56e2eab9fb749abfcbe8`. They identify a possible later private review only. This phase never reads or copies that source.

## Synthetic boundary and result

The [pure evaluator](../../scripts/research/linkedin_provider_control_proof.py) uses Phase 5N-G's exact cost and lineage categories. The fixture uses only invented source hashes, object identities, proofs, times, and costs. It checks the five exact 5N-H logical identities: `owner:vambah-sillah`, `reviewer:portfolio-integration-captain`, `service:portfolio-linkedin-private-evidence`, `verifier:portfolio-audit`, and `verifier:portfolio-deletion`. Role collision fails. Object, metadata, audit, log, inventory and backup planes must each say `us-east-1`; replication, cross-region copy and failover must be off. No grant or credential is issued.

The workload gate fixes one export, at most 25 MB raw, 100 MB total, 50,000 operations, one restore/deletion drill, and a 30-day maximum horizon with no automatic renewal. All 5N-G cost categories plus taxes and fees must have finite nonnegative invented entries; the fixture totals **US$6.00**, solely as arithmetic. A hard enforced, non-recurring total must be **below US$9.99**. This is not a quote, rate verification, purchase, or spending authorization. Any real estimate needs current region-bound rates, labor, taxes, contingency and a provider-enforceable stop before a live proof can be proposed.

Refresh requires a distinct immutable 64-character source hash and immediate invalidation of old lineage; the result is always `Unscored`. Exact export observation time and platform-rights authority are mandatory inputs to a *synthetic* passing case. Both remain absent for the real export, so real admission fails closed. The model rejects missing time, rights, hash drift, or an elapsed 30-day observation ceiling.

Deletion is checked against an exact invented inventory spanning raw, derivative, object version, cache, index, replica, inventory, metadata and backup. Original, deleted, restored and tombstone identities must match with no duplicate or extra copy. Each copy needs a unique first-deletion proof timestamped between the owner deletion trigger and its 24-hour deadline, no later than independent aggregate verification. Backup erasure must fit both 30 days after the trigger and the source's observation-based ceiling. A restore occurs after initial verification; each restored tombstone needs a distinct re-deletion proof timestamped between restore and its 24-hour deadline, no later than fresh independent verification. Proof references cannot repeat across copies or phases. The proof rejects stale verification, residual or ambiguous copies, missing/duplicate tombstones, backup conflict and hash drift. Independent deletion-verifier cleanup must enumerate every mutable synthetic run artifact exactly and carry a timestamp at or after restore verification. The five ordered, non-secret audit events bind admission, immediate refresh invalidation, deletion, restore re-deletion and cleanup to the corresponding lifecycle times. The fixture represents immutable audit lineage; no real immutable journal is created.

Every write, scoring, receipt, packet linkage, notification and external-action flag must be explicitly false. A passing result is `synthetic_proof_candidate`, with no provider, receipt or actionable authority. A failing result is `deferred` and stays `Unscored`.

## Review-only rollback and cleanup receipt format

A later authorized drill would need a **private, non-executing review record** shaped like this. The current test uses invented labels only; this template is not a claim of real deletion.

| Field | Required evidence |
| --- | --- |
| Scope | Exact source/version/hash, account and purpose binding, observation time, trigger and deadline; private references only |
| Stop | Stop actor/time, revoked grant inventory, read and derivation block time, immediate `Unscored` transition |
| Lineage | Expected and observed identity/version sets across all nine copy kinds; zero unknown copies |
| Deletion | Unique per-copy tombstone and erasure proof reference and timestamp within 24 hours, aggregate verification time, independent deletion verifier |
| Backup | Snapshot inventory, restore block, erasure/expiry proof, no renewal, outer 30-day deadline and any shorter source/platform limit |
| Restore | Exact restored-lineage and tombstone cardinality, fresh unique per-copy re-deletion proof and timestamp, independent verification within 24 hours |
| Cleanup | Every mutable artifact identity, zero remaining, independent verifier and verification time after restore verification |
| Audit | Five ordered non-secret events bound to lifecycle times, proof references and separately approved retention rule |
| Outcome | `deferred` until no unresolved copy, drift, stale proof, rights or cost question remains; no downstream actions |

On failure, stop reads and derivation, invalidate the lineage, remain `Unscored`, and reconcile again under a new authorized review. Do not reuse a pre-restore proof to close a restore. A delete API acknowledgement or 404 is not independent zero-copy evidence.

## Limits and validation

`python3 -m unittest scripts/research/test_linkedin_provider_control_proof.py` exercises a passing invented case and failures for role collision, region drift, replication, bounds, cost, missing observation and rights, hash drift, deletion ambiguity, backup conflict, per-copy early/stale/duplicate proof, restore re-deletion, deletion-before-refresh, audit-time mismatch, cleanup-before-restore and every forbidden flag. The test checks imports and runs the evaluator while filesystem, socket and SQLite entry points are blocked. This proves the exercised path is deterministic and has no I/O; it does not prove live provider behavior.

Still unproved: LinkedIn platform permission and field-level rights, the exact export observation receipt, private source ownership, live encryption and IAM configuration, residency, provider cost cap, backup erasure, and real deletion/restore behavior. No source-policy receipt, production write, scoring, packet linkage, Release Calendar change, notification, deployment, upload, scheduling, publishing or provider contact is authorized. Next gate is Integration Captain review of the draft PR. A later live proof needs a separate exact owner decision and its own rights, privacy, cost and provider controls review.
