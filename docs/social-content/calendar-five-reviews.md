# Social calendar rule for Human QA

First complete [Open Brain source verification and Agent Ops production](open-brain-social-production.md). Save the final signed chain reference under `production` in the creative manifest. These five production runs must be separate from the five reviews below.

Every Portfolio calendar post must pass the following five independent reviews of the same saved creative before it can enter Human QA. This applies across channels, with or without a campaign. Planning, initial calendar authorization, collecting evidence, drafting, revision requests, holds and cancellation can happen earlier.

| Order | Reviewer | Stable agent key | Review focus |
| --- | --- | --- | --- |
| 1 | Shaka | chief-of-staff | Scope, audience and boundaries |
| 2 | Askia | research-source-register | Sources, claims and freshness |
| 3 | Nefertiti | voice-content-architect | Voice, copy and accessibility |
| 4 | Amina | strategic-narrative | Narrative and critical challenge |
| 5 | Nzinga | decision-journal | Verify the complete chain and decision boundaries |

A named reviewer, deterministic quality flag, client-provided packet or previous human approval cannot satisfy this rule. Every reviewer must return an attributable PASS on the same manifest and link to the previous raw result by SHA-256. REVISE, BLOCK, required fixes, ambiguous links, changed inputs or unavailable evidence stop promotion. Keep all release holds. Nothing in this process authorizes a provider, upload, external communication, scheduling or publication. Existing source, practitioner, privacy, visual, duplication, campaign, receipt and release checks still apply.

## Private operator workflow

Keep all inputs and output outside Git and public storage. Use an operator-only directory with mode 0700. A reviewer result and the independent Captain pins must come from separate trusted sources. Never generate pins by accepting claims from the queue, request body, or review itself.

1. Verify each reviewer identity, role, unique turn UUID, file SHA-256 and completion time against the protected task registry and original signed-in task output. Verify the media, MP4 playback, source revision, rights and hashes against the reviewed originals. Record Codex reviewer turns as such, without claiming production agent runs. Stop on missing provenance or privacy clearance.
2. Place the unchanged manifest at `DIR/manifest.json`, all reviewed files under their original relative paths, and each unchanged reviewer JSON at its pinned path. The required creative includes every `review/` file, including `review/caption.txt`, `review/alt.txt`, image, index and `review/walkthrough.mp4` for an image proposal. Include every additional verified file in the independent hash map. Paths cannot escape the directory.
3. Supply `PINS.json` separately. It contains `manifest_sha256`, `verified_file_hashes` mapping relative paths to raw lowercase SHA-256s, and exactly five ordered `runs` entries each with `agent_key`, `role`, `run_id` (verified turn UUID), `path` and `result_sha256`. Each raw result must have the same `agent_key`, `role`, `manifest_sha256`, a `verified_file_hashes` map, `reviewed_at_utc`, `prior_receipt` (null for Shaka), `verdict`, nonempty `reasons`, empty `required_fixes` and `release_holds`. Times must strictly increase. Preserve the original raw bytes.
4. For a proposed creative only, run the following offline command. All reviewers must verify the entire creative. Ancillary build and source coverage may vary if every reported file matches an independent pin. A successful proposal has `register_packet: false` and cannot be imported.

```sh
node_modules/.bin/tsx scripts/social-calendar-five-reviews.ts proposal DIR PINS.json
```

## Exact saved version

For a new saved-version review, obtain current full, unjoined, authorized calendar and queue rows as private `DIR/calendar.json` and `DIR/queue.json`. Preserve all columns, time zones and microseconds. Resolve duplicate or conflicting links first. Run the following command **before** review.

```sh
node_modules/.bin/tsx scripts/social-calendar-five-reviews.ts snapshot DIR
```

Include the resulting `snapshot_sha256` in the reviewed manifest with the full Git `source_commit`, `verified_file_hashes` and ordered `media` entries. Each entry contains `path`, the exact queue `url` and an `alt_path` pointing to the exact accessible description. Include both paths in the hash map. Use queue slide order for carousels, otherwise video then image where present. Text-only content uses an empty array. The review MP4 is always required. The caption file must exactly equal the saved post text, including newlines. Confirm that the files came from those exact media URLs. The validator hashes local bytes and makes no network requests. It cannot independently certify current hosted bytes.

Obtain five new reviews after the saved version, all covering this complete manifest and full file map. Do not convert proposal approvals into persisted approvals by changing timestamps, paths, manifests or results. Validate offline.

```sh
node_modules/.bin/tsx scripts/social-calendar-five-reviews.ts verify DIR PINS.json PRIVATE_OUTPUT.json
```

The command writes a new 0600 packet only after verification and refuses to overwrite an existing file. Its `social-calendar-five-reviews/v1` binding covers the calendar and queue IDs, exact queue version, channel, copy, CTA, media URLs and ordered hashes, alt text, review MP4, manifest, commit and relevant source fields. The queue digest excludes the RPC decision envelope. An older version is eligible only for a proven internal preparation transition with a matching pending approval and work item, unchanged creative and exact prepared-from version. Other timestamp changes require new reviews. A stale approval command can only replay an existing immutable receipt under the existing database safeguards.

## Protected registration and recovery

The migration `20261215190000_social_calendar_review_results.sql` requires separate approval and rollout. No backfill. The service role can only read. Anonymous and authenticated users have no access. The application has no intake endpoint. Only the trusted database owner can register a packet under separate authority after independently checking the original reviews, release holds, output integrity and current persisted snapshot. Use the following single parameterized statement with the protected packet bound as `$1`. Never paste creative or reviewer records into logs or a PR.

```sql
insert into public.social_calendar_review_results
  (calendar_item_id, social_content_id, content_updated_at, position, version, binding, review)
select ($1::jsonb #>> '{binding,calendar_item_id}')::uuid,
       ($1::jsonb #>> '{binding,social_content_id}')::uuid,
       $1::jsonb #>> '{binding,content_updated_at}', ord,
       $1::jsonb ->> 'version', $1::jsonb -> 'binding', value
from jsonb_array_elements($1::jsonb -> 'reviews') with ordinality t(value, ord)
```

Expect exactly five immutable rows in one transaction. Reject duplicate turns and reused result hashes. Never delete, overwrite, retry a prior publication, or re-arm a cancellation. A missing register or unverified packet blocks Human QA. Resolve the named blocker, reload the current version, then use the linked calendar or direct Social Content review. A multi-channel regeneration or bulk approval cannot substitute for a saved single-channel packet. A static calendar batch that rewrites and schedules posts must stay closed. No release handling changes are implied.
