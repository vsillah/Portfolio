// @vitest-environment node
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const sql = readFileSync(join(process.cwd(), 'supabase/staging/social_calendar_spend.sql'), 'utf8')
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const scope = 'a'.repeat(64), planHash = 'b'.repeat(64), envelope = 'c'.repeat(64)
const request = (n: number) => n.toString(16).padStart(64, '0')
const roles = ['chief-of-staff', 'research-source-register', 'voice-content-architect',
  'strategic-narrative', 'decision-journal']
const turns = Array.from({ length: 10 }, (_, i) => ({
  phase: i < 5 ? 'production' : 'review', role: roles[i % 5], runtime: 'codex',
  registryId: uuid(100 + i % 5), workerKeySha256: (i % 5 + 1).toString(16).repeat(64),
  model: 'synthetic-model', provider: 'openai', maxInputTokens: 1000,
  maxOutputTokens: i < 5 ? 1800 : 500, inputMicrosPerMillion: 1000000,
  outputMicrosPerMillion: 1000000, allFeesMicros: 0,
}))
const quoted = 21600 // 5*(1000+1800) + 5*(1000+500) + 100 fixed micros
let db: PGlite

async function authorize(n = 1, options: { pool?: number; turns?: unknown; total?: number;
  fixed?: number; expiry?: string; limits?: number[]; nonOneBased?: boolean } = {}) {
  const limits = options.limits ?? Array(10).fill(3000)
  const limitsSql = options.nonOneBased ? 'array_fill(($8::bigint[])[1],array[10],array[0])' : '$8::bigint[]'
  return db.query(`insert into social_calendar_spend.authorizations
    (id,pool_id,authorized_run_id,scope_sha256,plan_sha256,provider_envelope_sha256,
      valid_from,turn_plan,role_limits_micros,fixed_fees_micros,quoted_total_micros,expires_at)
    values ($1,$2,$3,$4,$5,$6,clock_timestamp() - interval '1 day',$7::jsonb,${limitsSql},$9,$10,
      coalesce($11::timestamptz,clock_timestamp() + interval '3 days'))`,
  [uuid(10 + n), uuid(options.pool ?? 1), uuid(20 + n), n === 1 ? scope : n.toString(16).repeat(64), planHash,
    envelope, JSON.stringify(options.turns ?? turns), limits, options.fixed ?? 100,
    options.total ?? quoted, options.expiry ?? null])
}
async function claim(position: number, digest = request(position), selectedScope = scope,
  selectedPlan = planHash, total = quoted) {
  const result = await db.query<{ allowed: boolean }>(
    'select social_calendar_spend.claim_turn($1,$2,$3,$4,$5) as allowed',
    [selectedScope, selectedPlan, position, digest, total])
  return result.rows[0].allowed
}
async function count(table: string) {
  const result = await db.query<{ n: number }>(`select count(*)::int as n from social_calendar_spend.${table}`)
  return result.rows[0].n
}

beforeEach(async () => {
  db = new PGlite()
  await db.exec('create role anon; create role authenticated; create role service_role;')
  await db.exec(sql)
  await db.query(`insert into social_calendar_spend.pools(id,cap_micros,valid_from,expires_at)
    values ($1,30000,clock_timestamp() - interval '1 day',clock_timestamp() + interval '10 days')`, [uuid(1)])
})
afterEach(async () => { await db.close() })

