# Phase 5N-E: private evidence-store design

**Review only. No provider selected, configured, queried, or activated.** The companion pure Python model uses invented identifiers and memory only. It is a contract probe, not a store implementation or an issued source policy. All outputs remain `Unscored`. The existing owner-export, lifetime-cohort, repeat-observation, exact-publication-timestamp, complete first-seven-day, privacy, rights, Human QA, scoring, production-write, and external-action gates remain in force.

## Threat model and classification

The protected material would include owner-authorized source objects, source metadata, derived observations, lineage, audit decisions, and backups. Source bytes and directly identifying metadata are **private restricted**. Derivatives remain private restricted unless a separate owner decision explicitly classifies a particular aggregate for a particular use. Hashes, account bindings, observation times, and provenance can reveal identity or activity when joined, so they belong inside the private boundary. Secret provider identifiers, credentials, and encryption keys are **secrets** and must never enter fixtures, audit labels, logs, errors, reports, or repository artifacts. Synthetic test labels are **test data**, not substitute authority.

Threats include cross-account or public read, a service gaining reviewer or owner rights, source substitution, derivative lineage drift, stale observation reuse, accidental backup resurrection, deletion claims based only on a request, mutable run artifacts being mistaken for immutable decisions, and raw data leaking through errors or PR evidence. The design denies use when any required capability or authority is unknown; it cannot prove a provider has those capabilities.

## Capability and access contract

A later candidate must demonstrate encryption at rest for source objects, derivatives, metadata, and backups, plus encryption in transport. Key custody, rotation, revocation, backup key handling, and access logging need separate verification. No claim is made about an unselected provider. Public URLs, client credentials, shared buckets without enforceable isolation, and implicit service access are excluded.

| Role | Allowed boundary | Explicitly denied |
| --- | --- | --- |
| Owner | Time-limited admission, refresh, supersession, deletion direction, restore review | Unbounded or implicit access |
| Reviewer | Time-limited private metadata inspection for authorized purpose | Raw source by default, mutation, service execution |
| Isolated service | Time-limited derivation and disposable run-artifact cleanup, only from an admitted exact source | Owner decisions, public access, deletion proof |
| Independent audit verifier | Time-limited audit inspection, deletion and cleanup verification | Source mutation, derivation, owner direction |
| Client or public | None | All source, derivative, metadata, backup, and audit access |

Every grant must bind actor, purpose, exact scope, issued time, expiry, and revocation. Deny by default and expire on or before the relevant source policy. The model tests role and time boundaries but does not issue real grants.

## Source, derivative, and lifecycle contract

Each source must bind an exact version and SHA-256, provenance, observation time, verified owner and account, approved purpose and exclusions, privacy and rights decisions, issued source-policy identity and expiry, and a delete-or-refresh deadline. A derivative has its own version and hash plus exact parent identity, version, and hash; its owner, account, purpose, exclusions, privacy, rights, and policy cannot drift. Derivative expiry cannot exceed source expiry. Raw source and derivative objects occupy separate private namespaces with separate access rules. A source cannot be silently overwritten; a fresh owner export is a new object and authority decision.

Admission requires independently established owner, policy, privacy, rights, retention, account, purpose, and exclusion authority. A policy-shaped input to the synthetic model merely exercises a branch and never issues approval. Refresh, supersession, staleness, source drift, and owner-directed deletion invalidate the source and all descendants immediately and deterministically return the state to `Unscored`. No old version can become current through a restore. Observation, schema, metric definition, account, entity, rights, or policy drift requires a fresh review before use. Exact publication timestamps and complete first-seven-day evidence cannot be inferred from a day-precision owner export or lifetime values.

The **inactive Portfolio governance ceiling** is at most 30 days to delete or refresh after admission under a later approved policy. It is neither LinkedIn policy nor an active retention authorization. A future owner decision must set the concrete shorter deadline if needed. Unverifiable deletion, a backup-retention conflict, rights uncertainty, or inability to enforce the deadline blocks persistence.

## Audit, deletion, backup, and rollback

