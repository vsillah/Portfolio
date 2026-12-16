# Open Brain and Social Content production

## Rollout boundary

This code adds no schedule. Keep all runtime dispatch, credentials, provider access and external release controls off until separately authorized. No backfill. The existing source scan, topic backlog, Agent Ops work item, Social Content draft, calendar and [five independent reviews](calendar-five-reviews.md) own the process. A proposal, an old projection, an operator-entered result or five reviewer names cannot advance it.

The database owner must separately review and apply `20261216020000_social_open_brain_projection.sql` after the existing source coverage migration. This adds a current set of approved receipt hashes to the existing source register. Only the owner can change the set. The application service role can read it. The existing protected calendar register remains required. Missing tables, inactive agents or missing signing configuration block promotion. The historical seed marks some roles inactive or manual. Check actual registry state before considering activation.

## Local source decision

1. Keep a dedicated, owner-controlled evidence directory outside the workspace. Use a regular file, with no symlink, under `SOCIAL_EVIDENCE_ROOT`. Keep private exports elsewhere. Use the existing local Open Brain home and the administrator UUID authorized to approve public social use as `SOCIAL_APPROVER_ID`.
2. Record exactly one public-safe source with `recordOpenBrainSource`. Accepted kinds are `creative_project`, `creative_manuscript` and `runbook`. Use the returned persisted record and a normalized title and summary. Compute `source_sha256` with `fingerprint(source)` from `lib/social-calendar-five-reviews.ts` and `artifact_sha256` with `sha256(readFileSync(path))`. The two hashes cover different inputs. Neither the local path nor the source text belongs in Portfolio.
3. Through the existing local proposal flow, submit a public-safe fact whose only source is that record. Use a public label as its title and the following compact JSON shape as its body. Use a canonical product identity and a newly written, attributable public summary. The complete body must fit Open Brain's existing 700-character limit.

```json
{"scope":"portfolio-public-social/v1","product":"portfolio","summary":"Approved public summary","source_sha256":"<64 lowercase hex>","artifact_sha256":"<64 lowercase hex>"}
```

4. The authorized reviewer must check the actual bytes, product ownership, rights, public use and claim boundaries before approving through Open Brain. The approval event binds the reviewed proposal. Older events lack that binding. A proposal must agree with its promoted memory, unique decision, actor, source and timestamps. Conflicting decisions on one artifact exclude it. Use a newly reviewed artifact version to resolve conflicts. Never edit the event history or repurpose an ordinary memory.
5. Run the read-only local check. Its output contains counts and a snapshot hash. Check any excluded record in the local register. Unreadable storage, an unexpected empty set or unexpected exclusions require investigation.

```sh
node_modules/.bin/tsx scripts/social-open-brain.ts check
```

6. Only with separate owner approval for the exact target and snapshot, supply `SOCIAL_PROJECTION_OWNER_URL` through protected process configuration. The sync command requires the independently confirmed project reference and the previous snapshot hash. It accepts a TLS-verified direct database hostname for that project on the standard PostgreSQL port, database `postgres`, with no URL overrides. Never put the connection string in command arguments, evidence or logs.

```sh
node_modules/.bin/tsx scripts/social-open-brain.ts sync PROJECT_REF SNAPSHOT_SHA256
```

Sync rereads local evidence under a database lock. It inserts only new public summaries, checks stored columns and replaces the owner pins atomically. An unchanged replay within an hour leaves the head alone. A changed or revoked input loses its pin on the next sync. A conflict, exclusion or empty projection returns a nonzero exit even when invalidations commit. Verify the resulting counts before continuing. An empty sync deliberately clears current authority. Never use a stale export for recovery.

The hosted reader cannot see offline revocations until sync. After a local withdrawal, stop intake and refresh the protected head immediately. It expires after 36 hours without verification. Source evidence expires seven days after observation, regardless of rescans. These bounds follow the existing coverage freshness bands. The approved social summary, public label, product, actor, times and hashes travel to Portfolio. Raw memory bodies, paths and event text stay local.

## From topic to saved draft

