// @vitest-environment node
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { expect, it, vi } from 'vitest'
import { CalendarClaimUncertain, claimCalendarTurn } from './social-calendar-budget-claim'
import { calendarBudgetFixture } from './social-calendar-budget-fixture'
import * as policy from './social-calendar-cost-policy'

vi.mock('../lib/llm-dispatch', () => { throw Error('No dispatcher in a reservation test') })
vi.mock('../lib/supabase', () => { throw Error('No hosted database in a reservation test') })

// Each scenario gets a fresh in-memory cluster. Only the seed and audit run
// as owner. No role reset may occur while a worker query is pending.
async function exercise(loseResponse: boolean) {
  const db = new PGlite()
  const read = vi.spyOn(policy, 'readCalendarCostPolicy')
  try {
    await db.exec('create role anon; create role authenticated; create role service_role bypassrls;')
    await db.exec(readFileSync('supabase/staging/social_calendar_spend.sql', 'utf8'))
    const query = vi.fn(async (sql: string, params: policy.ClaimParameters) => {
      const { rows } = await db.query<{ claimed: boolean }>(sql, params)
      if (loseResponse && rows[0]?.claimed) {
        loseResponse = false
        throw Error('Lost response after commit')
      }
      return { rows, rowCount: rows.length }
    })
    const chain = calendarBudgetFixture({ query })
    const { scopeSha256, planSha256, plan, capMicros, totalMicros } = chain
    const pool = '00000000-0000-4000-8000-000000000001'
    await db.query(`insert into social_calendar_spend.pools (id,cap_micros,valid_from,expires_at)
      values ($1,$2,$3,$4)`, [pool, capMicros, plan.validFrom, plan.expiresAt])
    // Each turn costs exactly nine micros, below every runtime's per-call limit.
    await db.query(`insert into social_calendar_spend.authorizations
      (id,pool_id,authorized_run_id,scope_sha256,plan_sha256,provider_envelope_sha256,
       valid_from,expires_at,turn_plan,role_limits_micros,fixed_fees_micros,quoted_total_micros)
      values (gen_random_uuid(),$1,gen_random_uuid(),$2,$3,$4,$5,$6,$7,array_fill(9::bigint,array[10]),$8,$9)`,
    [pool, scopeSha256, planSha256, plan.providerEnvelopeSha256, plan.validFrom, plan.expiresAt,
      JSON.stringify(plan.turns), plan.fixedFeesMicros, totalMicros])

    const worker = 'set role social_calendar_spend_executor'
    await db.exec(worker)
    await expect(db.query('select * from social_calendar_spend.claims')).rejects.toThrow(/permission denied/)
    const claim = (position: number, mode = true) => {
      const turn = chain.turn(position, mode)
      read.mockReturnValue(turn.policy)
      return claimCalendarTurn(turn.request, turn.worker, turn.coordinated)
    }
    async function audit(count: number) {
      await db.exec('reset role')
      const { rows } = await db.query(`select reserved_micros::int as reserved,
        (select array_agg(request_sha256 order by position) from social_calendar_spend.claims) as hashes
        from social_calendar_spend.pools`)
      expect(rows).toEqual([{ reserved: count ? totalMicros : 0, hashes: count
        ? Array.from({ length: count }, (_, i) => chain.turn(i + 1).policy.verifiedRequest.requestSha256) : null }])
      await db.exec(worker)
    }

    if (loseResponse) {
      await expect(claim(1)).rejects.toThrow(CalendarClaimUncertain)
      expect(query).toHaveBeenCalledOnce()
      await audit(1)
      await expect(claim(1)).rejects.toThrow(CalendarClaimUncertain)
      expect(query).toHaveBeenCalledTimes(2)
      await audit(1)
      return
    }
    await expect(claim(2)).rejects.toThrow(CalendarClaimUncertain)
    await audit(0)
    const attempts = await Promise.allSettled([claim(1), claim(1)])
    expect(attempts.filter(attempt => attempt.status === 'fulfilled')).toHaveLength(1)
    await claim(2)
    await claim(3)
    await audit(3) // Pause after Nefertiti. The entire quote is already reserved.
    await expect(claim(3, false)).rejects.toThrow(CalendarClaimUncertain)
    await expect(claim(5)).rejects.toThrow(CalendarClaimUncertain)
    await audit(3)
    for (let position = 4; position <= 10; position++) await claim(position)
    await expect(claim(10)).rejects.toThrow(CalendarClaimUncertain)
    await audit(10)
  } finally {
    read.mockRestore()
    await db.close()
  }
}

it('reserves once across all ten ordered turns and rejects skipped or replayed positions in PostgreSQL',
  () => exercise(false), 20_000)
it('retains an ambiguous committed PostgreSQL claim with no automatic retry or replacement',
  () => exercise(true), 20_000)
