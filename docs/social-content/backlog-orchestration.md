# Social backlog discovery dry run

This lane prepares review candidates for the existing Social Content topic backlog and campaign calendar. It does not create another inbox or write to either table. The receipt includes proposed backlog and calendar rows for Captain Review; they are not directly persisted because the existing backlog also binds a canonical agent work item. An operator can inspect the receipt, then use the existing Social Content controls to select a topic and create a pending calendar item. Nothing in this lane calls a provider, uploads media, schedules externally, publishes, sends Slack messages or notifications, or activates production.

## Sources and approval

The local CLI reads all Codex project roots and the task registry's `id`, `cwd`, and `git_sha`. It never reads rollouts, previews, prompts, transcripts, screen history, or raw app usage. A task SHA is contextual metadata; it does not prove authorship. The Git scan covers `origin/main` at each available project root and admits only commits explicitly marked `Public-Safe: true` or `Shareable: true` in the commit message. A `Claim-Boundary:` trailer is required before a marked commit can qualify. `Public-Safe-Artifact:` or `Shareable-Artifact:` trailers can explicitly bind changed documents, screenshots and releases; `Shareable-PR:` can bind a GitHub pull request. Unmarked subjects and artifacts never enter the receipt. The scan also uses Portfolio's existing approved, sanitized repository source projections after verifying their tracked proof files and hashes.

Claude work is omitted unless a structured export is supplied with explicit approval. The export must contain the same proof, privacy and claim-boundary fields as other activities. App presence, a chat title, or an unlinked task cannot establish a topic.

Each candidate needs a public-safe classification approved by an owner, first-party proof, explicit claim boundaries and a duplicate check. A **first-party accomplishment** may qualify through a durable approved receipt that binds a merged implementation PR and commit to exact artifact bytes. The local dry run checks the PR against the repository origin, confirms the commit is on `origin/main`, and hashes the artifact again; drift stops the run. This path supports only claims about the verified implementation. Benchmark, trend and comparative claims still require fresh public research with source title, attribution and capture digest, three public comparable URLs with view and baseline counts and capture digests, and at least one 2× result. Research receipts expire within seven days. Missing or stale evidence produces a blocker and owner action; it never becomes an implicit claim.

## Cadence

The planner counts existing evidence-ready calendar slots in the two weeks starting six days from the run. It recommends at most six total slots at three posts per week, on Monday, Wednesday and Friday, with at most one post per day per channel. The first suggested slot is at least six days away; its `preparation_due_at` is six days before that slot. Suggested slots remain review-only and do not claim copy, visual, publication or provider readiness.

## Run locally

Create a private JSON config outside the repo, then run:

```bash
npx tsx scripts/social-backlog-dry-run.ts /private/path/approved-config.json /private/path/backlog-receipt.json
```

The config requires a current read-only snapshot of the existing `social_topic_backlog` and `social_content_calendar_items` records. Supply `candidate_key` or `topic_key` for duplicate checks, plus `channel`, `scheduled_for`, `status` and `evidence_ready` for calendar math. A snapshot older than 24 hours fails closed. Export only the minimal fields; do not put private row content in the config. The CLI uses the local Codex SQLite registry for metadata only. Its output file is mode `0600` and should remain private until reviewed.

```json
{
  "existing_snapshot_at": "2026-12-10T12:00:00.000Z",
  "snapshot_source": "verified_export",
  "existing_backlog": [],
  "existing_calendar": [],
  "research": [],
  "approved_first_party_accomplishments": []
}
```

The source policy was approved for this lane on December 10, 2026: scan Codex metadata broadly, then use only first-party artifacts explicitly marked public-safe or shareable. Refresh local `origin/main` refs before running when current activity matters. Research receipts must be assembled from attributable public pages or approved structured evidence. Keep source URLs, observation and expiry times, comparison metrics, and calculation method in the private config. The output identifies stale or insufficient evidence for follow-up. A later integration can persist reviewed candidates through the existing backlog and calendar APIs after Captain Review and separate activation decisions.

## December 10 governed run

The [governed receipt](qa/backlog-orchestration/governed-receipt-2026-12-10.json) binds a read-only My Portfolio Supabase snapshot of 103 backlog rows and 92 calendar rows by input SHA-256. The scanner read metadata for 18 Codex project roots and 5,409 tasks. Eleven repositories had a local `origin/main` ref, six did not, and one registered root was not a Git repository. No recent commit carried the required shareable marker. No approved Claude structured export was present.

Four existing Portfolio source projections passed the public-safe and first-party proof gates: `portfolio:agent-operations-control-plane`, `portfolio:memory-calendar-and-evidence-plane`, `docs/jev-shadow/README.md`, and `lib/engagement-shadow/benchmark.ts`. All four stopped at the same missing current public research and outlier receipt. The exact review-ready candidate set was empty. Six evidence-ready slots remain unfilled; the existing planned pending calendar rows are not counted as evidence-ready. The receipt records eight blocker entries, an owner action for each, and zero side effects. A repeat run with the same snapshot produced the same candidate and blocker identities.

A subsequent [bounded public research pass](qa/backlog-orchestration/public-research-2026-12-10.json) recorded official, attributable context for all four leads with source URLs, retrieval and recheck times, topic fit, and originality boundaries. It found no current three-item public comparison cohort with usable metrics. All four remain blocked from the backlog planner; the research context is not a qualified outlier receipt and no backlog or calendar row was created.

The [bounded comparison attempt](qa/backlog-orchestration/comparison-attempt-2026-12-10.json) then checked public, topic-specific video results for the same four leads. Indexed search snippets supplied one memory-video count and two evaluation-video counts, but direct pages did not provide capture-grade metrics or comparable baselines; the evaluation counts also came from index crawls older than seven days. The human-review result lacked a view count, and the provider-gates lead had no topic-specific metric source. Each lead remains blocked with a distinct next research action. The receipt contains stable URL fingerprints and no qualified comparison item, backlog or calendar mutation, or external action.

The [MeetHub source receipt](qa/backlog-orchestration/meethub-source-2026-12-10.json) binds a public merged PR chain, exact implementation commit, public README digest, and a visually checked synthetic walkthrough by SHA-256. The committed packet uses a repository-relative artifact path; the private run config supplies the local `repository_path` for verification. The [MeetHub governed dry run](qa/backlog-orchestration/meethub-dry-run-2026-12-10.json) uses the existing read-only snapshot and qualifies exactly one internal first-party accomplishment candidate. Its proposed backlog and calendar records are review-only; neither was persisted. The claim is limited to a synthetic Digital Workplace prototype, with no live provider, OAuth, recording, customer data, deployment outcome or BCG endorsement. Five of six evidence-ready buffer slots remain unfilled. The walkthrough is an untracked local artifact, so its exact bytes and digest must remain available for any later source recheck.