- Check `/api/cron/social-topic-backlog?dry_run=1` through the existing authorized read-only path. Require current Open Brain coverage and all recurring products. Check the existing source coverage report for exact receipt IDs. An empty group must be blocked. A successful scan alone grants no review rights.
- Use an existing topic work item carrying a verified Open Brain citation as the calendar's `agent_work_item_id`. For a planned calendar item without a topic, select its approved receipt by setting `metadata.open_brain_receipt_id` before calendar authorization. The server resolves this identifier against current owner pins and copies the citation to the existing authorization work item. A submitted summary cannot supply approval. Early drafting remains available when the source is missing. Recover a missing or stale link through the authorized calendar workflow. Never reopen a cancelled or attempted release.
- Verify a single authorized calendar link, one existing queue draft, the queued handoff, matching authorizer, work, channel and scheduled time. Every participating role must have a distinct active Agent Ops registry entry and an authorized non-manual runtime. Configure `SOCIAL_AGENT_PUBLIC_KEYS` on the server and workers as a protected map of stable agent keys to distinct Ed25519 public PEMs. Each separately authorized runtime gets only its own private key file via `SOCIAL_AGENT_SIGNING_KEY_FILE`, its actual `SOCIAL_AGENT_RUNTIME`, an approved `SOCIAL_PRODUCTION_MODEL` and existing application configuration. Keep private keys out of Portfolio, input files and source control.
- Each invocation below runs **one real model operation** through Portfolio's dispatcher with cost attribution. It writes a run, signed artifact and handoff against the same Agent Ops work item. Require separate model, cost and data approval before dispatch. There is no automatic worker activation. Supply a new path for each private reference file. Never rerun a failed, pending or ambiguous operation. Inspect its Agent Ops run first.

```sh
node_modules/.bin/tsx scripts/social-calendar-production.ts advance CALENDAR_ID RECEIPT_ID AGENT_KEY PRIOR_FILE NEXT_FILE
```

| Order | Registered key | Required result |
| --- | --- | --- |
| 1 | chief-of-staff | Shaka defines objective, audience and limits. Use `-` as the prior file. |
| 2 | research-source-register | Askia cites the selected receipt, an exact excerpt, finding and claim limit. This is research over approved evidence. External signal and outlier gates still apply. |
| 3 | voice-content-architect | Nefertiti generates the original channel post and rationale. |
| 4 | strategic-narrative | Amina provides narrative direction and must accept the saved version. |
| 5 | decision-journal | Nzinga records an objection and resolution and must accept that same version. |

After step 3, open the third Agent Ops run's production artifact. Save only its exact `output.post_text` as copy through the existing Social Content draft editor. Finish the required media and accessibility preparation before step 4. Keep internal reasoning, receipt IDs and provenance out of public copy. The runner never writes the draft, changes its approval state, enables notifications or publishes it.

Pass the previous private output file to each next worker. The worker reserves a new output file before dispatch. An empty file indicates an incomplete attempt. Check Agent Ops before continuing. A different stage, key, runtime, owner, source, work input, draft or predecessor invalidates the chain. A blocked decision needs investigation and revised inputs. Replays cannot dispatch the same operation again. Reconcile partial records before creating any new version. Preserve prior evidence.

Include the complete fifth reference JSON as `production` in the saved creative manifest **before** obtaining the five independent reviews. Each review must follow production, use a separate run and cover the same manifest, files, saved version and MP4. Use the [protected review procedure](calendar-five-reviews.md) for registration. The application checks the signatures, actual Agent Ops rows and current source again at promotion. The only queue timestamp exception is the existing proven internal preparation transition.

## Synthetic verification and recovery

Run `node_modules/.bin/vitest run lib/social-open-brain.test.ts lib/social-calendar-production.test.ts lib/social-calendar-review-intake.test.ts lib/social-calendar-five-reviews.test.ts` without production configuration. The suites use temporary Open Brain files, in-memory PostgreSQL, ephemeral signing identities and synthetic model responses. They cover conflicting data, authority, role order, exact post saving, revocation, cancellation, mutation, replay and the internal preparation transition. They cannot certify hosted bytes, live registrations or production access.

For rollback, stop the workers and owner sync. Leave promotion blocked and retain the registers. Reverify current evidence before restoring access. Never roll back to an application that accepts unverified summaries or skips the production gate.
