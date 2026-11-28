# Phase 5N-G: synthetic provider proof decision packet

**Review-only candidate. No provider selected, store created, owner decision issued, or evidence admitted.** Exact base: `8d070c73cbfeefdd1b7ac8713f86a9755cc59d0a`. This packet investigates the 5N-F priority: an isolated private object store with a separate private metadata and append-only audit plane. It is a decision and drill contract, not proof that any provider implements it for this account. All evidence remains `Unscored`; the 30-day delete-or-refresh ceiling remains inactive. Production writes, scoring, packet linkage, notifications, collection, upload, scheduling, publishing, spending, and external actions remain disabled.

## Owner decisions required before a real proof

No row below is satisfied by this packet. Each needs an exact, dated owner direction tied to the source version, account, purpose, exclusions, provider boundary, and expiry. A proposed value in the synthetic model is only a test input; it is **never an issued receipt**.

| Decision | Exact owner answer required | Stop if absent or disputed |
| --- | --- | --- |
| Source and account | Permitted export/object identity, hash, version, provenance, observation time, account and entity | Other accounts, inferred owner authority, stale export |
| Purpose and exclusions | Specific review purpose, permitted derivatives, forbidden uses, audience and downstream boundary | Scoring or publication implied by storage permission |
| Provider boundary | Named provider, account/project, isolated store, raw/derivative namespaces, separate metadata/audit plane, processors and subprocessors | Shared broad service credentials or unknown processors |
| Privacy | Data classification, permitted fields, minimization, access logging, incident path, cross-border handling | Identifying values in audit or public URLs |
| Rights | Platform and owner rights for retention, transformation, verification and deletion | Unresolved terms or third-party rights |
| Retention and refresh | Exact expiry, allowed refresh trigger, supersession rules, old-lineage invalidation | Silent overwrite or automatic renewal |
| Deletion deadline | Concrete latest time for every source and descendant copy; shorter policy wins | Backup or lock extends beyond deadline |
| Backup handling | Snapshot scope, immutable hold, restore inventory, backup expiry/erasure proof and key handling | Hidden or undeletable backup copy |
| Regional residency | Exact primary and replica regions, transfer path, metadata/audit/log/backup regions | Region drift or unknown failover region |
| Operational identities | Named owner, reviewer, service, audit verifier, deletion verifier, grant scope, issuance, expiry and revocation | One actor or service role holds verifier/owner power |

The owner must also choose the operational cost cap, workload horizon, funding owner, and stop/rollback authority. A source-policy candidate, admission candidate, stop candidate, rollback candidate, and owner-decision candidate can be recorded for review, but none may be represented as an issued production receipt by this phase.

## Proposed boundaries and roles

Object storage would hold encrypted raw and derivative objects in separate private namespaces. A separate private metadata plane would hold exact parent IDs, versions, hashes, source policy, tombstones and inventory. An append-only audit plane would hold non-secret event IDs, sequence, decision type, time, verifier identity and proof reference. The audit plane must not hold source bytes, identifying metadata, credentials or private paths. Encryption, key custody, rotation, revocation, TLS, deny-by-default access, region controls, audit immutability and backup scope are admission questions, not assumed controls.

All grants are actor-, purpose-, scope-, issue-time- and expiry-bound. The reviewer may inspect approved private metadata; the service may derive and clean disposable artifacts only; the owner may propose admission or direct deletion and review restore; the audit verifier may inspect journal/provenance; the separate deletion verifier may inspect inventories and verify deletion/cleanup. The service cannot mint grants, decide policy, verify its own work, delete journal entries, or escalate to owner or verifier powers. Client/public grants are absent. Grant expiry cannot exceed the source deadline. Model coverage denies duplicate actors, missing roles, excess actions and expired grants.

## Bounded cost worksheet, not a quote

The illustrative test workload is `synthetic-workload-1gb-30days` in `synthetic-region-a` with a **synthetic $1 maximum**. Its eleven example lines each use quantity 1 × $0.01 per `synthetic-unit`, for a synthetic total of $0.11. These are invented fixture values and **must not be used to choose a vendor or commit funds**. The model requires a real later quote or current published regional rate for every line, an exact pricing unit and source URL, retrieval and expiry dates, a limitation, and a single workload/region binding. It rejects missing lines, negative/nonfinite rates, region drift, expired sources and total above cap. Contingency is an explicit charged line; a zero line requires evidence that the feature is excluded or included elsewhere.

| Line | Quantity a real estimate must bound | Limitation to resolve |
| --- | --- | --- |
| Storage | Raw + derivative GB-month and minimum duration | Class and region |
| Versions | Noncurrent object GB-month and maximum versions | Overwrite and delete marker behavior |
| Operations | PUT, LIST, HEAD, DELETE, lifecycle and verifier requests | Request class and retry ceiling |
| Retrieval | Restore and review bytes/requests | Class retrieval and early deletion fees |
| Transfer | Egress, cross-region, CDN or function relay | Destination and direction |
| Keys | Key storage and cryptographic operations | Customer-managed versus provider-managed |
| Logs | Access/audit log ingestion, retention and queries | Log residency and personal metadata |
| Inventory | Object/version reports and destination storage | Inventory delay and frequency |
| Backup | Backup GB-month, snapshots and restore operations | Erasure, expiry and locked retention |
| Verification labor | Hours × approved hourly rate for independent review | Named operator and repeat drills |
| Contingency | Explicit capped reserve for retries and drift | No uncapped overage path |

