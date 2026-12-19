import { z } from 'zod'
import { digest, fingerprint, REVIEW_VERSION, REVIEW_SEQUENCE, timestamp } from '../lib/social-calendar-five-reviews'
import { PRODUCTION } from '../lib/social-calendar-production'
import type { LlmJsonRequest } from '../lib/llm-dispatch'
import { assertCalendarBudget, calendarWorker, CalendarSpendBlocked, currentCeiling, type CalendarWorker } from './social-calendar-budget'
import type { ClaimParameters } from './social-calendar-cost-policy'

const statement = 'select social_calendar_spend.claim_turn($1::text,$2::text,$3::integer,$4::text,$5::bigint) as claimed'
const requestShape = z.strictObject({
  model: z.string(), systemPrompt: z.string().min(1), userPrompt: z.string().min(1),
  maxTokens: z.int().positive(), temperature: z.number(), singleAttempt: z.literal(true),
  costContext: z.strictObject({
    reference: z.strictObject({ type: z.literal('agent_work_item'), id: z.uuid() }),
    agentRunId: z.uuid(), metadata: z.strictObject({ operation: z.string(), stage: z.enum(REVIEW_SEQUENCE) }),
  }),
})
const authorization = z.strictObject({
  scopeSha256: digest, planSha256: digest, position: z.int(), requestSha256: digest,
  providerEnvelopeSha256: digest, inputTokenCeiling: z.int().positive(), validFrom: timestamp, expiresAt: timestamp,
})
const confirmed = z.object({ rowCount: z.literal(1), rows: z.tuple([z.strictObject({ claimed: z.literal(true) })]),
  error: z.null().optional() })

export class CalendarClaimUncertain extends Error {
  constructor() { super('Calendar spend claim unconfirmed. Reconcile the existing reservation. Do not retry.') }
}

// No prompt, token estimate or provider secret is supplied to the ledger.
// The independent per-turn envelope is only available after the prior output.
function authorize(worker: CalendarWorker, request: LlmJsonRequest, coordinated: boolean) {
  const { plan, scopeSha256, planSha256, totalMicros, reserve, verifiedRequest } = assertCalendarBudget(worker)
  const turn = plan.turns[worker.position - 1]
  const requestSha256 = fingerprint({ worker, request, coordinated })
  const grant = authorization.safeParse(verifiedRequest)
  if (!grant.success || grant.data.scopeSha256 !== scopeSha256 || grant.data.planSha256 !== planSha256
    || grant.data.position !== worker.position || grant.data.requestSha256 !== requestSha256
    || grant.data.providerEnvelopeSha256 !== plan.providerEnvelopeSha256
    || grant.data.inputTokenCeiling > turn.maxInputTokens
    || !currentCeiling(grant.data)
    || request.model !== turn.model || request.maxTokens !== turn.maxOutputTokens
    || request.costContext?.metadata?.stage !== turn.role
    || request.costContext.metadata.operation !== (turn.phase === 'production' ? PRODUCTION : REVIEW_VERSION))
    throw new CalendarSpendBlocked()
  const params: ClaimParameters = [scopeSha256, planSha256, worker.position, requestSha256, totalMicros]
  return { reserve, params, proof: fingerprint(grant.data) }
}

// One parameterized auto-commit operation, never an ambient transaction or
// retry loop. Only the same still-current grant may cross the async boundary.
export async function claimCalendarTurn(input: LlmJsonRequest, identity: CalendarWorker, coordinated: boolean) {
  const worker = calendarWorker.safeParse(identity)
  const parsed = requestShape.safeParse({ ...input, singleAttempt: true })
  if (!worker.success || !parsed.success || typeof coordinated !== 'boolean') throw new CalendarSpendBlocked()
  const request = parsed.data
  const { reserve, params, proof } = authorize(worker.data, request, coordinated)
  try {
    const result = await reserve.query(statement, params)
    if (!confirmed.safeParse(result).success || authorize(worker.data, request, coordinated).proof !== proof)
      throw new CalendarClaimUncertain()
  } catch {
    throw new CalendarClaimUncertain()
  }
  return request
}
