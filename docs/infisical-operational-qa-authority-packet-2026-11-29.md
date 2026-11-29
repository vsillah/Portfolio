# Portfolio Infisical operational and QA migration gate

Status: **partial repository completion; live QA binding remains gated** (2026-11-29). No credential was read, copied, rotated, deleted, or written by this lane.

## Preflight and ownership

- Base: `origin/main` at `e6be8b878b3fe722763dd96307fbfdeb4afdc3d2`.
- Development branch: `codex/portfolio-infisical-qa-migration` in `/Users/vambahsillah/.codex/worktrees/e4f4/Portfolio`.
- Open PR #1271 owns `middleware.ts` and `middleware.test.ts` for the n8n ingest transition. Open PR #1241 owns shared `app/api`, `lib`, and package surfaces. This lane must not change those contracts without captain sequencing.
- Metadata-only Infisical CLI folder checks succeeded for project `b2634763-ea1d-448c-bf80-fccf6bb8e4a7`, path `/portfolio`, in `dev`, `staging`, and `prod`. Folder access does **not** establish key presence, read scope, machine identity, or CI access.
- Both Vercel project records were inspected without reading environment values: `portfolio` (`prj_xry54F61KSuQZVzwMy8QYexCjm5P`) and `portfolio-staging` (`prj_4AtPwyzeGEPWaqxlAmf7A28yQj1S`). Their latest deployment records reported `READY`; that is not authenticated QA or secret parity proof.

## Current dependency inventory

| Surface | Current reference or behavior | Gate |
| --- | --- | --- |
| Application runtime | `docs/credential-inventory.json` maps 41 machine secrets to Infisical and 2 (`LINKEDIN_COOKIE`, `GMAIL_APP_PASSWORD`) to 1Password. Vercel, n8n, Supabase, and local env are runtime sinks. | Human credential ownership and runtime use must be decided before remapping. |
| Credential broker | `scripts/credential-broker.ts` has one direct `op item get` resolver and one Infisical resolver. `smoke --require-provider-access` checks both providers. | Keep existing human-credential route until a separately authorized boundary change; routine machine-secret checks must not silently fall back. |
| Agentified outline loop | The former `run-fable5-outline-loop-with-1password.sh` had one direct `op read` fallback for `ANTHROPIC_API_KEY`. It is replaced by `run-fable5-outline-loop-with-infisical.sh`, which requires an explicit environment and the inventory binding. | A live run remains blocked until identity and key-name parity are proven. |
| Admin validation | `scripts/save-storyboard-auth.ts` reads `ADMIN_E2E_EMAIL` and `ADMIN_E2E_PASSWORD` from process env or `.env.local`, then writes a gitignored Playwright session. `scripts/save-admin-auth.ts` uses that flow. Neither QA identity is in the inventory. | Identify the approved QA account and secret ownership; decide whether session persistence is allowed under the requested zero-credential-persistence rule. |
| Preview and captain QA | `scripts/vercel-validation-env.ts` can fetch `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and Vercel bypass material through Vercel API. `scripts/vercel-preview-admin-qa.ts` and `playwright.config.ts` use a persisted auth state. Those three references are not in the inventory. | Bind project, target, and environment explicitly; avoid an implicit local-env or Vercel-value fallback after cutover. |
| CI/CD | Tracked `.github/workflows` has no direct 1Password CLI invocation. `database-health-check.yml` uses a GitHub secret reference for `NEXT_PUBLIC_SUPABASE_URL`. | Verify the intended CI identity and least-privilege read scope before changing jobs or GitHub settings. |
| n8n | Tracked exports and `scripts/check-n8n-secrets.sh` use env/variable references; no direct 1Password CLI invocation found. Staging `STAG_*` aliases are documented in `docs/infisical-secret-map.md`. | Verify alias parity by names and metadata only; PR #1271 owns ingest middleware. |
| Documentation and agent runbooks | `docs/admin-validation-auth.md` allows 1Password or another source; `AGENTS.md` and the Firespring runbook retain human-login use of 1Password. Other historical docs mention the provider. | Update operational wording only after the actual QA path is verified. Human-login guidance is a distinct boundary. |

Tracked executable direct 1Password CLI retrieval points: **2 before, 1 after** (the broker's human-credential route remains). Tracked inventory records with 1Password as source of truth: **2 before, 2 after**. Five QA/preview reference names (`ADMIN_E2E_EMAIL`, `ADMIN_E2E_PASSWORD`, `VERCEL_AUTOMATION_BYPASS_SECRET`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`) are **unmapped before and after**. These are counts of tracked repository references, not proof of hosted configuration. One machine-secret launcher was migrated; admin QA and hosted parity were not.

## Bounded authority needed for implementation

Confirm the following reference-only bindings, without supplying values:

1. Destination for routine machine-secret reads: Infisical project `b2634763-ea1d-448c-bf80-fccf6bb8e4a7`, exact path `/portfolio`, with explicit `dev`, `staging`, or `prod` selection. Confirm the local and CI machine identities, read-only scope for each environment, and whether imported/personal overrides are prohibited.
2. Confirm that `ANTHROPIC_API_KEY` exists under the required environment(s) and that the agentified loop's identity may read it. No provider activation or new Anthropic execution is authorized by this confirmation.
3. Decide the source and destination references for `ADMIN_E2E_EMAIL`, `ADMIN_E2E_PASSWORD`, and `VERCEL_AUTOMATION_BYPASS_SECRET`; identify which are QA-only and which are tied to each Vercel project. Confirm whether `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` should remain Vercel-derived public configuration or move to Infisical references. Confirm the `portfolio` and `portfolio-staging` project bindings separately.
4. Decide whether `LINKEDIN_COOKIE` and `GMAIL_APP_PASSWORD` remain human-owned 1Password credentials. Moving either into agent-readable Infisical or changing its runtime use is a privacy/security boundary change and needs separate exact authority.
5. Resolve the requested zero-persistence behavior for admin QA: either approve ephemeral in-memory sessions and replace `.auth/*` storage state, or explicitly retain a bounded local session cache. The current implementation persists session tokens in a gitignored file.

The repository now has a fail-closed launcher for inventory-mapped Infisical machine secrets. Admin QA and CI integration still require the bindings above. Hosted settings, credential movement, production writes, provider activation, external execution, and deletion of 1Password records remain outside this authority.

## Validation and rollback plan

- Completed: `vitest run scripts/infisical-exec.test.ts` (6 passing), `tsc --noEmit`, scoped ESLint, and `git diff --check`. Synthetic tests cover explicit environment selection, missing or duplicate references, path/project/source drift, redacted missing-value failure, CI/local parity, no implicit `op` invocation, and separation of Infisical authentication from the downstream command. The command receives only safe process variables and explicitly fetched references; the launcher itself writes no value file.
- Completed: production build with the same synthetic public Supabase placeholders used by repo CI and an 8 GB Node heap. The first default-heap attempt hit a 4 GB OOM; the second attempt without public placeholders stopped at page-data collection; the final synthetic build passed. Existing unrelated lint warnings remain. No live workflow, login, or provider execution was run.
- Pending: live reference-name/read-scope parity for the approved identity, admin QA target bindings, and authenticated QA in both Vercel contexts. No raw value read or hosted setting change is part of this packet.
- Roll back repository changes by reverting the scoped PR; the former 1Password shell launcher can be restored from its parent commit only under a separately authorized 1Password-use decision. Preserve existing hosted references and 1Password records until Infisical parity is proven independently in each environment. Any later hosted cutover requires its own exact destination, references, effects, validation, and rollback approval.
