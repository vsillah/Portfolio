# Social backlog discovery dry run

This lane prepares review candidates for the existing Social Content topic backlog and campaign calendar. It does not create another inbox or write to either table. The receipt includes proposed backlog and calendar rows for Captain Review; they are not directly persisted because the existing backlog also binds a canonical agent work item. An operator can inspect the receipt, then use the existing Social Content controls to select a topic and create a pending calendar item. Nothing in this lane calls a provider, uploads media, schedules externally, publishes, sends Slack messages or notifications, or activates production.

## Sources and approval

The local CLI reads only Codex `project_roots` and the task registry's `id`, `cwd`, and `git_sha`. It never reads rollouts, previews, prompts, transcripts, screen history, or raw app usage. A task SHA is contextual metadata; the Git commit remains the attributed source. For explicitly approved project roots, the CLI inspects recent commits reachable from the local `origin/main` tracking ref and hashes changed documents, screenshots and release files without putting their contents in the receipt. It also recognizes a PR number in a commit subject when an approved public repository URL is supplied. The configured URL must match the Git origin. Unapproved roots are counted, not scanned for candidate content.

Claude work is omitted unless a structured export is supplied with explicit approval. The export must contain the same proof, privacy and claim-boundary fields as other activities. App presence, a chat title, or an unlinked task cannot establish a topic.

Each candidate needs a public-safe classification approved by an owner, a first-party proof artifact, explicit claim boundaries, a fresh public research receipt with source title, attribution and capture digest, and three public comparable URLs with view counts, baseline counts and capture digests. At least one comparable must reach 2× its baseline. Research receipts expire within seven days. Missing or stale evidence produces a blocker and owner action; it never becomes an implicit claim.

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
  "existing_backlog": [],
  "existing_calendar": [],
  "research": [],
  "projects": [
    {
      "path": "/Users/vambahsillah/Projects/Portfolio",
      "public_commit_titles_approved": false,
      "public_repo_url": "https://github.com/vsillah/Portfolio",
      "privacy_approved_by": "",
      "claim_boundaries": ["Implementation only; no customer or performance claim."],
      "channel": "linkedin"
    }
  ]
}
```

The example deliberately grants no project approval. An owner must decide which roots have public-safe commit titles and record their name in `privacy_approved_by`. Refresh `origin/main` before running when current activity matters. Research receipts must be assembled from attributable public pages or approved structured evidence. Do not use raw private chats or screen history to fill them. Keep source URLs, observation and expiry times, comparison metrics, and calculation method in the private config. The output identifies stale or insufficient evidence for follow-up. A later integration can persist reviewed candidates through the existing backlog and calendar APIs after Captain Review and separate activation decisions.
