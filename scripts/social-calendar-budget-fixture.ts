// Synthetic contract data only. Vitest installs the policy mock in the calling
// test. Runtime code never imports this file or accepts an injected policy.
import { fingerprint, REVIEW_SEQUENCE, REVIEW_VERSION } from '../lib/social-calendar-five-reviews'
import { PRODUCTION } from '../lib/social-calendar-production'
import type { CalendarWorker } from './social-calendar-budget'
import type { CalendarCostPolicy } from './social-calendar-cost-policy'

const uuid = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')

export function calendarBudgetFixture(reserve: NonNullable<CalendarCostPolicy['reserve']>, now = Date.now()) {
  const scopeSha256 = fingerprint({ calendar: 'fixture', receipt: 'synthetic', seed: 'version-1' })
  const validFrom = new Date(now - 60_000).toISOString()
  const expiresAt = new Date(now + 3600_000).toISOString()
  const providerEnvelopeSha256 = fingerprint('synthetic provider envelope')
  // ceil(1.001) + ceil(3.6) + 3 = 9 micros per turn. Fixed fees apply once.
  const turns = (['production', 'review'] as const).flatMap(phase => REVIEW_SEQUENCE.map((role, i) => ({
    phase, role, runtime: i < 3 ? 'n8n' as const : 'codex' as const, registryId: uuid(i + 1),
    workerKeySha256: fingerprint(['worker', i]), model: 'gpt-4o-mini', provider: 'openai',
    maxInputTokens: 1001, maxOutputTokens: 1800,
    inputMicrosPerMillion: 1000, outputMicrosPerMillion: 2000, allFeesMicros: 3,
  })))
  const plan = { scopeSha256, validFrom, expiresAt, providerEnvelopeSha256, fixedFeesMicros: 7, turns }
  const capMicros = 97
  const planSha256 = fingerprint({ capMicros, plan })

  // Issue a separate simulated attestation only for the current position.
  function turn(position: number, coordinated = true) {
    const { phase, role, registryId, workerKeySha256, runtime, model } = turns[position - 1]
    const worker: CalendarWorker = { scopeSha256, position, phase, role, registryId, workerKeySha256, runtime, model,
      inputSha256: fingerprint(['stage input', position]) }
    const request = { model, systemPrompt: 'fixture', userPrompt: 'predecessor for turn ' + position,
      temperature: 0.2, maxTokens: 1800, singleAttempt: true,
      costContext: { reference: { type: 'agent_work_item', id: uuid(100) }, agentRunId: uuid(100 + position),
        metadata: { operation: phase === 'production' ? PRODUCTION : REVIEW_VERSION, stage: role } } }
    const verifiedRequest = { scopeSha256, planSha256, position, providerEnvelopeSha256, validFrom, expiresAt,
      requestSha256: fingerprint({ worker, request, coordinated }), inputTokenCeiling: 1001 }
    const policy = { enabled: true, scopeSha256, capMicros, verifiedBounds: plan, verifiedRequest, reserve }
    return { request, worker, coordinated, policy }
  }

  return { scopeSha256, planSha256, plan, capMicros, totalMicros: 97, turn }
}
