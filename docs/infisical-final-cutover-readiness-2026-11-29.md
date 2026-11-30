# Portfolio Infisical final cutover readiness

Status: **blocked at owner and action-time migration authority**. This packet is value-free. It records captain-supplied aggregate evidence and a synthetic qualification contract; it does not attest to real cutover parity.

## Scope and source register

Base `a691372a51fc6dd034576c38ec59b4d41c271915`; branch `codex/infisical-final-cutover-readiness`. PR #1378 is already merged and is not reused. This lane adds only a synthetic harness, tests, fixture, and this register. The existing credential broker, runtime, CI, Vercel, Infisical, n8n, and provider settings are unchanged.

The following counts are **captain observations supplied to this lane**, not a fresh provider query. Names can overlap within and between providers, so these counts must not be added into a unique-credential total.

| Source/environment | Observed records or variables | Exact-name overlap | Value status |
| --- | ---: | ---: | --- |
| 1Password Portfolio dev | 100 | 34 with Infisical dev | All 34 compared values mismatched in the captain's in-process hash-only check. |
| 1Password Portfolio staging | 6 | Not established | Unknown. |
| 1Password Portfolio prod | 15 | Not established | Unknown. |
| Infisical `/portfolio` dev | 34 | 34 with 1Password dev | Source authority or rotation status unresolved. |
| Infisical `/portfolio` staging | 37 | Not established | Unknown. |
| Infisical `/portfolio` prod | 34 | 28 names with Vercel production | Value parity unverified. |
| Vercel production | 102 | 28 names with Infisical prod | Value parity and dependent sinks unverified. |
| Vercel preview | 43 | 13 names with Infisical staging | Value parity and dependent sinks unverified. |

Aggregate source counts: **1Password 121**, **Infisical 105**, **Vercel 145**. The 34 development mismatches are a hard block: matching names do not establish a migration. Rotation candidates ending in `_NEXT` remain separate records and cannot satisfy the current-name parity gate.

Repository references, CI workflows, n8n variable aliases, and approved runtime sinks are additional inventory surfaces. The synthetic harness accepts name/category observations from `1password`, `infisical`, `vercel-production`, `vercel-preview`, `repository`, `ci`, and `runtime`; CI/runtime observations require an explicit `approvedSurface` marker. No live source connector is enabled in this lane.

## Classification and proposed manifest

Every observed record must be classified as one of: active runtime secret; restricted human-runtime credential; public/non-secret configuration; rotation or supersession candidate; unrelated cross-project record; or unresolved. Public identifiers, feature flags, and URLs require explicit classification. A URL carrying a credential is a secret; a public URL is configuration. No bulk copy by naming pattern is permitted.

The captain identified **four exact-name absent references**, **one additional QA reference with unresolved presence**, and **seven credential families whose exact member names and counts remain unresolved**:

| Reference or family | Count known | Proposed category | Destination and access gate |
| --- | ---: | --- | --- |
| `LINKEDIN_COOKIE`, `GMAIL_APP_PASSWORD`, `ADMIN_E2E_PASSWORD` | 3 exact absent | Restricted human-runtime | Proposed `dev|staging|prod:/portfolio/restricted-human-runtime`, only in environments where each is genuinely used. Exclude `portfolio-automation-readonly` and every CI/agent identity. Human or specifically approved runtime principal only. |
| `CALENDLY_WEBHOOK_SIGNING_KEY` | 1 exact absent | Active runtime secret | Proposed exact environment under `/portfolio`; owner and webhook sink must be verified. |
| `ADMIN_E2E_EMAIL` | 1 exact, presence unknown | Restricted QA identity reference | Same restricted compartment if it is retained; confirm whether this non-secret identifier belongs beside the password. |
| Slack and n8n secret-bearing webhook URLs | 2 families; member counts unknown | Active runtime secret | Enumerate exact names, owners, workflows, sinks, and per-workflow readers before choosing paths. |
| YouTube, TikTok, and X OAuth material | 3 families; member counts unknown | Restricted human-runtime candidate | Enumerate tokens, client credentials, and refresh/recovery records separately; no CI or agent read by default. |
| Telnyx material and Portfolio Agent Ops credentials | 2 families; member counts unknown | Unresolved until owner and execution scope are known | Enumerate exact names and active sinks; keep provider/send gates locked. |

