// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { fingerprint, REVIEW_SEQUENCE } from '../lib/social-calendar-five-reviews'
import { generateJsonCompletion } from '../lib/llm-dispatch'
import { assertCalendarBudget, CALENDAR_OUTPUT_TOKENS, CalendarSpendBlocked } from './social-calendar-budget'
import * as policy from './social-calendar-cost-policy'
import { completeRole } from './social-calendar-role-model'

vi.mock('../lib/llm-dispatch', () => ({ generateJsonCompletion: vi.fn() }))

const scope = fingerprint({ calendar: 'fixture', receipt: 'synthetic', seed: 'version-1' })
function request(index = 0) {
  return { model: 'gpt-4o-mini', systemPrompt: 'fixture', userPrompt: 'draft',
    maxTokens: CALENDAR_OUTPUT_TOKENS, costContext: { metadata: { stage: REVIEW_SEQUENCE[index] } } }
}
function fixture() {
  const dispatch = vi.fn(async () => ({ model: 'synthetic', provider: 'openai' as const, content: '{}' }))
  const expected = fingerprint({ ...request(), singleAttempt: true })
  const reserve = vi.fn((key: string, amount: number, hash: string) =>
    key === scope && amount === 97 && hash === expected ? dispatch : null)
  // Each turn costs ceil(1.001) + ceil(3.6) + 3 = 9 microdollars.
  const turns = ['production', 'review'].flatMap(phase => REVIEW_SEQUENCE.map((role, i) => ({
    role, phase, runtime: i < 3 ? 'n8n' : 'codex', model: 'gpt-4o-mini',
    maxInputTokens: 1001, maxOutputTokens: 1800,
    inputMicrosPerMillion: 1000, outputMicrosPerMillion: 2000, allFeesMicros: 3,
  })))
  const budget = { scopeSha256: scope, capMicros: 97, reserve, verifiedBounds: {
    scopeSha256: scope, fixedFeesMicros: 7, turns,
  } }
  vi.spyOn(policy, 'readCalendarCostPolicy').mockReturnValue(budget)
  return { dispatch, reserve, turns, budget }
}