`https://aws.amazon.com/s3/pricing/` (retrieved 2026-11-28; region: varies by chosen AWS Region; unit: varies by storage class/request/retrieval/transfer/management feature; limitation: public dimensions only, no account, region, workload or rate selected) supports the need to account for these categories. It does **not** support the fixture's $0.01 rates. Any future rate assertion needs its own exact regional URL or provider quote, date, unit and limitation; a source change or expiry returns the model to `Unscored`.

## Complete-lineage deletion and restore drill

The expected inventory must enumerate raw source, every derivative, every object version and delete marker, cache, index, replica, inventory report, private metadata, and backup copy. Each entry binds an immutable synthetic ID, parent, version, inventory proof and exact tombstone. The independent deletion verifier compares expected and observed inventories, confirms erasure or bounded expiry **for each copy**, checks every version explicitly, and reports unresolved copies. A successful delete request or 404 is never deletion proof. The audit journal keeps non-secret decision provenance while disposable run artifacts are wiped; audit retention needs a separate owner decision.

The deterministic local drill starts with one invented source and all nine copy kinds. It snapshots expected IDs/versions and a source hash, proposes owner decisions, checks five separate grants and a capped cost worksheet, then simulates deletion. It must reject a missing descendant, a surviving version/cache/index/replica, a backup retained beyond the owner deadline, incomplete tombstones, wrong verifier, and run artifacts left behind. It then simulates a restore: **before any read or scoring**, reconcile every restored ID/version against tombstones, re-delete every resurrected copy, and get a new independent zero-copy verification. A restore can never reactivate an old source. A failed check invalidates the source and descendants, clears disposable artifacts, preserves only the approved non-secret audit trail, and returns to `Unscored`. A real provider drill would also need measured inventory delay, race handling, backup retention and key recovery evidence; this local model proves none of those provider properties.

The model is pure standard-library Python with no command entry point, file/database/network I/O, cloud client, write method, score state other than `Unscored`, or receipt issuer. Focused tests guard both the security cases and that isolation boundary. Fixtures use invented labels and prices only. They do not touch LinkedIn analytics or the private workbook.

## Admission, stop and rollback candidates

**Admission candidate:** only after all owner decisions, privacy and rights, current source and exact lineage, regional cost cap, separate timed grants, encryption and audit controls, and independent deletion/restore proof pass. This candidate does not itself admit evidence or select a provider.

**Stop candidate:** any ambiguous authority, unverifiable copy, backup conflict, missing or disputed privacy/rights, regional drift, expired rate/source, cost overrun or uncapped category, provider-policy conflict, active contract overlap, failed check, or enabled external action. No retries that conceal drift.

**Rollback candidate:** revoke proposed grants, block reads/derivation/scoring, invalidate exact source and descendants, reconcile every copy and backup, re-delete on restore, verify zero disposable artifacts independently, preserve only approved non-secret audit evidence, and remain `Unscored`. Any residual copy or uncertain backup leaves the candidate deferred.

## Public control evidence register

All items were retrieved **2026-11-28**. They describe public AWS S3 behavior as an investigation example, not selected controls or configured account behavior. Region: generally documented S3 behavior unless otherwise noted. Pricing unit: not applicable to control claims.

| Claim and precise source | Region / unit | Limitation |
| --- | --- | --- |
| [Version-specific deletion](https://docs.aws.amazon.com/AmazonS3/latest/userguide/DeletingObjectVersions.html): in a versioned bucket, a simple delete adds a marker and a specified version ID is needed to permanently delete that version. | S3 general / N/A | Cannot prove all versions, replicas or provider-internal backups are erased. |
| [Replication delete behavior](https://docs.aws.amazon.com/AmazonS3/latest/userguide/replication-what-is-isnot-replicated.html): source version deletion does not delete destination replica versions. | Source/destination region dependent / N/A | Exact replication rules and destination inventory remain unknown. |
| [Object Lock](https://docs.aws.amazon.com/AmazonS3/latest/userguide/object-lock.html): protected versions can block permanent deletion during retention. | S3 general / N/A | No object lock proposed for deletable source; audit retention needs separate design. |
| [S3 pricing](https://aws.amazon.com/s3/pricing/): storage, requests, retrieval, transfer, management and replication are distinct charge dimensions. | Rate varies by AWS Region and class / respective published unit | No regional rate or account quote bound here. |

**Next gate:** Integration Captain review of this scoped draft PR. A later owner-directed provider proof may be planned only after the unresolved decisions above are answered. No live provider configuration, production receipt, store choice, external action or private-evidence inspection is authorized by this packet.