Manifest aggregate at this checkpoint: **4 exact confirmed-absent references, 1 exact unresolved-presence reference, 7 unresolved families, 0 transfer-qualified records**. This is a lower bound, not a complete migration list. Each family must expand into exact environment-qualified entries before an action-time transfer request. Cross-project records for Toastmasters, Trumpet Trainer, KinFlo, ReversR, and Beantown Toastmasters are excluded from Portfolio transfer; recommend relocation to their owning projects after separate review. Their record counts are not established here.

For **every** in-scope environment-qualified entry, the final manifest must bind: authoritative owner and source; exact destination project/environment/path; reader and writer principals; value equivalence (`match`, `mismatch` with approved rotation receipt, or `unreadable`); all dependent Vercel/n8n/Supabase/local/CI sinks and verification receipts; rollback to the previous sink binding; and an explicit 1Password retain or delete-after-proven-parity decision. `undecided` blocks cutover. Retain 1Password records by default; deletion requires a separate exact authority after parity.

## Restricted human-runtime compartment

The proposed compartment is `/portfolio/restricted-human-runtime` within each explicitly authorized Infisical environment. Its deny-by-default policy excludes `portfolio-automation-readonly`, GitHub CI identities, and all agent identities. A human principal or narrowly named runtime service may be added only with an owner-approved need and exact reference list. No inherited `/portfolio` read permission may grant access to the restricted path. Qualification must verify effective permissions, including group, inherited, and service-token grants, not merely the intended role name. This packet makes no Infisical permission change.

## Synthetic qualification harness

Run the local example without provider access:

```bash
node --import tsx scripts/infisical-cutover-reconcile.ts --synthetic-fixture scripts/fixtures/infisical-cutover.synthetic.json
```

The CLI accepts only a fixture marked `synthetic: true`, rejects extra fields such as `value`, and emits source/category counts, blocker counts, and a `syntheticGatePass` flag. It never emits input names, values, hashes, JWTs, or receipts. A pure reference extractor recognizes `process.env`, GitHub `secrets`, and n8n `$env` syntax and returns names only. The exported equality helper hashes two in-memory **synthetic** strings and returns only `match`, `mismatch`, or `unreadable`; it zeroes digest buffers. No provider read, value file, network call, or hosted write is part of this tool.

The synthetic OIDC check requires the GitHub issuer, exact `infisical-portfolio` audience, exact non-wildcard `repo:vsillah/Portfolio:ref:refs/heads/<branch>` subject, and a short unexpired lifetime. This only tests the contract. The existing hosted JWT identity, GitHub workflow permissions, audience, subject allow-list, and effective Infisical scope remain unqualified. `id-token: write` is not present in the tracked workflows inspected for this lane; adding it or binding the hosted identity is a separate gate.

The harness fails closed on missing destination, duplicate or unmatched manifest entries, source older than 30 days, ambiguous owner, unresolved authority, mismatch without rotation receipt, unreadable parity, restricted overprivilege or unverified effective readers, unverified or omitted observed sink, missing rollback or retention decision, unresolved observations, and unqualified OIDC. A passing synthetic fixture has no bearing on the current live state.

## Exact owner and action-time gate

Before any real transfer, the owner must approve a bounded per-record packet containing **names only** with: source item and environment, confirmed owner, authoritative-value decision or approved rotation receipt for each mismatch, exact Infisical destination environment/path, named readers and writers, dependent sink list, validation method, rollback method, 1Password retention choice, and a stop condition for any mismatch, missing value, excess privilege, or unverifiable sink. The packet must also identify the operator and action window. No credential value belongs in the approval message or PR.

Suggested authorization template after the complete manifest is reviewed:

> Approve only the named Portfolio credential entries in manifest `<version/hash>` for action window `<date/time>`, from the listed authoritative source records to the exact Infisical project `b2634763-ea1d-448c-bf80-fccf6bb8e4a7`, environments and paths shown, with the listed reader/writer policy. Permit value transfer only for entries with owner confirmation and equivalence or an approved rotation receipt. Verify each dependent sink before cutover; retain every 1Password record. Stop without retry on missing or mismatched evidence, overprivilege, failed sink verification, or a changed manifest. Do not activate providers, publish, send, deploy, modify unrelated hosted settings, or delete records.

Until exact entries, effective permissions, and sink checks are reviewable, the request is **not ready to send**. The next gate is owner classification of the unresolved records and a complete manifest. Any later transfer or hosted setting change requires this fresh action-time approval; this repository PR grants none.
