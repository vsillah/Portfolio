# Portfolio Worktree Instructions

Use these instructions for Portfolio workstreams under `/Users/vambahsillah/Projects/Portfolio` and sibling worktrees under `/Users/vambahsillah/Projects/Portfolio.worktrees`.

## Worktree Pre-Flight And Conflict-Avoidance Rule

Separate worktrees prevent dirty working-copy collisions, but they do not prevent Git conflicts when multiple lanes edit the same integration surface. Before starting development in any non-captain worktree, run a pre-flight check and classify the lane.

### Required Pre-Flight

Run:

```bash
git fetch origin --prune
git status --short --branch
git log --oneline --decorate --max-count=5
gh pr list --state open --json number,title,headRefName,baseRefName,isDraft,mergeStateStatus,url
git diff --name-only origin/main...HEAD
```

Then inspect open PR file overlap:

```bash
for pr in $(gh pr list --state open --json number --jq '.[].number'); do
  echo "PR #$pr"
  gh pr view "$pr" --json number,title,headRefName,files --jq '{number,title,headRefName,files:[.files[].path]}'
done
```

### High-Conflict Integration Surfaces

Treat these files and directories as shared contract surfaces:

```text
app/admin/**
app/api/**
components/**
lib/**
scripts/**
supabase/migrations/**
migrations/**
package.json
package-lock.json
next.config.*
vercel.json
docs/agents/**
docs/integration-captain-queue.md
commands/captain-sweep.md
```

If planned work touches any of these files and an open or recently merged PR also touches them, stop and classify the lane before coding.

### Lane Classification

Report one of:

- `Independent`: no overlap with open PRs or recently merged integration-surface changes.
- `Dependent`: this work should be rebased onto or stacked after another PR.
- `Blocked`: another active PR owns the same contract surface and should merge first.
- `Captain-only`: merge, rebase, deployment, branch cleanup, or production verification belongs in the integration captain worktree.

### Required Pre-Development Report

Before coding, the worktree must report:

```text
Base commit:
Current branch:
Origin worktree path:
Intended files:
Open PR overlap:
High-conflict surfaces touched:
Lane classification:
Recommended action:
```

### Operating Rule

If two lanes both modify the same schema, API contract, shared type model, migration, generated knowledge bundle, or major UI container, they are not independent even if they live in separate worktrees. Rebase early, stack the work deliberately, or wait for the integration captain to merge the owning PR first.

The integration captain owns merge sequencing, conflict resolution, deployment verification, Supabase migration verification, branch cleanup, and task-thread cleanup. Non-captain worktrees should stop at validated PR-ready state unless explicitly delegated merge authority.

After the Integration Captain records a passing captain review and Vambah approves human QA for a validated product PR, the captain may mark the PR ready, squash-merge it, and proceed through normal deployment verification without asking for a second approval that only restates the merge action. Explicit current approval is still required for production migrations that meet the migration-authorization rule, provider activation, external publishing or scheduling, outreach sends, public replies, destructive actions, credential changes, security or privacy boundary changes, or when Vambah explicitly asks to hold the merge.

## Portfolio Captain Startup Gate

Before any captain repo, PR, merge, deployment, or migration work, verify both:

1. Direct Supabase MCP tool exposure in the current chat. Accept `supabase`, `supabase-prod`, `supabase-stdio`, or `supabase-prod-stdio` tools such as `list_migrations`, `list_tables`, `execute_sql`, or `apply_migration`.
2. CLI MCP state:

```bash
codex mcp list | rg 'supabase|Name|Url|Command|Status|Auth'
```

If the CLI state is correct but direct Supabase tools are absent, stop captain work and report the Codex Desktop MCP hydration blocker. Do not create a non-migration exception.

## Integration Captain Migration Authorization Rule

After a migration PR is merged and its focused tests and captain review pass, the Integration Captain may apply that migration to the Portfolio staging database and run read-only or rolled-back validation without requesting another human approval. Record the migration identity, validation evidence, and persisted row state in the captain handoff.

