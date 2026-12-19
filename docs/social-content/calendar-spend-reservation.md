# Calendar spend reservation draft

This is a protected **staging-only SQL draft** for PR #1442. It is outside the migration chain. It creates no pool, authorization, role membership, login, or runtime credential. The existing calendar cost policy remains `$0` and rejects live dispatch. Installing the SQL or funding a pool requires a separate Captain gate.

## Trusted authorization input

An administrator must independently verify the exact calendar, approved owner and source, unique coordination run, registry identities, signing keys, model/provider catalog, current per-call budget rules, ten-turn worst-case quote, and expiry before inserting anything. The `scope_sha256` binds that unique run and immutable calendar context. The `plan_sha256` is the existing TypeScript canonical digest of scope, `providerEnvelopeSha256`, `validFrom`, `expiresAt`, `fixedFeesMicros`, and ten ordered turns. The SQL accepts only an administrator-pinned digest; it does not recompute the TypeScript canonicalization or establish that a model price is current. Unknown pricing or usage ceilings mean no authorization.

The protected authorization row stores the exact plan's twelve keys per turn: `phase`, `role`, `runtime`, `registryId`, `workerKeySha256`, `model`, `provider`, `maxInputTokens`, `maxOutputTokens`, `inputMicrosPerMillion`, `outputMicrosPerMillion`, and `allFeesMicros`. `fixed_fees_micros` is charged once. `role_limits_micros` is a separate protected, immutable ten-element 1-based array matched to the current per-call policy. SQL checks its runtime ceilings: n8n 500000, codex 1000000, Hermes and OpenCode 100000 micros. The controller must still recheck the live budget policy before every turn.

One `authorized_run_id` maps to one scope. A pool reserves across all its scopes and is capped strictly below US$10. Authorizations last at most seven days; pools last at most thirty. Revocation or expiry never refunds a committed reservation. No record can be deleted or reset through the claim capability.

## Claim interface

`social_calendar_spend.claim_turn(p_scope text, p_plan text, p_position integer, p_request text, p_total bigint) returns boolean`

`p_position` is 1–5 for production and 6–10 for independent review. `p_total` is the full ten-turn worst-case quote including fixed fees. The controller verifies the actual request against that position's trusted turn spec and then passes its exact lowercase SHA-256 digest as `p_request`. Later prompt hashes are bound only when prior outputs exist; they are never predicted in advance. SQL locks the authority and shared pool, reserves the entire total before turn one, then permanently records each request digest in sequence. A replay, changed request, wrong amount, missing authority, revoked/expired row, or insufficient pool returns false. An unexpected database error aborts the transaction.

The claim must be a single autocommit call on a hardened transport with automatic retries disabled. Dispatch may start only after a committed `true` response. A timeout or unknown commit outcome stops the run for administrator reconciliation; the worker must not retry or infer a refund. During a media pause the reservation stays held. The role is `NOLOGIN`, with no membership granted here. `anon`, `authenticated`, `service_role`, and `public` have no schema, table, or function access; the dedicated role has only schema usage and claim execution. Direct table reads are denied, with RLS enabled as an additional default-deny layer.

## Offline qualification

Run `NODE_ENV=test node_modules/.bin/vitest run lib/social-calendar-spend-reservation.test.ts`. The in-memory PGlite tests cover plan shape and quote, role limits, fixed fees, privilege denial, ten turns, replay, shared cap, revocation, expiry, and no refund. PGlite uses one connection here; actual multi-session lock contention and a hardened network commit acknowledgement need a separately authorized staging qualification before any runtime grant. This draft provides no production or Human QA credit.