Decision evidence is append-only: admission, derivation, invalidation, deletion verification, and restore re-deletion events carry a sequence, exact synthetic subject/version, time, and non-secret proof reference. A real design must make event identity and provenance immutable and independently verifiable. Mutable run artifacts live separately and may be wiped without deleting the immutable audit evidence needed to explain a decision. The test's independent verifier fails while any run artifact remains and confirms zero after cleanup while the audit sequence stays unchanged.

Owner-directed deletion must cover source, every derivative, indexes, caches, replicas, and reachable backups. Proof needs an independently checked inventory, object/version tombstones or erasure evidence, a complete derivative lineage, timestamp, verifier identity, and unresolved-copy count of zero **across the exact source lineage**. Each source and derivative requires its own proof; an unrelated lineage's proof cannot satisfy this condition. A delete API response alone is insufficient. If a backup cannot be erased immediately, the provider must prove a bounded expiry and prevent restoration into use; absent that proof, the design fails closed. Every restore procedure must compare restored inventory with deletion tombstones and **re-delete** resurrected copies before serving traffic, with a new verification event. The model marks backup copies pending after invalidation, forbids restore review while any object in that exact lineage is pending, and never reactivates evidence. A real restore drill must establish zero pending objects across the restored lineage and verify backup-retention behavior; both remain unresolved.

Rollback is deterministic: invalidate current source and descendants, remove disposable run artifacts, retain immutable non-secret decision evidence, mark backup deletion pending, and return to `Unscored`. No receipt, packet link, score, calendar update, notification, production import, or external action may be emitted by this phase.

## Existing Portfolio-compatible option comparison

These are architectural capabilities to verify later, not provider endorsements or activation recommendations.

| Candidate | Encryption and isolation to prove | Lineage and audit to build | Deletion and backup question | Complexity and rollback |
| --- | --- | --- | --- | --- |
| Dedicated private Supabase bucket plus metadata/RLS | Private bucket, encryption for objects/metadata/backups/transport, strict RLS and service-role separation | Exact source and derivative records, immutable event journal, independent verifier | Object versions, replicas, backups, and restored tombstones need explicit proof | Fits existing Portfolio stack but joins object, database, and backup controls; disable the path and invalidate lineage on rollback |
| Separately controlled encrypted object store | Dedicated key and access boundary for source/derivative namespaces and metadata | Portfolio-owned lineage and audit layer with no public bridge | Provider retention, versioning, backup deletion, and re-deletion drill must be evidenced | Strong isolation is possible but adds identity, key, audit, and operations integration; revoke access and invalidate records on rollback |
| Already-supported private storage primitive | Must first establish private-by-default object, metadata, backup, and transport controls | Must support exact immutable provenance and independent audit | Must expose verifiable deletion and backup behavior | Potentially fewer systems, but suitability is unknown until the exact primitive is inventoried; no default selection |

**Bounded recommendation for later owner review:** retain the capability checklist and compare only candidates that can prove deletion and restore re-deletion alongside least-privilege isolation. Do not select a provider now. The missing inputs are the owner's permitted source scope and purpose, policy and rights decisions, concrete retention limit, key and reviewer roles, backup inventory and erasure guarantees, restore drill evidence, cost and operational owner, and whether any candidate's controls can actually be verified. The current phase has no authorization for provider access, storage creation, configuration, migration, environment variables, staging database, deployment, or real data.

## Validation and gates

Focused tests use invented in-memory records. Static import and symbol checks restrict the model to pure standard-library data structures. Dynamic tests block filesystem reads/writes, SQLite connections, and socket construction while exercising admission, derivation, and deletion. These checks prove the executed model path has no I/O; they do not prove a future adapter is safe. The state has no fields for receipt issuance, packet linkage, score activation, calendar mutation, notifications, provider access, or execution flags. No real LinkedIn analytics, private workbook, provider ID, private path, or credential is part of this design.

Next gate: Integration Captain review of the draft PR. Any real store choice, source admission, deletion plan, provider or security-boundary change, or integration requires a separate owner decision and its own review. This documentation-only and synthetic-model phase does not require client-facing Human QA.