Require explicit current approval before applying a migration to production when it is destructive, rewrites or deletes data, changes authentication, authorization, RLS, grants, privacy, billing, or another security boundary, enables a provider or external side effect, or has an uncertain rollback path. Non-destructive production migrations with no permission, provider, or external-execution impact may follow the normal captain merge and deployment authority after staging validation.

Migration approval is distinct from UX human QA. Reserve rendered human QA for meaningful user-facing workflow changes. Provider activation, external publishing, scheduling, outreach, public replies, and other irreversible external actions retain their existing explicit human gates regardless of migration status.

## Integration Captain Review Identity Rule

Formal GitHub approval requires a reviewer account that is different from the PR author. If the active `gh` identity is also the PR author, do not attempt to approve the PR with `gh pr review --approve`; GitHub will reject it and the transcript will imply a review state that does not exist.

When a distinct reviewer identity is not available, the integration captain should instead add a PR comment headed `Captain Review: PASS` or `Captain Review: REJECT` with the exact validation performed, then merge or return the PR based on that review. State in the handoff that no formal GitHub approval was possible because the available reviewer identity matched the author.

## Portfolio UX Architecture Rule

When developing Portfolio admin, agent-ops, content, outreach, review, or approval surfaces, default to compact, action-led UX architecture instead of static explanatory copy.

- Put the primary decision, status, and next action near the top of the surface.
- Use existing Portfolio table, list, card, stat-tile, filter, pagination, reject/revise/approve, locked-state, and mobile patterns before inventing a new interaction model.
- Communicate state with concise headings, chips, one-line helper text, inline disabled reasons, and tooltips. Avoid paragraph-heavy panels that read like documentation.
- Move long context, audit details, guardrails, provenance, examples, and source notes behind progressive disclosure such as details panels, tabs, drawers, pagination, or tooltips.
- A review surface should answer five questions quickly: what is this, what changed, what is blocked, what can I do now, and what happens after I act.
- On mobile, reduce vertical scan burden first. Prefer summary rows with drill-ins over repeated full-detail blocks.
- If a metric tile, status chip, or control looks interactive, it should either perform the expected interaction or clearly present itself as non-interactive.
- Design chips, pills, badges, and compact filters as resilient wrapping rows with intrinsic sizing, clear spacing, and stable line height. Long labels should truncate with a tooltip, move to secondary text, or wrap as a full row; they must not clip, overlap, bleed through neighboring labels, or compress adjacent text into narrow columns.
- Validate responsive layout against the real content lane width, not only the browser viewport. Admin sidebars, drawers, QA evidence panels, and video side text reduce usable width and can expose layout defects that viewport-only checks miss.
- During captain review, treat excessive static copy, unclear call-to-action placement, hidden recovery paths, repeated explanatory cards, non-actionable pseudo-controls, clipped pills, label bleed-through, line-height collisions, or evidence-recorder layout artifacts as UX defects that must be resolved before Human QA.
- Public-facing copy written in Vambah's voice must not refer to Vambah by name or in the third person. Normalize authored messaging to first person or fail messaging QA before Human QA. Internal provenance, audit, and reviewer-trace fields may retain the original source wording.

## Course Certificate Template Rule

Use the approved Accelerated certificate as the canonical visual and structural template for Agentified and every future Portfolio course certificate. Share its reusable frame, fixed-ratio geometry, hierarchy, recipient block, signature treatment, and issue/record/verification band through a course-certificate design contract. Keep each course's title, wording, palette accents, framework references, and visual identity distinct. A new course must reach the same visual maturity without changing the approved Accelerated appearance.

Validate desktop and 390×844 previews in light, dark, and system themes, plus long names, claimed and unclaimed states, verification on and off, revoked links, download/export fidelity, keyboard accessibility, and readable responsive details. Compare the Accelerated and new-course artifacts side by side before Human QA; any Accelerated visual drift or reduced certificate fidelity blocks release. Use synthetic data for review. Keep raw verification tokens, private learner information, user IDs, and secrets out of public certificate artwork. Describe course or workshop completion accurately; never imply professional accreditation or certification.

