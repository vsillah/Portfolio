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

### Local staging owner sync over IPv4

**Held while staging SSL enforcement is off.** Direct `sync` remains the default and never falls back. The separate `sync-staging-session` mode is for a separately authorized positive sync on a trusted local host only. It requires the exact approved snapshot and its positive eligible count (1–60). No live connection, settings change or sync is authorized by this procedure.

```sh
node_modules/.bin/tsx scripts/social-open-brain.ts sync-staging-session xxissfhcdjivuhxwjyhv SNAPSHOT_SHA256 ELIGIBLE_COUNT
```

- Require `NEXT_PUBLIC_APP_ENV=staging` and `NEXT_PUBLIC_SUPABASE_URL=https://xxissfhcdjivuhxwjyhv.supabase.co`. The protected owner URL must use login `postgres.xxissfhcdjivuhxwjyhv` and exactly `aws-0-us-west-2.pooler.supabase.com:5432/postgres`. Percent-encode reserved password characters. URL options, PG overrides, proxies, CI, Vercel and production runtimes are blocked.
- An independent administrator must already have pinned the staging identity in `/etc/portfolio-open-brain-xxissfhcdjivuhxwjyhv.sha256`, a root-owned regular file without links or group/other write access. Use the lowercase SHA-256 of canonical JSON with sorted keys, no spaces and string values for `cluster` (decimal PostgreSQL system identifier), `db`, `login`, `project`, `role`. The database and both roles are `postgres`. Obtain these facts from separately authenticated staging evidence. Never enroll or replace the pin from this session.
- The existing protected management token (`SUPABASE_ACCESS_TOKEN`) is used only for an authenticated HTTPS GET to the fixed project's SSL enforcement endpoint. A fresh, applied, enabled result is required before connecting. Management HTTPS uses Node’s bundled roots. Only the staging pooler uses the [bundled Supabase Root 2021 CA](../../scripts/social-open-brain-session-ca.ts), checked against its pinned DER SHA-256 and validity period before connecting. Rotation requires separate review. The pooler terminates client TLS. The command checks its certificate and DNS identity and separately requires backend TLS on the current PID. Both legs require TLS 1.2 or newer. Missing access to `pg_control_system()`, schema or privilege drift, or a session reset blocks the write. Keep grants unchanged.
- Both locks, the approved snapshot, zero exclusions, exact count and every stored receipt must agree before commit. Failure rolls back the staging transaction. Use only the separately authorized direct path for deliberate invalidations. Exit 2 means commit outcome unknown. Freeze further attempts and have the owner independently reconcile the exact head, timestamp and receipts before seeking new authority. Never automatically retry.

## From topic to saved draft

- Check `/api/cron/social-topic-backlog?dry_run=1` through the existing authorized read-only path. Require current Open Brain coverage and all recurring products. Check the existing source coverage report for exact receipt IDs. An empty group must be blocked. A successful scan alone grants no review rights.
- Use an existing topic work item carrying a verified Open Brain citation as the calendar's `agent_work_item_id`. For a planned calendar item without a topic, select its approved receipt by setting `metadata.open_brain_receipt_id` before calendar authorization. The server resolves this identifier against current owner pins and copies the citation to the existing authorization work item. A submitted summary cannot supply approval. Early drafting remains available when the source is missing. Recover a missing or stale link through the authorized calendar workflow. Never reopen a cancelled or attempted release.
- Verify a single authorized calendar link, one existing queue draft, the queued handoff, matching authorizer, work, channel and scheduled time. Every participating role must have a distinct active Agent Ops registry entry and an authorized non-manual runtime. Configure `SOCIAL_AGENT_PUBLIC_KEYS` on the server and workers as a protected map of stable agent keys to distinct Ed25519 public PEMs. Each separately authorized runtime gets only its own private key file via `SOCIAL_AGENT_SIGNING_KEY_FILE`, its actual `SOCIAL_AGENT_RUNTIME`, an approved `SOCIAL_PRODUCTION_MODEL` and existing application configuration. Keep private keys out of Portfolio, input files and source control.

## Calendar model spending

**The live limit is $0 across all workers and reviews.** Portfolio lacks a provider-enforced all-in ceiling and a durable shared reservation. Automatic staging authorization returns 409 before creating a draft, work item or run. Individual workers and Facebook resume stop before claiming a turn. Keep any media checkpoint paused. Internal intake without model coordination remains available. No local model name, environment switch, signing key or prior approval can enable spending.

