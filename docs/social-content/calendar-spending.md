# Calendar spending

**Live budget $0.** The [policy reader](../../scripts/social-calendar-cost-policy.ts) has no active grant, verified provider pricing, request attestation or database connection. No environment flag, request field, local file or estimate enables spending. A live integration requires separate authorization, a protected claim service and independently verified, provider-enforced limits for the exact billed account and route, including all fees. Keep workers paused until those guarantees exist. A ledger alone cannot limit a provider bill.

## One reservation per chain

The [worker](../../scripts/social-calendar-production-worker.ts) hashes the verified work, calendar, source, authorization, roster, teaching receipt and original seed version into one scope. Changing mode or resuming after the media pause does not reset the budget. The signed stage input separately binds the applicable predecessor and saved creative.

Before any paid turn, the protected owner must have enrolled one global chain identity, scope, expiry, exact total and plan digest. The digest is `fingerprint({ capMicros, plan })` using the existing canonical JSON SHA-256. The [plan](../../scripts/social-calendar-budget.ts) contains the scope, verified provider envelope digest, validity window, fixed fees and ten ordered specifications. Positions 1–5 cover production. Positions 6–10 cover independent reviews in the same role order. Review claims are exercised offline only. No review worker is enabled.

For each position, round the input and output charges up separately to whole USD microdollars, then add its maximum fees. Use hard token ceilings including provider framing and all billed tokens. Include taxes and any other charges in the ceilings. Add fixed fees once. The exact total must fit the approved cap, which must be positive and at most 9,999,999 microdollars. Existing per-call restrictions still apply. Missing or uncertain charges block the chain.

## Per-turn verification and recovery

Once prior results and the run ID exist, a separate protected step must authenticate the actual worker and independently bind the exact request to the current plan. The trusted attestation covers the provider envelope, scope, plan, position, validity window, hard input-token ceiling and `fingerprint({ worker, request, coordinated })`. This includes the registered identity, signing public-key digest, phase, runtime, model, stage input, exact prompts, output limit, work and run IDs, and single-attempt policy. Future prompts are never predicted. Send no raw prompt to the ledger.

The [adapter](../../scripts/social-calendar-budget-claim.ts) makes one fixed, parameterized `social_calendar_spend.claim_turn` call using a protected, non-retrying, auto-commit transport. It requires a committed, single true result before dispatch. A denial, expiry, changed proof, lost response or uncertain charge stops progression. Preserve the existing claim and reconcile with Captain. Never repeat a turn or issue a new scope to recover a charge.

## Offline contract test

Run `scripts/social-calendar-budget.test.ts` with the isolated Vitest harness. For a separate synthetic SQL integration, use [calendarBudgetFixture](../../scripts/social-calendar-budget-fixture.ts) with a test transport returning `{ rowCount: rows.length, rows }`. Seed the isolated ledger once from its scope, plan digest, ten turns, fixed fees, cap, total and expiry. For each position install `fixture.turn(position).policy` through a Vitest spy on the policy reader. Invoke `claimCalendarTurn(request, worker, coordinated)` from that turn. The adapter accepts no grant from the request. A repeated position must fail. No provider or signing keys are required. Synthetic success grants no operational approval.
