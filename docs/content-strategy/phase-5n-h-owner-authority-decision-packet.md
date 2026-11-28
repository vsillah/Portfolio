# Phase 5N-H: owner authority decision packet

**Review only. No owner answer is recorded here.** This packet turns the open 5N-G questions into decisions the owner can answer or decline. It uses repository evidence at `24533aaeb550911543aae09b456885c4284bb502` and invented test values only. The private workbook, LinkedIn analytics, accounts, and provider consoles were not accessed. Every source and performance result remains `Unscored`. No source admission, store or provider selection, receipt, scoring, packet link, write, or external action follows from completing this form.

The prior [source authority](phase-5n-linkedin-source-authority.md), [5N-E design](phase-5n-e-linkedin-private-evidence-store-design.md), [5N-F selection hold](phase-5n-f-linkedin-private-store-selection.md), and [5N-G synthetic proof](phase-5n-g-synthetic-provider-proof.md) remain binding. The member-operated export is a possible route, not an approved source. The API route remains blocked pending its separate mapping, consent, field-level rights and retention findings. Public post pages, organization analytics, scraping, and estimates cannot replace member post evidence. An owner answer would authorize only the exact question answered; it would not override platform terms or any downstream gate.

## Decisions for the owner

For each item, record a dated, explicit answer with the named decision maker, exact source version and hash, member account and post entity, allowed purpose, expiry, and supporting rights or provider evidence. Mark **unanswered** when that evidence is unavailable. Do not fill a gap by inference. These are proposed boundaries and questions, not prefilled approvals.

### 1. Source and entity

- **Question:** Which exact member-operated export or other permitted source route, original object/version/SHA-256, provenance and observation time, member account, post activity, and authoritative `ugcPost` or `share` entity mapping may be considered? Is the separate organization page excluded?
- **Established:** The read-only November 26 account observation points to a member profile; an activity permalink alone does not prove the API entity. Native impressions and exact seven-day windows remain separate measurement gates.
- **Unresolved:** Original bytes, hash, member/account identity proof, entity mapping, source age, and current terms are absent from this lane.
- **Recommendation:** Bind one version and one member/post entity per decision; exclude unrelated accounts. This limits reuse and requires a new decision after export change.
- **Approval effect:** Defines only the source candidate eligible for later private review; it does not admit or collect it.
- **Default:** Unanswered; no source is eligible.
- **Stop/rollback:** Account, hash, timestamp, entity, or route drift invalidates the candidate and descendants, removes disposable artifacts, and returns to `Unscored`.

### 2. Purpose, derivatives, audience, and downstream use

- **Question:** What exact internal review purpose, derived fields or aggregates, forbidden uses, named audience, and downstream exclusions apply? Does permission exclude scoring, public copy, sharing, packet linkage, notifications, and model training?
- **Established:** 5N-E/F/G restrict this work to internal review and preserve downstream locks. A derivative inherits the source's account, policy, exclusions, and expiry.
- **Unresolved:** Owner-approved purpose, derivative inventory, audience and negative-use list are absent.
- **Recommendation:** Limit to a named reviewer and minimal aggregate diagnostics for the exact post; expressly exclude external and production uses. Narrow scope reduces utility but prevents storage permission from becoming publication permission.
- **Approval effect:** Narrows a future review proposal only; no downstream switch changes.
- **Default:** No derivation or audience access.
- **Stop/rollback:** A derivative or recipient outside the bound purpose invalidates the lineage, revokes proposed grants, and requires deletion verification.

### 3. Provider and isolation boundary

- **Question:** Which provider, account/project, private raw and derivative namespaces, separate metadata and audit planes, processors/subprocessors, key custody, and exact credentials are permitted for a later proof? How are they isolated from existing broad service credentials and public asset stores?
- **Established:** 5N-F deferred live selection. Existing Supabase document/public paths and Vercel public Blob paths are not reusable as-is. 5N-G's object-store architecture is an investigation priority only.
- **Unresolved:** No candidate has verified account-specific access, backup, restore, deletion, policy, or total-cost proof.
- **Recommendation:** Compare a dedicated isolated boundary only after complete-lineage deletion can be tested; require separate narrow credentials. Extra operations are the tradeoff for a checkable access boundary.
- **Approval effect:** Permits a separately scoped design/proof review for the named boundary, not configuration, selection, or store creation.
- **Default:** No provider selected or contacted.
- **Stop/rollback:** Broad credentials, public paths, policy conflict, or unverifiable isolation stop the candidate; revoke any later grants and invalidate its lineage.