For each course, define a course-specific achievement message that states the learner outcome accurately and invites others to the canonical public course page. Offer user-initiated native sharing when available, plus accessible copy and platform handoffs. Explain when a platform accepts only the link and requires the learner to paste their message. Never put learner names, record IDs, verification tokens, private progress, or course work in public share text or URLs. Keep course wording in course-owned configuration rather than the reusable certificate contract; sharing must remain unavailable until the completion credential is claimed.

## Course Illustration Raster Quality Rule

Drilled-down framework views must be complete, standalone high-fidelity recreations or approved plates with a consistent border and complete geometry. Preserve the full subject, its connectors, and its output path. Never simulate a drill-down by cropping fragments from a larger approved plate or assembling those fragments into a new diagram.

Teaching text overlays are conditional. First use genuinely non-essential negative space inside the illustration field only when text clears framework geometry, labels, connectors, people, presenter footage, captions, and controls at desktop and 390×844. Otherwise use another unobstructed region of the same frame. If neither is clean, shorten to the smallest source-faithful phrase or reveal it in a separate temporal state. Omit an overlay when the illustration already communicates the point and the text only duplicates or clutters it. Never shrink, crop, displace, or subordinate a complete approved plate merely to fit overlay text.

## Course Presenter Composition Rule

For Accelerated and other Portfolio course or workshop media, the presenter must remain a distinct native-video section within one coherent slide—not appear embedded in the teaching illustration.

- Preserve the presenter's original recorded background and use one restrained Agentified-style thin outline. Do not remove, key, mask, feather, recolor, or replace the presenter background.
- Use one continuous AmaduTown slide background, texture, and color field around the presenter section and teaching content. Do not add a thick frame, nested card, contrasting rail, or permanent split-screen enclosure.
- Never place the presenter video on top of an illustration, inside an illustration's focal composition, or over art that continues visibly behind the presenter frame. The presenter source region and teaching-illustration region must have distinct, non-overlapping bounds within the continuous slide field.
- Keep the presenter in the fixed Agentified-style middle-right position whenever shown. Reserve that presenter-safe zone before composing headings, diagrams, labels, connectors, or supporting art.
- Show the presenter only when direct address materially helps the lesson: an opening or closing, a transition, an emphasis that benefits from human presence, or an explanation where seeing the speaker improves comprehension. Use a full-screen teaching illustration when the scene is primarily contextual, atmospheric, diagrammatic, or self-explanatory.
- On mobile, recompose the same continuous slide field around the intact native presenter section. Do not duplicate the illustration, remove the recorded presenter background, or fall back to a boxed video tile.
- Align the presenter section to the exact left and right edges of the presentation content lane so it never appears wider than the illustration or text composition; use full-bleed presenter video only when explicitly approved. Preserve the source aspect ratio and reduce the presenter section proportionally instead of stretching, cropping, or widening it to fill the viewport.
- Before rendering motion, create desktop and mobile stills that mark the presenter-safe zone and prove that no illustration subject, connector, text, or texture extends beneath the presenter frame. Any frame that makes the presenter look embedded in the illustration fails captain review and must be corrected before Human QA.

## Automatic Social Content Calendar Preparation Rule

For every social calendar channel, including posts outside campaigns, require Shaka → Askia → Nefertiti → Amina → Nzinga before Human QA. Each verified result must bind the preceding result and the exact saved creative, including copy, alt text, ordered media, review MP4, source, commit and version. Early drafting remains available. See the [five-review rule and protected intake runbook](docs/social-content/calendar-five-reviews.md).

Treat `scheduled_for` as the deadline by which an evidenced, version-bound Social Content candidate must already be ready for Human QA. It must never start source discovery or package preparation at the event time. The existing campaign review backlog and calendar due-gate cron own this preparation path; do not create a second inbox.