describe('protected calendar spending reservation', () => {
  it('pins ten ordered turn specs, fixed fees, limits, and one run identity', async () => {
    await expect(authorize(1, { total: quoted - 100 })).rejects.toThrow()
    await expect(authorize(1, { turns: [...turns.slice(0, 5), turns[0], ...turns.slice(6)] })).rejects.toThrow()
    await expect(authorize(1, { turns: turns.map((turn, i) => i === 1 ? { ...turn, provider: null } : turn) })).rejects.toThrow()
    await expect(authorize(1, { limits: Array(10).fill(1000) })).rejects.toThrow()
    await expect(authorize(1, { nonOneBased: true })).rejects.toThrow(/valid_authorized_plan/i)
    await expect(authorize(1, { limits: [1000001, ...Array(9).fill(3000)] })).rejects.toThrow()
    await expect(authorize(1, { turns: turns.map((turn, i) => i === 0 ? { ...turn, registryId: 'AAAAAAAA-0000-4000-8000-000000000001' } : turn) })).rejects.toThrow()
    await expect(authorize(1, { turns: turns.map((turn, i) => i === 0 ? { ...turn, maxInputTokens: '1000' } : turn) })).rejects.toThrow()
    await expect(authorize(1, { total: 0, fixed: 0 })).rejects.toThrow()
    await expect(authorize(1, { expiry: 'infinity' })).rejects.toThrow()
    await authorize()
    await expect(authorize()).rejects.toThrow(/duplicate key|unique/i)
    expect(await count('authorizations')).toBe(1)
  })

  it('reserves the full quote once and denies replay, wrong plan, amount, order, and changed request', async () => {
    await authorize()
    expect(await claim(2)).toBe(false)
    expect(await claim(1, request(1), scope, 'd'.repeat(64))).toBe(false)
    expect(await claim(1, request(1), scope, planHash, quoted - 1)).toBe(false)
    expect(await claim(1)).toBe(true)
    expect(await claim(1)).toBe(false)
    expect(await claim(1, request(99))).toBe(false)
    expect(await claim(2, request(1))).toBe(false)
    const pool = await db.query<{ reserved_micros: number }>('select reserved_micros from social_calendar_spend.pools')
    expect(pool.rows[0].reserved_micros).toBe(quoted)
    for (let position = 2; position <= 10; position++) expect(await claim(position)).toBe(true)
    expect(await claim(10)).toBe(false)
    expect(await count('claims')).toBe(10)
    expect((await db.query<{ reserved_micros: number }>('select reserved_micros from social_calendar_spend.pools')).rows[0].reserved_micros).toBe(quoted)
  })

  it('shares the cap across scopes and never refunds a held or revoked reservation', async () => {
    await authorize()
    await authorize(2)
    expect(await claim(1)).toBe(true)
    expect(await claim(1, request(20), '2'.repeat(64))).toBe(false)
    await db.query('update social_calendar_spend.authorizations set revoked_at = clock_timestamp() where id = $1', [uuid(11)])
    expect(await claim(2)).toBe(false)
    expect((await db.query<{ reserved_micros: number }>('select reserved_micros from social_calendar_spend.pools')).rows[0].reserved_micros).toBe(quoted)
    await expect(db.query('delete from social_calendar_spend.authorizations where id = $1', [uuid(11)])).rejects.toThrow()
  })

  it('rolls back a provisional claim and prevents quote mutation or committed duplicate claims', async () => {
    await authorize()
    await db.exec('begin')
    expect(await claim(1)).toBe(true)
    await db.exec('rollback')
    expect(await count('claims')).toBe(0)
    expect((await db.query<{ reserved_micros: number }>('select reserved_micros from social_calendar_spend.pools')).rows[0].reserved_micros).toBe(0)
    const outcomes = await Promise.all([claim(1), claim(1)])
    expect(outcomes.sort()).toEqual([false, true])
    await expect(db.query('update social_calendar_spend.authorizations set quoted_total_micros = $1 where id = $2',
      [quoted - 1, uuid(11)])).rejects.toThrow(/immutable/i)
    await expect(db.query('update social_calendar_spend.pools set reserved_micros = 0 where id = $1',
      [uuid(1)])).rejects.toThrow(/immutable/i)
    expect(await count('claims')).toBe(1)
  })

  it('denies expiry, nulls, and unknown authority without creating a reservation', async () => {
    await authorize(1, { expiry: new Date(Date.now() - 3600000).toISOString() })
    expect(await claim(1)).toBe(false)
    expect(await claim(1, request(1), 'f'.repeat(64))).toBe(false)
    expect(await claim(0)).toBe(false)
    expect(await claim(null as unknown as number, request(30))).toBe(false)
    expect(await count('claims')).toBe(0)
    expect((await db.query<{ reserved_micros: number }>('select reserved_micros from social_calendar_spend.pools')).rows[0].reserved_micros).toBe(0)
  })

  it('exposes only the claim function to the dedicated role and keeps service identities denied', async () => {
    await authorize()
    for (const role of ['anon', 'authenticated', 'service_role']) {
      await db.exec(`set role ${role}`)
      await expect(claim(1)).rejects.toThrow(/permission denied/i)
      await db.exec('reset role')
    }
    await db.exec('set role social_calendar_spend_executor')
    await expect(db.query('select * from social_calendar_spend.authorizations')).rejects.toThrow(/permission denied/i)
    expect(await claim(1)).toBe(true)
    await db.exec('reset role')
    expect(await count('claims')).toBe(1)
  })

  it('rejects a second installation instead of adopting a preexisting schema or role', async () => {
    await expect(db.exec(sql)).rejects.toThrow(/already exists/i)
    await db.exec('rollback')
    expect(await count('claims')).toBe(0)
  })
})