### 4. Classification, fields, and audit redaction

- **Question:** What classification applies to raw objects, identifiers, metadata, derivatives, logs and audit records? Which exact fields may be retained, and which must be omitted or redacted from each plane?
- **Established:** 5N-E classifies source bytes and identifying metadata as private restricted; secrets stay out of fixtures and audit. Hashes and provenance can identify activity when joined. Viewer identities, comments, messages, demographics and unrelated profile data are excluded from this calibration packet.
- **Unresolved:** Field-by-field classification and minimization for a real export or API response, audit retention, and redaction verification.
- **Recommendation:** Treat all source-linked fields as private restricted unless a separately reviewed aggregate is explicitly declassified; keep audit to non-secret event identity and proof references. This limits audit detail but reduces re-identification risk.
- **Approval effect:** Defines the allowed field set for later review, not permission to persist it.
- **Default:** Retain no real field or audit record.
- **Stop/rollback:** Unexpected personal or secret data in an audit/log or derivative blocks the path, removes disposable copies, and triggers the incident path below.

### 5. Incident, transfer, and deletion-request path

- **Question:** Who receives an access or leakage incident, how is access stopped and evidence preserved safely, which cross-border transfers/processors are allowed, and where does an owner deletion request enter and receive verification?
- **Established:** 5N-E requires deny-by-default access, independent verification, and source-lineage deletion. 5N-G has no real incident or transfer proof.
- **Unresolved:** Named incident owner, response window, processor transfer map, deletion intake and escalation route.
- **Recommendation:** Name one operational contact and independent verifier; deny cross-border movement until every region and processor is mapped. This may constrain provider choice.
- **Approval effect:** Sets a later operating procedure for the exact boundary, without activating a channel or processor.
- **Default:** No transfer, retention, or incident-sensitive processing.
- **Stop/rollback:** Unknown transfer or unhandled deletion request freezes access, invalidates lineage, and starts independent copy reconciliation.

### 6. Rights

- **Question:** For this exact source and every proposed field, what owner and platform rights permit retention, transformation, verification, refresh, and deletion, and until when? Are any third-party rights implicated?
- **Established:** The owner-export route still needs explicit rights and retention review. LinkedIn API storage rules differ by field; 5N-F found no approved field-level determination.
- **Unresolved:** Current terms, consent, field class, third-party rights, and conflict resolution.
- **Recommendation:** Record a separate yes/no basis and term for each operation; hold any field with uncertain rights. A smaller field set may reduce analysis but keeps the permission traceable.
- **Approval effect:** Supplies a proposed rights boundary for later legal/policy review, not a platform override.
- **Default:** No retention or transformation.
- **Stop/rollback:** Rights expiry, dispute, or policy conflict invalidates the source and all descendants and requires deletion under the shorter binding deadline.

### 7. Retention and refresh

- **Question:** What exact admission time, delete-or-refresh deadline, refresh interval and allowed trigger apply? Is the proposed interval shorter than the **inactive 30-day maximum ceiling** and any platform limit?
- **Established:** 5N-E's 30 days is a governance ceiling, not active authority or LinkedIn policy. 5N-G's 30-day fixture is invented. Staleness or refresh returns evidence to `Unscored`.
- **Unresolved:** Owner interval, platform field limits, source-policy expiry and enforceable timer.
- **Recommendation:** Choose the shortest enforceable interval compatible with rights; require a new owner review at each refresh. Shorter intervals create more verification work.
- **Approval effect:** Defines a future deadline candidate only; no automatic renewal or retention starts.
- **Default:** No persistence; the 30-day ceiling remains inactive.
- **Stop/rollback:** Expiry or unenforceable timing blocks use, invalidates old lineage and starts deadline-bound deletion.