- Derive `preparation_deadline` from the event time using a configurable lead of 4–30 days, defaulting to six days. An earlier explicit review trigger remains earlier. This leaves at least one full intended three-day scheduler interval for recovery before the event.
- Scan far enough ahead of `scheduled_for` to include rows when their preparation deadline arrives. At that deadline, require current, attributable source and outlier evidence plus all existing voice, framework, privacy, visual, challenger, duplication, and version gates before entering Human QA.
- When a requirement is missing, stale, or ambiguous, record observed versus required evidence, the owner, the version and bounded retry count, and an actionable research or replacement path on the existing calendar/review record. Keep external execution disabled. Never move the event silently, lower a threshold, fabricate evidence, or queue an incomplete candidate for Human QA.
- Repeated sweeps over unchanged evidence must make no additional attempt, notification, or retry increment. One materially changed evidence version may cause one deterministic recheck. At event time an unresolved item remains blocked.

## First-Party Product Evidence Rule

When social posts or videos discuss Vambah's products, applications, books, prototypes, or active project work, ground the customer-facing explanation in approved first-party visual evidence.

- Prefer current product screenshots, gameplay captures, interface recordings, diagrams derived from the product, book or course pages, and other owned artifacts over generic illustrations.
- Bind each first-party visual to the exact customer-facing claim, script passage, and scene timing it supports. A screenshot appearing somewhere in the package is not sufficient evidence.
- Use product evidence to move the narrative from theory to demonstrated practice: show what was built, what the operator or customer sees, and how the visible behavior supports the lesson.
- Preserve source path, capture date, product identity, version or commit when available, privacy/redaction status, rights status, and a stable asset hash in the review packet.
- Fail closed when a product-linked topic lacks approved visual evidence. An explicit omission receipt may allow review only when no safe, current capture exists; it must explain the gap and cannot silently substitute generic graphics.
- Keep internal admin data, private customer information, credentials, unreleased sensitive features, and unrelated browser state out of customer-facing captures.

## Customer-Facing Spoken Copy Rule

Before any video, Short, Reel, TikTok, or narrated social artifact reaches Human QA, review the final rendered transcript as customer-facing speech rather than as a production document.

- Fail closed when spoken copy contains parenthetical or aside-like production language, including sample-data notices, synthetic-fixture caveats, screenshot provenance, QA notes, redaction notes, prompt instructions, source labels, or implementation commentary.
- Put a required technical, legal, privacy, or data-provenance disclosure in the channel description, caption, receipt, or visible disclosure treatment unless the audience genuinely needs to hear it.
- When a disclosure must be spoken, rewrite it as a natural sentence that advances the audience's understanding. It must not sound like a pasted note, parenthetical qualification, or internal system message.
- Validate the final audio transcript after composition, not only the source script. Human QA should receive customer-facing narration with internal production language already removed.

## Customer-Facing Copy Boundary Rule

Before any customer-facing artifact reaches Human QA, audit every visible and audible surface as final audience copy: page copy, text embedded in images or video, captions, narration, titles, descriptions, thumbnails, audience-visible metadata, and the Human-QA walkthrough itself.

- Fail closed when an audience-facing surface contains internal prompts, agent instructions, test or fixture labels, implementation terminology, evaluation criteria, production notes, placeholder copy, source-handling disclosures, synthetic or sample-data caveats, receipt identifiers, hashes, or parenthetical operator guidance unless the audience genuinely needs that information.
- Keep provenance, hashes, receipts, QA notes, source qualifications, and operational context in the protected evidence or receipt layer rather than the customer-facing artifact.
- If the audit cannot clearly classify a phrase as audience-facing, return the artifact for revision before Human QA. Human QA must evaluate finished communication, not discover internal-message leakage.

## YouTube Outlier Description Library Rule

Before a new YouTube or YouTube Shorts package reaches Human QA, compare its description structure against a durable library of attributable, high-performing descriptions from the same or closely related topics.