The [budget guard](../../scripts/social-calendar-budget.ts) requires verified input and output token ceilings, exact model rates, per-turn fees and fixed charges including taxes for all five production turns and five separate reviews. It rounds each token charge up to whole USD microdollars and applies the existing runtime policy as an additional limit. A future implementation would need independent scope and price verification, a single durable reservation shared across roles, modes and restarts, and provider enforcement for the exact request. An unknown outcome must retain its reservation. Synthetic tests supply those dependencies only in memory and temporary files. The procedures below remain blocked pending a separately reviewed implementation.

## Staging coordination

Coordination is off by default. The existing admin calendar authorization and its Agent Ops work item are the entry point. There is no new scheduler or inbox. This mode requires a local host connected to Portfolio staging. The calendar server and five isolated role processes must share a private local Unix socket directory. Vercel previews and hosted execution are blocked. No production database change is part of this procedure.

### Prerequisites for a separately authorized staging exercise

1. Captain reviews [the staging-only invoker function](../../supabase/staging/social_calendar_generated_copy.sql) separately from the projection migration. It is outside the migration chain. Use only on the verified staging target. The service role retains read-only access to owner pins and review rows. The owner sync and staging save take the same transaction advisory lock before row locks. Deploy the matching sync **before** any authorized exercise. Stop other projection writers.
2. Require a pending slot with a selected current receipt on its planning metadata or originating topic. Confirm the admin, exact slot, allowed model, spend, evidence, signing identities, clock alignment and registered runtimes independently. The tested registry sequence is n8n, n8n, n8n, Codex and Codex. Each worker checks its own actual registration. An existing draft must still contain the unchanged calendar seed. Resolve any old work, review, operator edit, release or cancellation evidence before proceeding.
3. Use protected process configuration. The local staging server and workers require `NEXT_PUBLIC_APP_ENV=staging`, the exact staging Supabase URL for project `xxissfhcdjivuhxwjyhv`, and explicit `SOCIAL_CALENDAR_COORDINATION=staging`, `SOCIAL_CALENDAR_TARGET_ID`, `SOCIAL_CALENDAR_RECEIPT_ID`, `SOCIAL_CALENDAR_SOCKET_ROOT` and the public key map. The coordinator must have no signer file or private key access. Use isolated runtime filesystems sharing only the socket directory, with matching local numeric UID. Require canonical absolute paths, a private 0700 socket directory, a separate 0700 signer directory in each worker, and a single regular 0400 or 0600 private file with no links. Untrusted writable ancestors fail the checks. Use short paths for Unix sockets.
4. The isolated worker entry point is `node_modules/.bin/tsx scripts/social-calendar-role.ts AGENT_KEY`. Run each key in its own approved runtime only after separate activation. The process accepts one bounded request and exits. Workers need their own signer, runtime and model settings described above. The worker-only `SOCIAL_CALENDAR_ALLOW_MODEL=staging` prerequisite cannot override the $0 limit. Any nonempty `SOCIAL_CALENDAR_TEST_MODE`, a test runtime or Vercel environment prevents real model dispatch. The synthetic tests inject responses in memory and need no runtime secrets, listeners or activation.
5. Only after those prerequisites, use the usual calendar authorization action once. The server checks the selected project, local host, pending state and verified receipt before handoff writes. The operator action creates one Agent Ops control run using the manual runtime. Its outcome records progress. The five registered roles do the work. Each handoff must verify against persisted, signed rows before the next one can start. The staging function compares the locked draft, slot, work, evidence and three signed results. It saves the exact persisted Nefertiti post, normal copy invalidations and protected provenance. The coordinator reads back the trigger-produced version and exact content before Amina and Nzinga can proceed. No worker creates a replacement approval.
6. Facebook stops at `awaiting_facebook_media` after the one copy save. Follow the checkpoint below. Other channels continue through the existing turns.
7. Inspect the existing authorization response and control run. `production.status = awaiting_independent_reviews` means five production handoffs completed. Retrieve `outcome.production` as the reference for the saved manifest. Five later independent reviews are still required. A media change after production invalidates the saved version. An incomplete creative remains blocked. A successful internal authorization alone can never signal review readiness.

On a timeout, unknown outcome, lost response, changed source, duplicate, rejection or failed write, stop. Check the existing slot, work item, control run and signed artifacts, then compare the actual saved version and source pins. A write may have committed before the response was lost. Preserve the record and reconcile with Captain. Never repeat the authorization, remove an idempotency key or start a substitute worker to bypass a block. The one-shot process accepts at most 4096 bytes per frame. The request deadline is five seconds and the response deadline is two minutes.

## Facebook checkpoint before Amina