beforeEach(() => {
  vi.stubEnv('NODE_ENV', 'development')
  for (const key of ['VITEST', 'SOCIAL_CALENDAR_TEST_MODE', 'VERCEL', 'VERCEL_ENV', 'VERCEL_URL', 'VERCEL_TARGET_ENV'])
    vi.stubEnv(key, undefined)
  vi.stubEnv('SOCIAL_CALENDAR_ALLOW_MODEL', 'staging')
})
afterEach(() => {
  expect(generateJsonCompletion).not.toHaveBeenCalled()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

it('keeps all direct and coordinated calls at zero despite local price, model and flag overrides', () => {
  vi.stubEnv('SOCIAL_CALENDAR_BUDGET_USD', '9')
  vi.stubEnv('SOCIAL_PRODUCTION_MODEL', 'free')
  expect(policy.readCalendarCostPolicy()).toEqual({ capMicros: 0, scopeSha256: null, verifiedBounds: null, reserve: null })
  for (const coordinated of [true, false]) {
    for (const model of ['gpt-4o-mini', 'local', 'unknown']) {
      const forged = { ...request(), model, capMicros: 999999, free: true, allFeesMicros: 0 }
      expect(() => completeRole(forged, coordinated)).toThrow(CalendarSpendBlocked)
    }
  }
})

it('preflights without a claim, then reserves the full ten-turn upper bound before dispatch', async () => {
  const { dispatch, reserve } = fixture()
  assertCalendarBudget()
  expect(reserve).not.toHaveBeenCalled()
  await completeRole(request(), true)
  expect(reserve).toHaveBeenCalledExactlyOnceWith(scope, 97, fingerprint({ ...request(), singleAttempt: true }))
  expect(reserve).toHaveBeenCalledBefore(dispatch)
  expect(dispatch).toHaveBeenCalledOnce()
})

it('treats zero as disabled even with an asserted free quote', () => {
  const { budget, turns, reserve } = fixture()
  budget.capMicros = budget.verifiedBounds.fixedFeesMicros = 0
  for (const turn of turns) turn.inputMicrosPerMillion = turn.outputMicrosPerMillion = turn.allFeesMicros = 0
  expect(() => completeRole(request(), false)).toThrow(CalendarSpendBlocked)
  expect(reserve).not.toHaveBeenCalled()
})

it.each([0, 52, 96, -1, 97.5, Number.MAX_SAFE_INTEGER + 1])('rejects insufficient or invalid aggregate cap %s before any claim', cap => {
  const { reserve, dispatch, budget } = fixture()
  budget.capMicros = cap
  expect(() => assertCalendarBudget()).toThrow(CalendarSpendBlocked)
  expect(() => completeRole(request(4), false)).toThrow(CalendarSpendBlocked)
  expect(reserve).not.toHaveBeenCalled()
  expect(dispatch).not.toHaveBeenCalled()
})

it.each([
  'unknown model', 'unknown runtime', 'missing fee', 'missing fixed fees', 'missing rate', 'missing input',
  'negative price', 'unsafe tokens', 'wrong output', 'review omitted', 'duplicated role', 'different scope',
  'per-call cost', 'policy veto', 'no ledger', 'review fee overrun',
])('fails closed before reservation on %s', failure => {
  const { budget, turns, reserve, dispatch } = fixture()
  const last = turns[9]
  switch (failure) {
    case 'unknown model': last.model = 'gpt-unknown'; break
    case 'unknown runtime': last.runtime = 'any'; break
    case 'missing fee': Reflect.deleteProperty(last, 'allFeesMicros'); break
    case 'missing fixed fees': Reflect.deleteProperty(budget.verifiedBounds, 'fixedFeesMicros'); break
    case 'missing rate': Reflect.deleteProperty(last, 'outputMicrosPerMillion'); break
    case 'missing input': Reflect.deleteProperty(last, 'maxInputTokens'); break
    case 'negative price': last.inputMicrosPerMillion = -1; break
    case 'unsafe tokens': last.maxInputTokens = Number.MAX_SAFE_INTEGER + 1; break
    case 'wrong output': turns[0].maxOutputTokens--; break
    case 'review omitted': turns.pop(); break
    case 'duplicated role': last.role = turns[8].role; break
    case 'different scope': budget.verifiedBounds.scopeSha256 = fingerprint('new version'); break
    case 'per-call cost': budget.capMicros = 2_000_000; turns[0].allFeesMicros = 500_000; break
    case 'policy veto': last.maxInputTokens = 10_000_000; last.inputMicrosPerMillion = 0; break
    case 'no ledger': Reflect.deleteProperty(budget, 'reserve'); break
    case 'review fee overrun': last.allFeesMicros++; break
  }
  expect(() => completeRole(request(), false)).toThrow(CalendarSpendBlocked)
  expect(reserve).not.toHaveBeenCalled()
  expect(dispatch).not.toHaveBeenCalled()
})

it('rejects worker substitution and an ambiguous reservation without a provider fallback', () => {
  const { reserve, dispatch } = fixture()
  for (const change of [{ model: 'gpt-4o' }, { maxTokens: 1801 }, { costContext: undefined }]) {
    expect(() => completeRole({ ...request(), ...change }, true)).toThrow(CalendarSpendBlocked)
  }
  expect(reserve).not.toHaveBeenCalled()
  expect(() => completeRole({ ...request(), userPrompt: 'changed input' }, true)).toThrow(CalendarSpendBlocked)
  expect(reserve).toHaveBeenCalledOnce()
  reserve.mockImplementationOnce(() => { throw Error('unknown claim') })
  expect(() => completeRole(request(), true)).toThrow(/unknown claim/)
  expect(dispatch).not.toHaveBeenCalled()
})

it('shares one exclusive claim across roles, competing modes, lost responses and a fresh worker', async () => {
  const root = mkdtempSync(join(tmpdir(), 'synthetic-calendar-budget-'))
  try {
    const { budget, dispatch } = fixture()
    dispatch.mockRejectedValueOnce(Error('lost response'))
    const openLedger = () => (key: string, amount: number, hash: string) => {
      try {
        writeFileSync(join(root, key), JSON.stringify({ amount, hash }), { flag: 'wx', mode: 0o600 })
        return dispatch
      } catch { return null }
    }
    const authority = { ...budget, reserve: openLedger() }
    vi.mocked(policy.readCalendarCostPolicy).mockReturnValue(authority)
    const attempts = await Promise.allSettled(REVIEW_SEQUENCE.map((_, i) =>
      Promise.resolve().then(() => completeRole(request(i), i % 2 === 0))))
    expect(attempts.every(a => a.status === 'rejected')).toBe(true)
    expect(dispatch).toHaveBeenCalledOnce()
    expect(JSON.parse(readFileSync(join(root, scope), 'utf8'))).toEqual({
      amount: 97, hash: fingerprint({ ...request(), singleAttempt: true }),
    })
    vi.resetModules()
    const fresh = await import('./social-calendar-cost-policy')
    vi.spyOn(fresh, 'readCalendarCostPolicy').mockReturnValue({ ...budget, reserve: openLedger() })
    const worker = await import('./social-calendar-role-model')
    expect(() => worker.completeRole(request(3), false)).toThrow(/disabled/)
    expect(dispatch).toHaveBeenCalledOnce()
  } finally { rmSync(root, { force: true, recursive: true }) }
})