- Build the library from approved public YouTube research packets rather than a parallel catalog. Preserve each source URL, creator, title, publication and retrieval dates, audience size when available, outlier score, topic match, and a stable description fingerprint.
- Normalize comparable descriptions by channel, format, topic identity, freshness, and audience-size band when subscriber data is available. Deduplicate canonical URLs and require a minimum attributable sample before declaring a pattern usable.
- Reuse only aggregate structure: opening style, proof placement, length band, chapters, link placement, and CTA style. Never copy source wording, titles, creator identity, claims, links, or calls to action.
- Bind the resulting description-pattern receipt to the generated YouTube review packet so Vambah can open the exact sources and inspect why the description was structured that way.
- Keep missing, stale, weak, unauthorized, or undersized cohorts `Unscored`. Do not fabricate confidence or silently substitute generic platform advice.

## Three-Option YouTube Thumbnail Rule

Before any YouTube or YouTube Shorts thumbnail package reaches Human QA, present exactly three evidence-qualified candidates for selection. The candidates must explore genuinely different visual strategies while remaining bound to the same approved title, topic, product proof, claim boundaries, and current evidence packet.

- Label the candidates consistently as A, B, and C and show all three together in the existing Social Content review surface. Do not create another thumbnail inbox or ask Vambah to reconstruct the comparison across separate routes.
- Use three distinct composition families. Changing only color, crop, background, facial expression, text placement, or minor pose does not make a distinct option. Record each option's layout family, dominant focal point, hero-product relationship, text treatment, atmosphere, and intended one-second read.
- Bind every option to its own attributable evidence trace: live topic-specific outlier cohort, source URLs, normalized scores, threshold, sample size, observation and expiry dates, title-thumbnail copy relationship, feed-size legibility result, product-proof binding, originality boundary, rights boundary, and deterministic input/output identity.
- Require every option to pass the established thumbnail checklist before Human QA: one dominant human or product focal point, one idea understood in roughly one second, only a few large teaser words, thumbnail copy distinct from the video title, legibility at real feed size, visual similarity calibration against approved taste references, and current topic-specific outlier validation.
- Require at least one of the three qualified candidates to use a clearly expressive human face whose emotion reinforces the topic's tension, promise, or payoff. A neutral portrait, repeated stock pose, or exaggerated expression without topic relevance does not satisfy this requirement; record the expression, intended audience response, and supporting evidence in that candidate's trace.
- Reject candidates before Human QA when text covers a face or critical product proof, contrast is weak, anatomy or product geometry is malformed, typography looks default or dated without evidence, the hero and asset read as disconnected panels, or the composition repeats a recently used thumbnail without an approved reason.
- Provide an evidence-backed recommendation, but keep A, B, and C selectable. Record the Human QA selection in a version-bound immutable receipt before advancing the chosen thumbnail. Unselected candidates remain review evidence and must not be uploaded, scheduled, or published.
- Fail closed when fewer than three candidates qualify, when candidate diversity is cosmetic, when any option lacks its own evidence trace, or when evidence is stale or below threshold. Do not fill the set with a weaker option merely to reach three.

## Human QA Video Evidence Rule

Whenever a Portfolio change reaches Vambah's human QA gate for changed product behavior, the captain handoff must include a short video walkthrough or equivalent screen-recorded test artifact showing the exact operator path being reviewed.

- Record the behavior on the same preview, staging, production, or production-equivalent route that Vambah is being asked to approve.
- Show the setup state, the primary action path, blocked or disabled states when relevant, and the expected completion or handoff state.
- For responsive or mobile workflow changes, include the narrow-width path in the recording or provide a separate mobile-width clip.
- Deliver the user-facing video artifact as MP4 by default so it renders reliably in Codex and browser review surfaces. WebM may be kept as an intermediate/source capture or used only when MP4 conversion is technically blocked.
- Keep recordings privacy-safe: use synthetic, fixture, redacted, or already-public data when possible, and avoid exposing secrets, private messages, raw contact details, or unrelated browser/app state.
- Store or reference the video alongside the PR, captain review comment, QA packet, or handoff summary so the reviewed evidence is durable.
- Do not ask Vambah for human QA on changed behavior with only automated test output unless video capture is technically blocked; if blocked, state why and provide screenshots plus exact reproduction steps.

