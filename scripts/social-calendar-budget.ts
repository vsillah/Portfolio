import { z } from 'zod'
import { evaluateAgentBudget } from '../lib/agent-budget-policy'
import { getModelProvider } from '../lib/constants/llm-models'
import { digest, fingerprint, REVIEW_SEQUENCE, reviewTime, timestamp } from '../lib/social-calendar-five-reviews'
import { workerRuntime, type ProductionReference, type Scope } from '../lib/social-calendar-production'
import { readCalendarCostPolicy } from './social-calendar-cost-policy'

export const CALENDAR_OUTPUT_TOKENS = 1800
export const MAX_CHAIN_MICROS = 9_999_999
const million = BigInt(1_000_000)
const boundedUnit = z.int().nonnegative().max(1_000_000_000)
const turns = (['production', 'review'] as const).flatMap(phase => REVIEW_SEQUENCE.map(role => ({ phase, role })))
const identity = z.strictObject({
  phase: z.enum(['production', 'review']), role: z.enum(REVIEW_SEQUENCE), runtime: workerRuntime,
  registryId: z.uuid().refine(id => id === id.toLowerCase()), workerKeySha256: digest, model: z.string().refine(id => getModelProvider(id) !== null),
})
export const calendarWorker = identity.extend({
  scopeSha256: digest, position: z.int().min(1).max(turns.length), inputSha256: digest,
})
export type CalendarWorker = z.infer<typeof calendarWorker>
const bounds = z.strictObject({
  scopeSha256: digest, providerEnvelopeSha256: digest, validFrom: timestamp, expiresAt: timestamp,
  fixedFeesMicros: boundedUnit,
  turns: z.array(identity.extend({
    provider: z.enum(['openai', 'anthropic']),
    maxInputTokens: boundedUnit.positive(),
    maxOutputTokens: boundedUnit.positive(),
    inputMicrosPerMillion: boundedUnit,
    outputMicrosPerMillion: boundedUnit,
    allFeesMicros: boundedUnit,
  })).length(turns.length),
})

// Pause/resume, mode, mutable copy, new run IDs and predecessor outputs must
// never mint another scope. The signed stage input binds those per turn.
export function calendarSpendScope({ base, agents }: Pick<Scope, 'base' | 'agents'>, ref: ProductionReference) {
  return fingerprint({ base, agents, receipt: ref.receipt_id, seed: ref.seed_sha256, version: ref.seed_updated_at })
}

function charge(tokens: number, rate: number) {
  return (BigInt(tokens) * BigInt(rate) + million - BigInt(1)) / million
}

export const CALENDAR_SPEND_BLOCKER = 'Calendar model dispatch is disabled at $0. Preserve the current authorization and have Captain verify a full-chain cost ceiling before proceeding.'
export class CalendarSpendBlocked extends Error {
  constructor() { super(CALENDAR_SPEND_BLOCKER) }
}

export function currentCeiling({ validFrom, expiresAt }: { validFrom: string, expiresAt: string }) {
  const now = Date.now() * 1000
  const start = reviewTime(validFrom), end = reviewTime(expiresAt)
  return start <= now && now < end && end - start <= 7 * 86_400_000 * 1000
}

// Read-only preflight, repeated for the actual worker before starting its run.
export function assertCalendarBudget(worker?: CalendarWorker) {
  const { enabled, scopeSha256, capMicros, verifiedBounds, reserve, verifiedRequest } = readCalendarCostPolicy()
  const parsed = bounds.safeParse(verifiedBounds)
  if (enabled !== true || !parsed.success || parsed.data.scopeSha256 !== scopeSha256
    || !boundedUnit.safeParse(capMicros).success || capMicros === 0 || capMicros > MAX_CHAIN_MICROS
    || !currentCeiling(parsed.data)
    || typeof reserve?.query !== 'function') throw new CalendarSpendBlocked()

  const plan = parsed.data
  let total = BigInt(plan.fixedFeesMicros)
  for (const [i, turn] of plan.turns.entries()) {
    if (turn.phase !== turns[i].phase || turn.role !== turns[i].role || turn.provider !== getModelProvider(turn.model)
      || (turn.phase === 'production' && turn.maxOutputTokens !== CALENDAR_OUTPUT_TOKENS)) throw new CalendarSpendBlocked()
    const cost = charge(turn.maxInputTokens, turn.inputMicrosPerMillion)
      + charge(turn.maxOutputTokens, turn.outputMicrosPerMillion) + BigInt(turn.allFeesMicros)
    // Existing policy can veto a turn. Its estimate cannot establish a price.
    const policy = evaluateAgentBudget({ runtime: turn.runtime, model: turn.model,
      estimatedInputTokens: turn.maxInputTokens, estimatedOutputTokens: turn.maxOutputTokens })
    const limit = policy.limitUsd * 1_000_000
    if (policy.status === 'blocked' || policy.rule.runtime !== turn.runtime
      || !boundedUnit.safeParse(limit).success || cost > BigInt(limit)) throw new CalendarSpendBlocked()
    total += cost
  }
  for (const phase of ['production', 'review']) {
    const group = plan.turns.filter(turn => turn.phase === phase)
    if (new Set(group.map(turn => turn.registryId.toLowerCase())).size !== REVIEW_SEQUENCE.length
      || new Set(group.map(turn => turn.workerKeySha256)).size !== REVIEW_SEQUENCE.length) throw new CalendarSpendBlocked()
  }
  if (total <= BigInt(0) || total > BigInt(capMicros)) throw new CalendarSpendBlocked()
  if (worker) {
    const turn = plan.turns[worker.position - 1]
    if (!calendarWorker.safeParse(worker).success || worker.scopeSha256 !== scopeSha256
      || worker.phase !== turn.phase || worker.role !== turn.role || worker.runtime !== turn.runtime
      || worker.registryId !== turn.registryId || worker.workerKeySha256 !== turn.workerKeySha256
      || worker.model !== turn.model) throw new CalendarSpendBlocked()
  }
  return { scopeSha256, planSha256: fingerprint({ capMicros, plan }), plan, totalMicros: Number(total), reserve, verifiedRequest }
}
