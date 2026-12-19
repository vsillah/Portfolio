// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { fingerprint } from '../lib/social-calendar-five-reviews'
import { generateJsonCompletion } from '../lib/llm-dispatch'
import { assertCalendarBudget, calendarSpendScope, CalendarSpendBlocked, MAX_CHAIN_MICROS } from './social-calendar-budget'
import { claimCalendarTurn, CalendarClaimUncertain } from './social-calendar-budget-claim'
import { calendarBudgetFixture } from './social-calendar-budget-fixture'
import * as policy from './social-calendar-cost-policy'
import { completeRole } from './social-calendar-role-model'

vi.mock('../lib/llm-dispatch', () => ({ generateJsonCompletion: vi.fn() }))
const dispatch = vi.mocked(generateJsonCompletion)
const granted = { rowCount: 1, rows: [{ claimed: true }] }

function fixture(position = 1, coordinated = true) {
  const query = vi.fn(async (_sql: string, _params: policy.ClaimParameters): Promise<unknown> => granted)
  const chain = calendarBudgetFixture({ query })
  const current = chain.turn(position, coordinated)
  const read = vi.spyOn(policy, 'readCalendarCostPolicy').mockReturnValue(current.policy)
  const send = () => completeRole(current.request, coordinated, current.worker)
  return { ...chain, ...current, query, read, send }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-17T15:00:00Z'))
  dispatch.mockReset().mockResolvedValue({ provider: 'openai', model: 'gpt-4o-mini', content: '{}' })
  vi.stubEnv('NODE_ENV', 'development')
  for (const key of ['VITEST', 'SOCIAL_CALENDAR_TEST_MODE', 'VERCEL', 'VERCEL_ENV', 'VERCEL_URL', 'VERCEL_TARGET_ENV'])
    vi.stubEnv(key, undefined)
  vi.stubEnv('SOCIAL_CALENDAR_ALLOW_MODEL', 'staging')
})
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.useRealTimers() })

it('keeps direct and coordinated workers at zero despite local price, model and flag overrides', () => {
  vi.stubEnv('SOCIAL_CALENDAR_BUDGET_USD', '9')
  vi.stubEnv('SOCIAL_PRODUCTION_MODEL', 'free')
  expect(policy.readCalendarCostPolicy()).toEqual({ enabled: false, capMicros: 0, scopeSha256: null,
    verifiedBounds: null, verifiedRequest: null, reserve: null })
  const query = vi.fn()
  const { request, worker } = calendarBudgetFixture({ query }).turn(1)
  for (const mode of [true, false]) {
    for (const model of ['gpt-4o-mini', 'local', 'unknown']) {
      const forged = { ...request, model, capMicros: 999999, free: true, allFeesMicros: 0 }
      expect(() => completeRole(forged, mode, worker)).toThrow(CalendarSpendBlocked)
    }
  }
  expect(query).not.toHaveBeenCalled()
  expect(dispatch).not.toHaveBeenCalled()
})

it('binds one immutable source and seed across the saved copy, mode and media pause', () => {
  const scope = {
    base: { version: 'synthetic', work_id: 'work', work_sha256: fingerprint('work'), calendar: { id: 'slot' },
      sources: {}, authorization_sha256: fingerprint('owner'), social_content_id: 'draft',
      source_sha256: fingerprint('approved'), external_execution: false },
    agents: [{ id: 'worker', runtime: 'codex' as const }],
  }
  const seed = { receipt_id: 'teaching', seed_sha256: fingerprint('seed'), seed_updated_at: new Date().toISOString(),
    run_ids: [], chain_sha256: fingerprint([]) }
  const first = calendarSpendScope(scope, seed)
  const resumed = { ...seed, coordination_id: 'control', run_ids: ['1', '2', '3'], chain_sha256: fingerprint('prior') }
  expect(calendarSpendScope(scope, resumed)).toBe(first)
  expect(calendarSpendScope(scope, { ...resumed, seed_sha256: fingerprint('edited') })).not.toBe(first)
  scope.base.source_sha256 = fingerprint('replaced')
  expect(calendarSpendScope(scope, resumed)).not.toBe(first)
})

it('fits ten ordered turns exactly, including the media pause and five offline review claims', async () => {
  const chain = fixture()
  expect(assertCalendarBudget()).toMatchObject({ totalMicros: 97, planSha256: chain.planSha256 })
  expect(chain.query).not.toHaveBeenCalled()
  for (let position = 1; position <= 10; position++) {
    if (position === 4) vi.setSystemTime(Date.now() + 10 * 60_000)
    const current = chain.turn(position)
    chain.read.mockReturnValue(current.policy)
    if (position <= 5) {
      await completeRole(current.request, true, current.worker)
      expect(dispatch).toHaveBeenNthCalledWith(position, current.request)
    } else {
      expect(() => completeRole(current.request, true, current.worker)).toThrow(CalendarSpendBlocked)
      await claimCalendarTurn(current.request, current.worker, true)
    }
    expect(chain.query).toHaveBeenNthCalledWith(position,
      'select social_calendar_spend.claim_turn($1::text,$2::text,$3::integer,$4::text,$5::bigint) as claimed',
      [chain.scopeSha256, chain.planSha256, position, current.policy.verifiedRequest.requestSha256, 97])
  }
  expect(chain.query).toHaveBeenCalledTimes(10)
  expect(chain.query).toHaveBeenCalledBefore(dispatch)
  expect(dispatch).toHaveBeenCalledTimes(5)
})