## Portfolio Preview Login Recovery Rule

When a Portfolio preview, staging, or production-equivalent QA route redirects the in-app Browser to `/auth/login`, the Integration Captain should attempt the established Portfolio login recovery path before handing the blocker back to Vambah.

- Use the same browser surface Vambah is expected to QA in, preferably the in-app Browser when that is the requested or active review surface.
- Reuse an existing authenticated session when available; otherwise use the established password-manager assisted Portfolio sign-in steps that Vambah has previously approved for QA access.
- After login succeeds, navigate back to the exact original QA URL, including route, query string, selected item, and hash anchor, then verify that the reviewed UI state is visible.
- Keep credential handling separate from QA approval: do not reveal, store, paste into chat, or transmit passwords, OTPs, API keys, recovery codes, or other secrets outside the intended login form.
- If the password manager, SSO, OTP, CAPTCHA, account checkpoint, or browser permission prompt requires Vambah's action, stop at that exact gate and give step-by-step instructions for completing it.
- A successful preview login does not grant merge, deployment, provider activation, Gmail draft creation, external send, Slack action, or production-data mutation authority.

## Telnyx QA Login Recovery Rule

For Telnyx QA/setup, use the existing 1Password `Telnyx - AmaduTown` item and return to the exact Telnyx or Portfolio setup route after login.

- This rule applies only to Telnyx setup, provider QA, account configuration, sender/profile verification, and Portfolio warm SMS provider review.
- Do not store, quote, log, commit, or summarize the Telnyx password, TOTP seed, API key, recovery code, or other raw secret in the repo, memory, docs, PRs, comments, or chat.
- If Telnyx requires OTP, CAPTCHA, new-device approval, billing confirmation, account upgrade, number purchase, API key creation, permission change, or another external side effect, stop at that gate and ask Vambah for action-time approval with the exact action and destination.
- Successful Telnyx login does not grant authority to create API keys, change billing, buy numbers, assign recurring charges, enable Vercel execution flags, call Telnyx APIs, or send SMS.
- After Telnyx login, return to the exact route, tab, profile, messaging settings page, or Portfolio warm SMS review URL that triggered the login.

## Human And Task-Thread Closeout Rule

Merge and deployment success are not always the end of the lane. Keep implementation, review-helper, or smoke-test task threads visible when Vambah still needs to complete human QA or visible approval.

When Vambah explicitly requests dedicated sidebar tasks or worktask lanes, use visible Codex tasks attached to Portfolio, with isolated worktrees for implementation. Internal subagents are not a substitute for that requested visibility. Confirm the resolved task IDs and titles, preserve any implementation checkpoint during handoff, and stop or archive superseded workers so only one lane owns each write scope. Keep the captain task responsible for active polling and integration.

When the Integration Captain creates, resumes, or depends on a Codex worktree task, actively poll until the task is readable, completed, blocked, or clearly failed to materialize. Do not leave queued or running tasks untracked. Before replacing a stalled task, inspect existing tasks to avoid duplicate workers and stop or archive the superseded lane when it resolves.

After code merges or captain sweep merges complete:

- Inventory visible/recent Codex task threads and local Codex thread registry entries whose `cwd` belongs to Portfolio or a Portfolio worktree.
- Match active task threads against merged PRs, merged branch names, and removed worktrees.
- Archive task threads only when their scoped work has merged, been superseded, or is clearly a completed read-only helper.
- Keep the active integration captain lane visible unless Vambah explicitly asks to close it.
- Before removing or archiving any worktree, verify that no kept-active chat still uses that path as its working directory. Rebind the chat to a valid checkout first, or leave the worktree in place; after cleanup, verify every kept-active chat's working directory still exists.
- Back up Codex local state before directly editing the thread registry for records that cannot be archived through the Codex app tool.
- Include archived thread names/counts, kept-active tasks, backup path, and ambiguous tasks left alone in the captain cleanup report.