### 8. Supersession and old lineage

- **Question:** When a new export arrives, which exact source version supersedes which old version, and when must the old source, derivatives, indexes and proof become unusable?
- **Established:** 5N-E/F require a new object, hash, observation and authority review; no overwrite or restore can reactivate an old lineage.
- **Unresolved:** A real version-to-version map and an operational invalidation trigger.
- **Recommendation:** Invalidate old lineage immediately on drift or owner-directed supersession, before the new version is reviewed. This can create a temporary evidence gap.
- **Approval effect:** Sets the version rule for a later proposal, not an admission.
- **Default:** Old and new versions remain ineligible.
- **Stop/rollback:** Any still-readable old descendant blocks the new lineage; reconcile and delete the exact old inventory, then verify zero copies.

### 9. Deletion deadline and complete lineage

- **Question:** What exact UTC deletion deadline applies after request, expiry, or supersession, and does it cover raw bytes, derivatives, every object version/delete marker, cache, index, replica, inventory report, metadata, audit treatment, and backup copy?
- **Established:** 5N-G's synthetic drill enumerates nine copy kinds and requires identity/version/tombstone cardinality to match exactly. A delete response or 404 is not proof.
- **Unresolved:** A real full inventory, propagation time, erasure mechanism, audit retention rule, and enforceable deadline.
- **Recommendation:** Choose one deadline that covers every reachable copy; keep only separately authorized non-secret audit provenance. This may exclude providers with opaque backups.
- **Approval effect:** Defines a future deletion obligation; it does not claim deletion has happened.
- **Default:** No persistence until every copy can meet the deadline.
- **Stop/rollback:** A missing descendant, extra version, missing or duplicate tombstone, or surviving copy leaves deletion unverified and the source blocked.

### 10. Backup and restore

- **Question:** Which snapshots and provider backups contain source, derivative or metadata bytes; what are their erasure/expiry and key paths; how will a restore compare exact IDs and tombstones and re-delete resurrected copies before serving reads?
- **Established:** 5N-F found backup and versioning conflicts in reviewed options. 5N-G requires fresh post-restore proof; pre-restore deletion proof cannot be reused.
- **Unresolved:** Provider-internal backup scope, retention lock, restore inventory delay, tested gate and key recovery.
- **Recommendation:** Reject a candidate whose backup expiry exceeds the owner deadline or whose restored copy cannot be independently re-deleted. This narrows provider choice.
- **Approval effect:** Defines the required drill for a future provider-specific proof, not a successful drill.
- **Default:** No store or restore use.
- **Stop/rollback:** A backup conflict or restored tombstoned object blocks reads, invalidates lineage and requires a new zero-copy verification after re-deletion.

### 11. Proof freshness

- **Question:** How recent must an independently checked inventory and zero-unresolved-copy proof be at deletion closeout and after every restore? Who signs each proof and what event invalidates it?
- **Established:** 5N-G rejects reused pre-restore proof, wrong verifier, incomplete tombstones and residual run artifacts.
- **Unresolved:** Real inventory lag, race handling, verifier identity, proof clock and immutable evidence retention.
- **Recommendation:** Require a new proof after each restore and at each closeout, with a bounded age chosen from measured inventory lag; the synthetic model caps a proposed window at 24 hours. More frequent verification costs time and money.
- **Approval effect:** Sets a future verification window only; it issues no proof or receipt.
- **Default:** Proof is stale or absent, so deletion remains unverified.
- **Stop/rollback:** A stale, reused, incomplete or self-verified proof cannot close deletion; keep the lineage blocked and repeat independent reconciliation.

### 12. Regions

- **Question:** What exact primary, replica, metadata, audit, log, inventory and backup regions are allowed, including failover and cross-border processor paths?
- **Established:** 5N-F/G require a region-bound cost and control review; no region was chosen. The fixture's `synthetic-region-a` is invented.
- **Unresolved:** Provider account residency, replication/failover behavior, log and backup regions, and transfer rights.
- **Recommendation:** Name each plane separately and hold any unknown region. Regional restriction may increase cost or limit resilience.
- **Approval effect:** Defines an allowed residency map for later verification, not a deployment.
- **Default:** No provider or region selected; no transfer.
- **Stop/rollback:** Region drift, unknown failover, or unapproved cross-border flow stops the candidate and invalidates affected copies.