Both modes require current Facebook research on the exact slot, work item and selected teaching receipt. The server verifies it on every turn and checks the resulting hash against the signed chain. Keep all momentum, outlier, freshness and release gates. The teaching receipt alone cannot clear an image.

1. Preserve the unjoined saved queue row and calendar after Nefertiti. In coordinated mode the same running control records three signed results, the saved version and the draft hash. Leave it paused. Do not authorize again, switch modes or resave the copy.
2. The original authorizer uses the existing image attachment flow on that copy. Use one approved first-party square PNG, JPEG or WebP in this project's `social-content` bucket. Keep the source note private. The verifier checks the actual bytes, format and single frame, rejects embedded metadata and limits decoding to 10 MiB and 16,777,216 pixels. It accepts only canonical object paths. No arbitrary URL or local file is read.
3. Complete the existing draft update with audience-ready `rag_context.alt_text` and affirmative `attached_image.privacy_status` of `approved` after privacy review. Preserve all normal invalidations. Pending privacy, a submitted status alone or a different copy blocks continuation. Retain the exact final timestamp including microseconds.
4. Use the [media manifest contract](../../lib/social-calendar-production-media.ts) for the separate Open Brain source decision above. Use compact UTF-8 JSON with recursively sorted keys and no trailing newline. Include `version` = `social-calendar-facebook-media/v1`, `source_commit`, `captured_at`, `saved_copy_at`, `expires_at`, the image's `asset_sha256` and `capture_source_sha256` of the protected original evidence record. Keep the capture path, product, claim mapping, revision, rights and redaction records private. Compute `binding_sha256` with `facebookMediaBinding(calendar, finalQueue, savedQueue, workId, generationRunId, teachingReceiptId, verifiedResearchHash)`. Require affirmative `first_party`, `rights_cleared`, `privacy_cleared`, `claim_verified`, `accessible` and `desktop_mobile_verified` checks and `external_execution` false. Never infer those results from a file hash.
5. The same authorized source owner must independently verify those facts and the exact final image and alt text, then approve this artifact for the same product through the existing local flow. The capture must be less than seven days old, the manifest observed at or after the final save and its approval later than the save. Require the matching current protected projection alongside the teaching receipt. No new signing key is involved. A missing decision, sync authority or source pin leaves the item blocked.
6. In the protected Agent Ops path attach the unchanged manifest once with `attachAgentArtifact` to Nefertiti's production run. Use the version as `artifactType`, `social_content_queue` as `refType`, the draft UUID as `refId`, the manifest as `metadata` and `<version>:<draft UUID>` as `idempotencyKey`. Omit the URL. This artifact carries evidence and cannot issue approval. A duplicate or an uncertain write requires reconciliation.
7. For a separately authorized local staging continuation only, use the exact original control ID and final persisted queue version. The coordinator has no signing key. Only one matching paused control can advance, with no copy write or automatic retry.

```sh
node_modules/.bin/tsx scripts/social-calendar-production.ts resume-facebook CALENDAR_ID CONTROL_RUN_ID FINAL_UPDATED_AT
```

The individual path instead continues with its existing step 4 reference. Both workers recheck the current object, evidence and version around each operation. Their prompts include the approved description. They cannot certify the image visually. Freeze the creative after attachment, verify the actual walkthrough MP4 and complete the [five later independent reviews](calendar-five-reviews.md) against the exact final version. Any swap or stale evidence blocks Human QA.

## Individual worker procedure

Keep this procedure separate from a coordinated run. The $0 limit also applies when coordination is disabled. Apply the same signer file protections described above.

- The command below currently exits before opening the output file. Any future authorized invocation must be limited to one model operation with an attributable run, signed artifact and handoff against the same Agent Ops work item. Require separate model, cost and data approval before dispatch. There is no automatic worker activation. Supply a new path for each private reference file. Never rerun a failed, pending or ambiguous operation. Inspect its Agent Ops run first.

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

Run `node_modules/.bin/vitest run scripts/social-calendar-budget.test.ts lib/social-open-brain.test.ts lib/social-calendar-production.test.ts lib/social-calendar-role-transport.test.ts lib/social-calendar-review-intake.test.ts lib/social-calendar-five-reviews.test.ts` without production configuration. The suites use temporary Open Brain files, in-memory PostgreSQL, ephemeral signing identities and synthetic model responses. They cover conflicting data, authority, role order, exact post saving, revocation, cancellation, mutation, replay and the internal preparation transition. They cannot certify hosted bytes, live registrations or production access.

For rollback, stop the workers and owner sync. Leave promotion blocked and retain the registers. Reverify current evidence before restoring access. Never roll back to an application that accepts unverified summaries or skips the production gate.
