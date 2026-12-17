import type { LlmJsonRequest } from '../lib/llm-dispatch'
import { readCalendarCostPolicy } from './social-calendar-cost-policy'
import { z } from 'zod'
import { evaluateAgentBudget } from '../lib/agent-budget-policy'
import { getModelProvider } from '../lib/constants/llm-models'
import { digest, fingerprint, REVIEW_SEQUENCE } from '../lib/social-calendar-five-reviews'

export const CALENDAR_OUTPUT_TOKENS = 1800
const million = BigInt(1_000_000)
const micros = z.int().nonnegative()
const turns = (['production', 'review'] as const).flatMap(phase => REVIEW_SEQUENCE.map(role => ({ phase, role })))
const bounds = z.strictObject({
  scopeSha256: digest,
  fixedFeesMicros: micros,
  turns: z.array(z.strictObject({
    phase: z.enum(['production', 'review']),
    role: z.enum(REVIEW_SEQUENCE),
    runtime: z.enum(['n8n', 'codex', 'hermes', 'opencode']),
    model: z.string().refine(id => getModelProvider(id) !== null),
    maxInputTokens: z.int().positive(),
    maxOutputTokens: z.int().positive(),
    inputMicrosPerMillion: micros,
    outputMicrosPerMillion: micros,
    allFeesMicros: micros,
  })).length(turns.length),
})

function charge(tokens: number, rate: number) {
  return (BigInt(tokens) * BigInt(rate) + million - BigInt(1)) / million
}

export const CALENDAR_SPEND_BLOCKER = 'Calendar model dispatch is disabled at $0. Preserve the current authorization and have Captain verify a full-chain cost ceiling before proceeding.'
export class CalendarSpendBlocked extends Error {
  constructor() { super(CALENDAR_SPEND_BLOCKER) }
}

// Preflight is read-only. All entry points use this same all-in ceiling,
// including the final dispatch guard. No caller can pass a quote or a limit.
export function assertCalendarBudget() {
  const { scopeSha256, capMicros, verifiedBounds, reserve } = readCalendarCostPolicy()
  const parsed = bounds.safeParse(verifiedBounds)
  if (!parsed.success || parsed.data.scopeSha256 !== scopeSha256
    || !micros.safeParse(capMicros).success) throw new CalendarSpendBlocked()

  let total = BigInt(parsed.data.fixedFeesMicros)
  for (const [i, turn] of parsed.data.turns.entries()) {
    if (turn.phase !== turns[i].phase || turn.role !== turns[i].role
      || (turn.phase === 'production' && turn.maxOutputTokens !== CALENDAR_OUTPUT_TOKENS)) throw new CalendarSpendBlocked()
    const cost = charge(turn.maxInputTokens, turn.inputMicrosPerMillion)
      + charge(turn.maxOutputTokens, turn.outputMicrosPerMillion) + BigInt(turn.allFeesMicros)
    // Existing policy can veto a turn. Its estimate cannot establish a price.
    const policy = evaluateAgentBudget({ runtime: turn.runtime, model: turn.model,
      estimatedInputTokens: turn.maxInputTokens, estimatedOutputTokens: turn.maxOutputTokens })
    const limit = policy.limitUsd * 1_000_000
    if (policy.status === 'blocked' || policy.rule.runtime !== turn.runtime
      || !micros.safeParse(limit).success || cost > BigInt(limit)) throw new CalendarSpendBlocked()
    total += cost
  }
  if (capMicros === 0 || total > BigInt(capMicros) || !reserve) throw new CalendarSpendBlocked()
  return (request: LlmJsonRequest) => {
    const stage = request.costContext?.metadata?.stage
    const turn = parsed.data.turns.find(t => t.phase === 'production' && t.role === stage)
    if (!turn || turn.model !== request.model || request.maxTokens !== turn.maxOutputTokens) throw new CalendarSpendBlocked()
    const dispatch = reserve(scopeSha256, Number(total), fingerprint(request))
    if (!dispatch) throw new CalendarSpendBlocked()
    return dispatch()
  }
}