### 13. Five named roles and grants

- **Question:** Who are the separate reviewer, service, owner, audit verifier and deletion verifier; what exact action, source/account scope, purpose, issue time, expiry and revocation path does each grant have?
- **Established:** 5N-G separates five roles. Reviewer reads approved metadata; service derives/cleans disposable artifacts; owner directs admission/deletion/restore review; audit verifier checks provenance; deletion verifier checks inventories and cleanup. Service cannot hold owner or verifier powers.
- **Unresolved:** Real identities, credential issuance, grant enforcement, expiration and independent verifier capacity.
- **Recommendation:** Use separate actors and time-bound least-privilege grants ending by source expiry. This adds operational handoffs but permits independent checks.
- **Approval effect:** Defines a proposed role map; no grant or credential is created.
- **Default:** No access grants.
- **Stop/rollback:** Duplicate actors, broad service power, expired or unrevocable grants stop the path; revoke grants and reconcile access logs.

### 14. Workload, cost and funding

- **Question:** What exact bytes, object/version counts, requests, review and restore frequency, region and horizon bound the workload; what is the maximum total USD cost, funding owner and enforceable stop mechanism? Are storage, versions, operations, retrieval, transfer, keys, logs, inventory, backup, verification labor and contingency all included?
- **Established:** 5N-G lists all eleven categories. Its $0.11 estimate and $1 cap are invented fixture values, not provider rates or spending permission.
- **Unresolved:** Current regional rates/quote, account plan, workload, taxes/fees, labor owner and hard cap.
- **Recommendation:** Require current rate evidence per category, a single total cap and stop on overage; zero-cost lines need evidence. This may delay proof but prevents an uncapped experiment.
- **Approval effect:** Defines a budget proposal for later action-time authorization; it does not spend or create recurring charges.
- **Default:** Maximum authorized spend for this packet is zero.
- **Stop/rollback:** Missing category, stale rate, uncapped or exceeded cost stops the proposal; revoke access and clean up any later test resources under a separately approved rollback.

### 15. Stop and rollback authority

- **Question:** Who can stop the later proof immediately, who can direct rollback, who independently verifies deletion, and what evidence permits reopening after a stop?
- **Established:** 5N-G lists ambiguity, rights/privacy uncertainty, backup conflict, cost overflow, source drift, provider-policy conflict, failed checks and enabled external action as stop conditions.
- **Unresolved:** Named operational decision makers, escalation path and reopening criteria.
- **Recommendation:** Give the owner and an independent security/verification role stop authority; require a new exact owner decision and fresh proof to reopen. This may interrupt a drill but prevents a failed gate from becoming silent retry.
- **Approval effect:** Defines proposed governance only; no execution authority is issued.
- **Default:** Stop and remain `Unscored`.
- **Stop/rollback:** Revoke proposed grants, block reads/derivation/scoring, invalidate source and descendants, clear disposable artifacts, reconcile every copy and backup, re-delete restored tombstones, and retain only separately approved non-secret audit evidence. A residual copy keeps the case open.

## Completeness and next gate

The companion [pure synthetic model](../../scripts/research/linkedin_owner_authority_packet.py) checks every named decision for presence, uniqueness, exact synthetic source/account binding, finite expiry and bounded scope. It also rejects missing or excessive intervals, stale proof windows, uncapped cost and an enabled external-action flag. The tests use invented values and block file, database and network I/O. A structurally complete synthetic proposal still ends at `owner_decision_required`, with `Unscored`, no receipt, no provider selection and no write or external-action capability. It cannot authenticate a real owner or prove a provider's controls.

**Next gate:** Integration Captain review of the draft PR. Only after a separate, exact owner decision and current rights, privacy, provider-policy, deletion, backup and cost evidence could a later provider-specific proof be proposed. Any live read, source admission, store creation, credential change, deployment, spending, or downstream activation remains a separate gate.