it.each([0, 97])('rejects zero-total quotes under a %s microdollar cap', cap => {
  const { policy, plan, send, query } = fixture()
  policy.capMicros = cap
  plan.fixedFeesMicros = 0
  for (const turn of plan.turns) turn.inputMicrosPerMillion = turn.outputMicrosPerMillion = turn.allFeesMicros = 0
  expect(send).toThrow(CalendarSpendBlocked)
  expect(query).not.toHaveBeenCalled()
})

it.each(['inputMicrosPerMillion', 'outputMicrosPerMillion'] as const)('matches the SQL unit limit on %s', field => {
  const { policy, plan, query } = fixture()
  policy.capMicros = MAX_CHAIN_MICROS
  const review = plan.turns[9]
  review.maxInputTokens = review.maxOutputTokens = 1
  review[field] = 1_000_000_000
  expect(assertCalendarBudget().totalMicros).toBe(1092)
  review[field]++
  expect(assertCalendarBudget).toThrow(CalendarSpendBlocked)
  expect(query).not.toHaveBeenCalled()
})

it('allows a strictly sub-$10 aggregate at its exact bound and blocks one micro more', () => {
  const { policy, plan } = fixture()
  policy.capMicros = MAX_CHAIN_MICROS
  plan.fixedFeesMicros = MAX_CHAIN_MICROS - 90
  expect(assertCalendarBudget().totalMicros).toBe(9_999_999)
  plan.fixedFeesMicros++
  expect(assertCalendarBudget).toThrow(CalendarSpendBlocked)
})

it.each([0, 52, 96, -1, 97.5, 10_000_000, Number.MAX_SAFE_INTEGER + 1])('rejects insufficient or invalid cap %s before any claim', cap => {
  const { query, policy, send } = fixture()
  policy.capMicros = cap
  expect(assertCalendarBudget).toThrow(CalendarSpendBlocked)
  expect(send).toThrow(CalendarSpendBlocked)
  expect(query).not.toHaveBeenCalled()
  expect(dispatch).not.toHaveBeenCalled()
})

it.each([
  'unknown model', 'unknown runtime', 'missing fee', 'missing fixed fees', 'missing rate', 'missing input',
  'negative price', 'unsafe tokens', 'wrong output', 'review omitted', 'duplicated role', 'different scope',
  'per-call cost', 'policy veto', 'no ledger', 'review fee overrun', 'duplicate worker', 'wrong provider',
  'unknown envelope', 'disabled', 'expired plan', 'future plan', 'changed registry', 'changed signer', 'modeled runtime',
  'noncanonical registry', 'overlong authorization',
])('fails closed before reservation on %s', failure => {
  const { policy, plan, query, send, worker } = fixture()
  const { turns } = plan
  const last = turns[9]
  switch (failure) {
    case 'unknown model': last.model = 'gpt-unknown'; break
    case 'unknown runtime': Object.assign(last, { runtime: 'any' }); break
    case 'missing fee': Reflect.deleteProperty(last, 'allFeesMicros'); break
    case 'missing fixed fees': Reflect.deleteProperty(plan, 'fixedFeesMicros'); break
    case 'missing rate': Reflect.deleteProperty(last, 'outputMicrosPerMillion'); break
    case 'missing input': Reflect.deleteProperty(last, 'maxInputTokens'); break
    case 'negative price': last.inputMicrosPerMillion = -1; break
    case 'unsafe tokens': last.maxInputTokens = Number.MAX_SAFE_INTEGER + 1; break
    case 'wrong output': turns[0].maxOutputTokens--; break
    case 'review omitted': turns.pop(); break
    case 'duplicated role': last.role = turns[8].role; break
    case 'different scope': plan.scopeSha256 = fingerprint('new version'); break
    case 'per-call cost': policy.capMicros = 2_000_000; turns[0].allFeesMicros = 500_000; break
    case 'policy veto': last.maxInputTokens = 10_000_000; last.inputMicrosPerMillion = 0; break
    case 'no ledger': Reflect.deleteProperty(policy, 'reserve'); break
    case 'review fee overrun': last.allFeesMicros++; break
    case 'duplicate worker': last.workerKeySha256 = turns[8].workerKeySha256; break
    case 'wrong provider': last.provider = 'anthropic'; break
    case 'unknown envelope': Reflect.deleteProperty(plan, 'providerEnvelopeSha256'); break
    case 'disabled': policy.enabled = false; break
    case 'expired plan': plan.expiresAt = new Date().toISOString(); break
    case 'future plan': plan.validFrom = plan.expiresAt; break
    case 'noncanonical registry': last.registryId = 'AAAAAAAA-0000-4000-8000-000000000001'; break
    case 'overlong authorization': plan.expiresAt = new Date(Date.now() + 7 * 86400000).toISOString(); break
    case 'changed registry': worker.registryId = last.registryId; break
    case 'changed signer': worker.workerKeySha256 = last.workerKeySha256; break
    case 'modeled runtime': worker.runtime = 'codex'; break
  }
  expect(send).toThrow(CalendarSpendBlocked)
  expect(query).not.toHaveBeenCalled()
  expect(dispatch).not.toHaveBeenCalled()
})

