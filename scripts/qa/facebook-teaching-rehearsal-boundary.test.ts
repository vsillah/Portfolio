// @vitest-environment node
// Offline rehearsal only: these synthetic records confer no research, review, or release credit.
import { describe, expect, it, vi } from 'vitest'
import { makeSyntheticFacebookEvidence } from '../../lib/__fixtures__/facebook-evidence'
import { buildCalendarCreativeBinding, REVIEW_SEQUENCE, REVIEW_VERSION, sha256,
  validateCalendarReviews } from '../../lib/social-calendar-five-reviews'
import { verifyCalendarProduction, PRODUCTION_REQUIRED, stageOutput } from '../../lib/social-calendar-production'
import { verifyFacebookEvidence } from '../../lib/social-facebook-evidence'
import { evaluateAttributablePerformance } from '../../lib/attributable-performance-evidence'
import { validatePublicSignalMeasurement } from '../../lib/social-public-signal-measurement'
import { assertCalendarBudget, CALENDAR_SPEND_BLOCKER } from '../social-calendar-budget'
import { readCalendarCostPolicy } from '../social-calendar-cost-policy'
import { assessSavedCalendarReview } from '../../lib/social-calendar-review-gate'
import { brainCitation } from '../../lib/social-open-brain'

const brain = vi.hoisted(() => ({ current: vi.fn() }))
vi.mock('../../lib/social-open-brain', async importOriginal => ({
    ...await importOriginal<typeof import('../../lib/social-open-brain')>(),
    currentBrainReceipts: brain.current,
}))

const now = new Date('2026-12-17T15:00:00.000Z')
const id = (last: number) => `00000000-0000-4000-8000-${last.toString().padStart(12, '0')}`

function syntheticResearch() {
  const fixture = makeSyntheticFacebookEvidence()
  const reads: string[] = []
  const admin = { from(table: string) {
    reads.push(table)
    if (table !== 'social_content_research_packets') throw Error('Unexpected table access')
    return { select: () => ({ eq: () => ({ eq: () => ({ single: async () => ({ data: fixture.packet, error: null }) }) }) }) }
  } }
  const source = { receipt_id: fixture.receiptId, source_id: 'open-brain:fictional',
    source_kind: 'open_brain_approved_projection', approval_status: 'approved',
    approved_at: fixture.version, approved_by: 'owner-1', privacy_classification: 'public_safe',
    provenance: 'synthetic', summary_sha256: 'b'.repeat(64), raw_content_included: false,
    product_identity: 'fictional_portfolio', metadata: { artifact_sha256: 'a'.repeat(64) } }
  fixture.work.metadata.source_receipts = [brainCitation(source as never)]
  brain.current.mockResolvedValue([source])
  return { ...fixture, admin, reads }
}

function syntheticSavedDraft() {
  const calendar = { id: id(1), social_content_id: id(2), authorization_status: 'authorized', due_status: 'planned',
    channel: 'facebook', scheduled_for: '2026-12-24T15:00:00.000Z', campaign_id: null, metadata: {} }
  const queue = { id: id(2), updated_at: '2026-12-17T14:00:00.000Z', platform: 'facebook',
    target_platforms: ['facebook'], status: 'draft', content_format: 'single_image',
    post_text: 'A fictional teaching example.', image_url: 'https://example.test/synthetic.png', rag_context: {} }
  const binding = buildCalendarCreativeBinding(calendar, queue, {
    source_commit: '1'.repeat(40), source_manifest_sha256: sha256('synthetic source'),
    media_sha256s: [sha256('synthetic image')], alt_texts: ['Fictional image'],
    review_mp4_sha256: sha256('synthetic walkthrough'),
  })
  const reviews = REVIEW_SEQUENCE.map((agent_key, i) => ({ agent_key, run_id: id(10 + i),
    decision: 'passed' as const, completed_at: `2026-12-17T14:${(i + 1).toString().padStart(2, '0')}:00.000Z`,
    creative_sha256: binding.creative_sha256, predecessor_sha256: i ? sha256(`review ${i - 1}`) : null,
    result_sha256: sha256(`review ${i}`) }))
  return { calendar, queue, binding, reviews }
}

describe('zero-cost Facebook teaching rehearsal boundary', () => {
  it('uses the real measured cohort and momentum validators, yet rejects an unscored rehearsal as research', async () => {
    const f = syntheticResearch()
    expect(f.performance).toMatchObject({ status: 'Scored', outlier_verdict: 'pass', external_actions_enabled: false })
    expect(validatePublicSignalMeasurement({ stored: f.measurement, submitted: f.measurement,
      coverageIdentity: f.calendar.metadata.facebook_evidence.topic_key,
      officialSourceUrl: f.packet.source_url, now: now.toISOString() }).valid).toBe(true)
    const validDigest = await verifyFacebookEvidence(f.admin as never, { ...f, receiptId: f.receiptId, now })
    expect(validDigest).toMatch(/^[a-f0-9]{64}$/)
    const measured = f.packet.actor_metadata.facebook_performance_input
    const unscored = evaluateAttributablePerformance({ candidate: measured.observations[0],
      comparables: measured.observations.slice(1), baselines: [], evaluated_at: f.packet.pattern_packet.facebook_evidence.performance_evaluated_at })
    expect(unscored).toMatchObject({ status: 'Unscored', outlier_verdict: 'unscored', handoff: 'none', external_actions_enabled: false })
    measured.baselines = []
    await expect(verifyFacebookEvidence(f.admin as never, { ...f, receiptId: f.receiptId, now })).rejects.toThrow()
    expect(f.reads).toEqual(['social_content_research_packets', 'social_content_research_packets'])
  })

  it('accepts illustrative outputs as text only; five simulated reviews still lack signed production credit', async () => {
    const saved = syntheticSavedDraft()
    const source = { receipt_id: 'coverage:' + '7'.repeat(32), approved_summary: 'Fictional evidence passage.' }
    expect(stageOutput(1, { receipt_id: source.receipt_id, evidence: 'Fictional evidence passage.',
      finding: 'Illustrative finding.', claim_boundary: 'Fictional only.' }, source as never)).toBeTruthy()
    expect(stageOutput(2, { post_text: saved.queue.post_text, rationale: 'Illustrative rationale.' }, source as never)).toBeTruthy()
    const packet = { version: REVIEW_VERSION, binding: saved.binding, reviews: saved.reviews }
    expect(validateCalendarReviews(saved.calendar, saved.queue, packet, now)).toBeNull()
    const rows = saved.reviews.map((review, i) => ({ calendar_item_id: saved.calendar.id,
      social_content_id: saved.queue.id, content_updated_at: saved.queue.updated_at, position: i + 1,
      version: REVIEW_VERSION, binding: saved.binding, review }))
    expect((await assessSavedCalendarReview({} as never, saved.calendar, saved.queue, rows, now)).blocker)
      .toBe(PRODUCTION_REQUIRED)
    expect(await verifyCalendarProduction({} as never, saved.calendar, saved.queue,
      saved.binding, saved.reviews, now)).toBe(PRODUCTION_REQUIRED)
    expect(validateCalendarReviews(saved.calendar, { ...saved.queue, post_text: 'Edited after review.' }, packet, now)).toBeTruthy()
  })

  it('holds dispatch at the existing $0 budget with no reservation, write, or provider call', () => {
    expect(readCalendarCostPolicy()).toMatchObject({ capMicros: 0, reserve: null, verifiedBounds: null })
    expect(() => assertCalendarBudget()).toThrow(CALENDAR_SPEND_BLOCKER)
  })
})