it.each(['prompt', 'stage', 'run', 'phase', 'model', 'tokens', 'mode', 'evidence', 'missing grant', 'stale grant',
  'unverified estimate', 'input overrun', 'wrong plan', 'wrong position', 'changed price', 'changed envelope'])(
  'rejects an unauthorized request or token ceiling before SQL for %s', async change => {
    const { policy, request, worker, plan, query } = fixture(4)
    const proof = policy.verifiedRequest
    switch (change) {
      case 'prompt': request.userPrompt += ' extra'; break
      case 'stage': request.costContext.metadata.stage = plan.turns[0].role; break
      case 'run': request.costContext.agentRunId = request.costContext.reference.id; break
      case 'phase': request.costContext.metadata.operation = 'review'; break
      case 'model': request.model = 'gpt-4o'; break
      case 'tokens': request.maxTokens++; break
      case 'evidence': worker.inputSha256 = fingerprint('changed media'); break
      case 'missing grant': Reflect.deleteProperty(policy, 'verifiedRequest'); break
      case 'stale grant': proof.expiresAt = new Date().toISOString(); break
      case 'unverified estimate': Object.assign(proof, { estimatedInputTokens: 1 }); break
      case 'input overrun': proof.inputTokenCeiling++; break
      case 'wrong plan': proof.planSha256 = fingerprint('other'); break
      case 'wrong position': proof.position++; break
      case 'changed price': plan.turns[0].inputMicrosPerMillion--; break
      case 'changed envelope': proof.providerEnvelopeSha256 = fingerprint('substitute'); break
    }
    await expect(completeRole(request, change !== 'mode', worker)).rejects.toThrow(CalendarSpendBlocked)
    expect(query).not.toHaveBeenCalled()
    expect(dispatch).not.toHaveBeenCalled()
  })

it.each(['no', 'uncertain', 'ambiguous', 'expired', 'withdrawn', 'replaced'])('does not dispatch or retry after %s claim', async state => {
  const { send, query, policy } = fixture()
  query.mockImplementationOnce(async () => {
    if (state === 'uncertain') throw Error('private transport detail')
    if (state === 'no') return { rowCount: 1, rows: [{ claimed: false }] }
    if (state === 'ambiguous') return { rowCount: 2, rows: [...granted.rows, ...granted.rows] }
    if (state === 'expired') vi.setSystemTime(Date.now() + 3600_000)
    if (state === 'withdrawn') policy.enabled = false
    if (state === 'replaced') policy.verifiedRequest.inputTokenCeiling--
    return granted
  })
  await expect(send()).rejects.toThrow(CalendarClaimUncertain)
  expect(query).toHaveBeenCalledOnce()
  expect(dispatch).not.toHaveBeenCalled()
})

it('dispatches only the authenticated snapshot even if caller input changes during SQL', async () => {
  const { request, send, query } = fixture()
  const original = structuredClone(request)
  query.mockImplementationOnce(async () => {
    request.userPrompt = 'substitution'
    request.costContext.reference.id = 'swapped'
    return granted
  })
  await send()
  expect(dispatch).toHaveBeenCalledExactlyOnceWith(original)
})

it('honors a model permission withdrawal while waiting for a confirmed claim', async () => {
  const { send, query } = fixture()
  query.mockImplementationOnce(async () => {
    vi.stubEnv('SOCIAL_CALENDAR_ALLOW_MODEL', undefined)
    return granted
  })
  await expect(send()).rejects.toThrow(/disabled/)
  expect(query).toHaveBeenCalledOnce()
  expect(dispatch).not.toHaveBeenCalled()
})

it('serializes contenders and rejects replay on a fresh worker after a lost dispatch response', async () => {
  const { send, query, policy, request, worker } = fixture(1, false)
  let consumed = false
  query.mockImplementation(async () => {
    const claimed = !consumed
    consumed = true
    return { rowCount: 1, rows: [{ claimed }] }
  })
  dispatch.mockRejectedValueOnce(Error('lost response'))
  const attempts = await Promise.allSettled([send(), send()])
  expect(attempts.every(a => a.status === 'rejected')).toBe(true)
  expect(query).toHaveBeenCalledTimes(2)
  expect(dispatch).toHaveBeenCalledOnce()
  vi.resetModules()
  const fresh = await import('./social-calendar-cost-policy')
  vi.spyOn(fresh, 'readCalendarCostPolicy').mockReturnValue(policy)
  const reloaded = await import('./social-calendar-role-model')
  await expect(reloaded.completeRole(request, false, worker)).rejects.toThrow(/Reconcile/)
  expect(dispatch).toHaveBeenCalledOnce()
})
