import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { randomUUID } from 'node:crypto'
import { buildCalendarCreativeBinding, REVIEW_SEQUENCE, REVIEW_VERSION, sha256 } from './social-calendar-five-reviews'
const db = vi.hoisted(() => ({ tables: {} as Record<string, any[]>, writes: [] as any[], fail: false, race: false }))
vi.mock('@/lib/social-calendar-production', () => ({ verifyCalendarProduction: async () => null }))
const reviews = vi.hoisted(() => ({ blocker: null as string | null }))
vi.mock('@/lib/social-calendar-review-gate', async importOriginal => {
  const real = await importOriginal<typeof import('./social-calendar-review-gate')>()
  return {
    campaignCalendarReviews: (...args: Parameters<typeof real.campaignCalendarReviews>) => db.tables.social_calendar_review_results
      ? real.campaignCalendarReviews(...args)
      : new Map(db.tables.social_content_calendar_items.map(row => [
          row.id, { version: reviews.blocker || 'reviewed', blocker: reviews.blocker },
        ])),
    calendarReviewBlocker: (...args: Parameters<typeof real.calendarReviewBlocker>) => db.tables.social_calendar_review_results
      ? real.calendarReviewBlocker(...args) : reviews.blocker,
  }
})
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: { from(table: string) {
  let filters: Array<(r: any) => boolean> = [], update: any, one = false
  const q: any = {
    or: () => q, select: () => q, eq: (k: string, v: unknown) => { filters.push(r => r[k] === v); return q },
    in: (k: string, v: unknown[]) => { filters.push(r => v.includes(r[k])); return q }, order: () => q, limit: () => q,
    not: () => q, gte: () => q, lte: () => q,
    range: async () => ({ data: db.tables[table].map(row => ({
      ...structuredClone(row), social_content_queue: structuredClone(db.tables.social_content_queue.find(d => d.id === row.social_content_id)),
    })), error: null }),
    single: () => { one = true; return q }, update: (v: any) => { update = v; return q },
    then(resolve: any) {
      if (!db.tables[table]) throw new Error('Forbidden/unexpected table ' + table)
      if (update && db.fail) return Promise.resolve(resolve({ data: null, error: { message: 'write failed' } }))
      let rows = db.tables[table].filter(r => filters.every(f => f(r)))
      if (update && db.race) { db.race = false; rows = [] }
      if (update) for (const row of rows) { db.writes.push({ table, update }); Object.assign(row, structuredClone(update)) }
      return Promise.resolve(resolve({ data: structuredClone(one ? rows[0] : rows), error: null }))
    },
  }; return q
} } }))
import { getCampaignReviewBacklog, prepareCampaignReviewBatch, saveCampaignReviewCadence } from './campaign-review-backlog'
import { buildPractitionerContentQualityScaffold } from './social-practitioner-content'
import { practitionerContentQaFixture } from './social-practitioner-content-qa-fixture'
import { approvedRasterHashes, approvedRasterUrls } from './accelerated-campaign-activation'
import { GET as dueGate } from '@/app/api/cron/social-content-calendar-due-gates/route'
import { runAgentSlackNotificationSweep } from './agent-slack-notification-sweep'
import * as intelligence from './social-content-intelligence'
import { makeSyntheticFacebookEvidence } from './__fixtures__/facebook-evidence'
import { verifyFacebookEvidence } from './social-facebook-evidence'
const brain = vi.hoisted(() => ({ receipts: vi.fn() }))
vi.mock('./social-open-brain', () => ({ currentBrainReceipts: brain.receipts,
  brainCitation: (row: { receipt_id: string }) => ({ receipt_id: row.receipt_id, source_kind: 'open_brain_approved_projection' }) }))
vi.mock('@/lib/agent-slack-notification-sweep', () => ({ runAgentSlackNotificationSweep: vi.fn(async () => ({ results: [] })) }))
vi.mock('@/lib/agent-work-items', () => ({ createAgentWorkItem: vi.fn(() => { throw new Error('Unexpected new work') }) }))
const now = new Date('2026-10-05T11:00:00Z')
function approvedPractitionerPattern() {
  const fixture = practitionerContentQaFixture()
  const quality = (fixture.rag_context as any).practitioner_content_quality
  const application = quality.framework_application
  return {
    hook_structure: 'Open with the approved practitioner operating scene.',
    promise_value: 'Show the constraint, decision mechanism, and bounded result.',
    visual_headline: 'One queue. One decision owner.',
    practitioner_evidence: structuredClone(quality.evidence_packet),
    practitioner_framework: {
      framework_type: application.selected_framework.framework_type,
      hook_type: application.selected_framework.hook_type,
      proof_pattern: application.selected_framework.proof_pattern,
      cta_pattern: application.selected_framework.cta_pattern,
      practical_takeaway: application.copy_beats.practical_takeaway,
      cta: application.copy_beats.cta,
    },
  }
}
function seed(count = 12) {
  reviews.blocker = null
  db.writes = []; db.fail = false; db.race = false
  db.tables = { attraction_campaigns: [{ id: 'campaign', name: 'Synthetic campaign', status: 'active' }], social_content_calendar_items: [], agent_work_items: [], social_content_queue: [], social_content_research_packets: [{ id: 'evidence', title: 'Approved synthetic practitioner source', updated_at: '2026-10-04T12:00:00Z', actor_metadata: { source_freshness_receipt: { status: 'passed', evidence_version: '2026-10-04T12:00:00Z', expires_at: '2026-10-31T00:00:00Z' } }, status: 'approved', pattern_status: 'usable_framework', outlier_score: 80, source_url: 'https://example.test/research', privacy_notes: 'Synthetic anonymized operator evidence approved for public-use testing.', pattern_packet: approvedPractitionerPattern() }] }
  for (let i = 0; i < count; i++) {
    const c = { id: `calendar-${i}`, campaign_id: 'campaign', title: `Review ${i}`, channel: 'linkedin', campaign_phase: 'teach', social_content_id: `draft-${i}`, authorization_status: 'authorized', due_status: 'planned', scheduled_for: '2026-10-10T12:00:00Z', updated_at: 'v1', metadata: { platform_draft_handoff: { work_item_id: `work-${i}` } } }
    db.tables.social_content_calendar_items.push(c)
    db.tables.social_content_queue.push({
      ...structuredClone(practitionerContentQaFixture()),
      id: c.social_content_id,
      status: 'draft',
    })
    db.tables.agent_work_items.push({ id: `work-${i}`, source_type: 'social_content_calendar_authorization', updated_at: 'v1', metadata: { calendar_item_id: c.id, campaign_id: c.campaign_id, channel: c.channel, campaign_phase: c.campaign_phase, social_content_id: c.social_content_id, draft_handoff_only: true, research_packet_ids: ['evidence'], insight: { title: c.title, content_angle: 'A practical workflow review', approved_research_patterns: [{ packet_id: 'evidence' }] } } })
  }
  db.tables.social_content_queue.push({
    id: 'published-calibration-1',
    platform: 'linkedin',
    status: 'published',
    post_text: 'A nonprofit operations lead reconciled three spreadsheets every Friday before moving the rules into one reviewed queue.',
    content_pillar: 'AI and product management',
    published_at: '2026-09-25T12:00:00Z',
    updated_at: '2026-09-26T12:00:00Z',
    rag_context: {
      engagement: {
        latest_score: 81,
        recommendation_label: 'high signal',
        latest: { comments: 7, shares: 3, reactions: 28, capturedAt: '2026-09-26T12:00:00Z' },
      },
      content_calibration: {
        reference_curation: { gold_standard: true, reason: 'Operators answered with their own workflow examples.' },
        experiment_tags: {
          experiment_id: 'practitioner-depth-001',
          anecdote_depth: 'scene',
          specificity: 'high',
          evidence_type: 'observed_result',
          hook_framework: 'operational_scene',
          channel: 'linkedin',
          visual_treatment: 'deterministic_constraint_decision_result',
          hypothesis: 'Concrete operating scenes may correlate with substantive comments.',
          causal_claim_boundary: 'correlational_only',
        },
      },
    },
  })
}
describe('campaign rolling review persistence', () => {
  beforeEach(() => seed())
  it('keeps a fully bound Facebook teaching source inside the existing review backlog', async () => {
    seed(0)
    const f = makeSyntheticFacebookEvidence()
    const at = new Date('2026-12-17T15:00:00.000Z')
    brain.receipts.mockResolvedValue([{ receipt_id: f.receiptId, approved_by: 'owner-1',
      privacy_classification: 'public_safe', metadata: { artifact_sha256: 'a'.repeat(64) } }])
    Object.assign(f.calendar, { campaign_id: 'campaign', campaign_phase: 'teach', title: 'Source decisions',
      scheduled_for: '2026-12-24T15:00:00.000Z' })
    Object.assign(f.work, { source_type: 'social_content_calendar_authorization' })
    Object.assign(f.work.metadata, { campaign_id: 'campaign', campaign_phase: 'teach', draft_handoff_only: true,
      insight: { title: 'Source decisions', content_angle: 'Show the owner approval boundary',
        approved_research_patterns: [{ packet_id: f.packet.id }] } })
    const quality = practitionerContentQaFixture()
    Object.assign(f.queue, quality, { id: f.queue.id, platform: 'facebook', status: 'draft',
      content_format: 'single_image', target_platforms: ['facebook'], created_at: f.version,
      updated_at: f.version, scheduled_for: null,
      rag_context: { ...quality.rag_context, ...f.queue.rag_context } })
    db.tables.social_content_research_packets = [f.packet]
    db.tables.social_content_calendar_items = [f.calendar]
    db.tables.agent_work_items = [f.work]
    db.tables.social_content_queue = [f.queue]
    const admin = (await import('@/lib/supabase')).supabaseAdmin
    const digest = await verifyFacebookEvidence(admin, { calendar: f.calendar, queue: f.queue,
      work: f.work, receiptId: f.receiptId, now: at })
    f.calendar.authorization_status = 'authorized'
    f.calendar.metadata.facebook_evidence_digest = digest
    const projected = await getCampaignReviewBacklog('campaign', at)
    expect(projected.rows[0]).toMatchObject({ id: f.calendar.id, internal_review_only: true,
      source_expires_at: '2026-12-20T15:45:13.378Z' })
    expect(projected.rows[0].reason).not.toContain('source')
    expect(db.writes).toEqual([])
    f.calendar.metadata.facebook_evidence.source_freshness_receipt.expires_at = '2026-12-16T15:45:13.378Z'
    const stale = await getCampaignReviewBacklog('campaign', at)
    expect(stale.rows[0]).toMatchObject({ id: f.calendar.id, state: 'blocked', internal_review_only: true })
    expect(stale.rows[0].reason).toContain('Facebook source')
    delete f.calendar.metadata.facebook_evidence
    const retained = await getCampaignReviewBacklog('campaign', at)
    expect(retained.rows[0]).toMatchObject({ id: f.calendar.id, state: 'blocked', internal_review_only: true })
    expect(db.writes).toEqual([])
  })
  it('uses the actual protected register on initial preparation, replay and creative drift', async () => {
    seed(1)
    const calendar = db.tables.social_content_calendar_items[0], queue = db.tables.social_content_queue[0]
    calendar.id = randomUUID()
    calendar.social_content_id = randomUUID()
    Object.assign(db.tables.agent_work_items[0].metadata, { calendar_item_id: calendar.id, social_content_id: calendar.social_content_id })
    Object.assign(queue, { id: calendar.social_content_id, updated_at: '2026-10-05T09:00:00.010002Z', image_url: 'https://example.test/proof' })
    db.tables.social_content_publishes = []
    queue.rag_context.campaign_id = calendar.campaign_id
    db.tables.social_calendar_review_results = []
    expect((await prepareCampaignReviewBatch('campaign', { now })).blocked).toBe(1)
    expect(db.writes).toEqual([])
    const binding = buildCalendarCreativeBinding(calendar, queue, {
      media_sha256s: [sha256('asset')], alt_texts: ['Synthetic diagram'], source_commit: '1'.repeat(40),
      review_mp4_sha256: sha256('video'), source_manifest_sha256: sha256('manifest'),
    })
    db.tables.social_calendar_review_results = REVIEW_SEQUENCE.map((agent_key, i) => ({
      calendar_item_id: calendar.id, social_content_id: queue.id, content_updated_at: queue.updated_at,
      version: REVIEW_VERSION, binding, position: i + 1, review: {
        agent_key, run_id: randomUUID(), completed_at: '2026-10-05T10:0' + i + ':00Z', decision: 'passed',
        creative_sha256: binding.creative_sha256, result_sha256: sha256(String(i)),
        predecessor_sha256: i ? sha256(String(i - 1)) : null,
      },
    }))
    const first = await prepareCampaignReviewBatch('campaign', { now, syncCalendarPreparation: true })
    expect(first.rows[0]).toMatchObject({ state: 'ready', reason: '' })
    expect(first.prepared_count).toBe(1)
    const writes = db.writes.length
    expect(await prepareCampaignReviewBatch('campaign', { now, syncCalendarPreparation: true })).toMatchObject({ ready: 1, prepared_count: 0 })
    expect(db.writes.length).toBe(writes)
    queue.image_url += '-changed'
    expect(await prepareCampaignReviewBatch('campaign', { now })).toMatchObject({ ready: 0, notification: null, blocked: 1 })
  })
  it('requires independent reviews for new and reused packets, even with legacy challenger flags', async () => {
    seed(1)
    reviews.blocker = 'Five independent reviews required'
    const blocked = await prepareCampaignReviewBatch('campaign', { now })
    expect(blocked.rows[0]).toMatchObject({ state: 'blocked', reason: reviews.blocker })
    expect(blocked.notification).toBeNull()
    expect(db.writes).toEqual([])
    reviews.blocker = null
    expect((await prepareCampaignReviewBatch('campaign', { now })).prepared_count).toBe(1)
    reviews.blocker = 'Five independent reviews required'
    const replay = await prepareCampaignReviewBatch('campaign', { now })
    expect(replay.ready).toBe(0)
    expect(replay.notification).toBeNull()
  })
  it('does not prepare a YouTube calendar packet without a ready description cohort', async () => {
    db.tables.social_content_calendar_items[0].channel = 'youtube'
    db.tables.agent_work_items[0].metadata.channel = 'youtube'

    const result = await prepareCampaignReviewBatch('campaign', { now })

    expect(result.prepared_items).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ calendar_item_id: 'calendar-0' }),
    ]))
    expect(result.blocked_items).toEqual(expect.arrayContaining([
      expect.objectContaining({
        calendar_item_id: 'calendar-0',
        reason: expect.stringContaining('YouTube description evidence has not passed its outlier benchmark.'),
      }),
    ]))
    expect(db.tables.agent_work_items[0].metadata.channel_lanes?.youtube).toBeUndefined()
  })
  it('fails closed when linked source evidence has no outlier score', async () => {
    seed(1)
    delete db.tables.social_content_research_packets[0].outlier_score
    const result = await getCampaignReviewBacklog('campaign', now)
    expect(result.rows[0]).toMatchObject({ state: 'blocked', reason: expect.stringContaining('Unscored packets observed: 1; required: 0') })
    expect((await prepareCampaignReviewBatch('campaign', { now })).prepared_count).toBe(0)
  })
  it('requires a future declared source expiry at the exact freshness boundary', async () => {
    seed(1)
    db.tables.social_content_research_packets[0].actor_metadata.source_freshness_receipt.expires_at = now.toISOString()
    expect((await getCampaignReviewBacklog('campaign', now)).rows[0]).toMatchObject({ state: 'blocked' })
    db.tables.social_content_research_packets[0].actor_metadata.source_freshness_receipt.expires_at = new Date(now.getTime() + 1).toISOString()
    expect((await getCampaignReviewBacklog('campaign', now)).rows[0]).toMatchObject({ state: 'eligible' })
  })
  it('uses the production packet schema and rejects an unbound, malformed, or changed receipt', async () => {
    seed(1)
    const source = db.tables.social_content_research_packets[0]
    expect(source).not.toHaveProperty('expires_at')
    source.expires_at = '2099-01-01T00:00:00Z' // A mock-only column must not authorize preparation.
    source.actor_metadata.source_freshness_receipt.evidence_version = 'older-version'
    expect((await prepareCampaignReviewBatch('campaign', { now })).prepared_count).toBe(0)
    source.actor_metadata.source_freshness_receipt.evidence_version = source.updated_at
    source.actor_metadata.source_freshness_receipt.expires_at = 'tomorrow'
    expect((await getCampaignReviewBacklog('campaign', now)).rows[0]).toMatchObject({ state: 'blocked' })
    source.actor_metadata.source_freshness_receipt.expires_at = '2026-10-31T00:00:00Z'
    expect((await getCampaignReviewBacklog('campaign', now)).rows[0]).toMatchObject({ state: 'eligible' })
    source.updated_at = '2026-10-04T13:00:00Z'
    expect((await prepareCampaignReviewBatch('campaign', { now })).prepared_count).toBe(0)
  })
  it('uses only matching source-specific metadata expiry and rejects ambiguous dates', async () => {
    seed(1)
    const source = db.tables.social_content_research_packets[0]
    delete source.actor_metadata.source_freshness_receipt
    source.actor_metadata.official_signal = { expires_at: '2026-10-31T00:00:00Z' }
    source.actor_metadata.topic_momentum_receipt = { expires_at: '2026-10-31T00:00:00.000Z' }
    expect((await getCampaignReviewBacklog('campaign', now)).rows[0]).toMatchObject({ state: 'eligible' })
    source.actor_metadata.topic_momentum_receipt.expires_at = '2026-11-01T00:00:00Z'
    expect((await getCampaignReviewBacklog('campaign', now)).rows[0]).toMatchObject({ state: 'blocked' })
    delete source.actor_metadata.topic_momentum_receipt
    delete source.actor_metadata.official_signal
    expect((await getCampaignReviewBacklog('campaign', now)).rows[0]).toMatchObject({ state: 'blocked' })
  })
  it('preserves canonical copy, records one blocked recovery, then replays one versioned ready receipt', async () => {
    seed(1)
    const originalCopy = db.tables.social_content_queue[0].post_text
    const practitioner = structuredClone(db.tables.social_content_queue[0].rag_context.practitioner_content_quality)
    delete db.tables.social_content_queue[0].rag_context.practitioner_content_quality
    const options = { now, dueOnly: true, preserveSocialContent: true, syncCalendarPreparation: true }

    const blocked = await prepareCampaignReviewBatch('campaign', options)
    expect(blocked.prepared_count).toBe(0)
    expect(blocked.calendar_receipts).toEqual([expect.objectContaining({ calendar_item_id: 'calendar-0', state: 'blocked' })])
    expect(blocked.blocked_items[0].recovery_action).toBe('/admin/social-content/draft-0?step=copy')
    expect(db.tables.social_content_queue[0].post_text).toBe(originalCopy)
    expect(db.writes.map(write => write.table)).toEqual(['social_content_calendar_items'])
    const blockedWrites = db.writes.length
    expect((await prepareCampaignReviewBatch('campaign', options)).calendar_receipts).toEqual([])
    expect(db.writes).toHaveLength(blockedWrites)

    db.tables.social_content_queue[0].rag_context.practitioner_content_quality = practitioner
    const ready = await prepareCampaignReviewBatch('campaign', options)
    expect(ready.prepared_count).toBe(1)
    expect(ready.calendar_receipts).toEqual([expect.objectContaining({ calendar_item_id: 'calendar-0', state: 'ready', content_version: expect.stringMatching(/^[a-f0-9]{64}$/) })])
    const receipt = structuredClone(db.tables.social_content_calendar_items[0].metadata.publish_preparation)
    expect(receipt).toMatchObject({
      status: 'ready', social_content_id: 'draft-0', trigger_at: '2026-10-04T12:00:00.000Z',
      scheduled_for: '2026-10-10T12:00:00Z', review_path: '/admin/social-content/draft-0?step=copy',
    })
    expect(db.tables.social_content_queue[0].post_text).toBe(originalCopy)
    const readyWrites = db.writes.length
    expect((await prepareCampaignReviewBatch('campaign', options)).calendar_receipts).toEqual([])
    expect(db.writes).toHaveLength(readyWrites)
    expect(db.tables.social_content_calendar_items[0].metadata.publish_preparation).toEqual(receipt)
    expect(db.tables.agent_work_items[0].metadata.side_effects)
      .toEqual(expect.objectContaining({ publish: false, upload: false, provider_calls: false, slack_send: false }))
    expect(Object.values(db.tables.agent_work_items[0].metadata.channel_lanes.linkedin.draft_packet.side_effects).every(value => value === false)).toBe(true)
  })
  it('synchronizes only explicitly selected calendar items during a bounded preparation cycle', async () => {
    seed(2)
    delete db.tables.social_content_queue[0].rag_context.practitioner_content_quality
    delete db.tables.social_content_queue[1].rag_context.practitioner_content_quality

    const result = await prepareCampaignReviewBatch('campaign', {
      now,
      dueOnly: true,
      preserveSocialContent: true,
      syncCalendarPreparation: true,
      calendarItemIds: ['calendar-0'],
    })

    expect(result.calendar_receipts).toEqual([
      expect.objectContaining({ calendar_item_id: 'calendar-0', state: 'blocked' }),
    ])
    expect(db.tables.social_content_calendar_items[0].metadata.publish_preparation).toMatchObject({ status: 'blocked' })
    expect(db.tables.social_content_calendar_items[1].metadata.publish_preparation).toBeUndefined()
    expect(db.writes.filter(write => write.table === 'social_content_calendar_items')).toHaveLength(1)
  })
  it('prepares at most five existing channel packets, keeps provenance, and dedupes repeated/concurrent refill', async () => {
    const [a, b] = await Promise.all([prepareCampaignReviewBatch('campaign', { now }), prepareCampaignReviewBatch('campaign', { now })])
    expect(a.prepared_count + b.prepared_count).toBe(5)
    expect((await prepareCampaignReviewBatch('campaign', { now })).prepared_count).toBe(0)
    expect(db.writes).toHaveLength(10)
    expect(db.writes[0].update.updated_at).toMatch(/^202/)
    const meta = db.tables.agent_work_items[0].metadata
    expect(meta.channel_lanes.linkedin.status).toBe('in_review')
    expect(meta.channel_lanes.linkedin.draft_packet.shared_source).toMatchObject({ calendar_item_id: 'calendar-0', campaign_id: 'campaign', social_content_id: 'draft-0', work_item_id: 'work-0', evidence_ids: ['evidence'], channel: 'linkedin' })
    expect(meta.channel_lanes.linkedin.draft_packet.enrichment_receipt).toMatchObject({
      status: 'passed',
      checks: {
        research_frameworks: { status: 'passed' },
        voice_calibration: { status: 'passed' },
        editorial_challenger: { status: 'passed' },
      },
    })
    expect(meta.channel_lanes.linkedin.draft_packet.orchestration_evidence.voice_translation.calibration_application).toMatchObject({
      causal_claim_boundary: 'correlational_only',
      selected_references: [expect.objectContaining({
        id: 'portfolio-social-published-calibration-1',
        engagement_recommendation: expect.stringContaining('high signal'),
        experiment_tags: expect.objectContaining({
          experiment_id: 'practitioner-depth-001',
          causal_claim_boundary: 'correlational_only',
        }),
      })],
    })
    expect(meta.channel_lanes.linkedin.draft_packet.fields.reviewer_trace).toMatchObject({
      calibration_reference_ids: ['portfolio-social-published-calibration-1'],
      calibration_causal_boundary: 'correlational_only',
    })
    expect(meta.channel_lanes.linkedin.draft_packet.fields.practitioner_quality_receipt).toMatchObject({
      version: 'practitioner_evidence_v1',
      status: 'passed',
      specificity_result: 'specific',
      social_content_id: 'draft-0',
    })
    expect(meta.channel_lanes.linkedin.draft_packet.fields.practitioner_content_quality).toMatchObject({
      version: 'practitioner_evidence_v1',
      evidence_packet: { status: 'approved' },
    })
    expect(meta.rolling_review.linkedin.review_path).toBe('/admin/social-content/draft-0?step=copy')
    expect(meta.rolling_review.linkedin.content_version).toMatch(/^[a-f0-9]{64}$/)
    expect(meta.rolling_review_claims.linkedin.status).toBe('prepared')
    expect(Object.values(meta.side_effects).every(v => v === false)).toBe(true)
    expect(db.tables.social_content_queue[0].status).toBe('draft')
  })
  it('fills Sunday horizon to ten and respects revision day limit of three', async () => {
    const tuesday = await prepareCampaignReviewBatch('campaign', { now: new Date('2026-10-06T12:00:00Z'), scheduled: true })
    expect(tuesday.prepared_count).toBe(3)
    seed(); db.tables.social_content_calendar_items.forEach(c => c.scheduled_for = '2026-10-15T12:00:00Z')
    expect((await prepareCampaignReviewBatch('campaign', { now: new Date('2026-10-11T21:00:00Z'), scheduled: true })).ready).toBe(10)
  })
  it('does not execute before the review window or on Saturday', async () => {
    expect((await prepareCampaignReviewBatch('campaign', { now, scheduled: true })).prepared_count).toBe(0)
    expect((await prepareCampaignReviewBatch('campaign', { now: new Date('2026-10-10T09:00:00Z'), scheduled: true })).prepared_count).toBe(0)
    expect(db.writes).toEqual([])
  })
  it.each(['pending', 'rejected', 'archived'])('fails closed on canonical evidence status %s', async status => {
    db.tables.social_content_research_packets[0].status = status
    expect((await prepareCampaignReviewBatch('campaign', { now })).blocked).toBe(12)
    expect(db.writes).toEqual([])
  })
  it('blocks expired, missing, or unusable evidence and unauthorized lineage', async () => {
    db.tables.social_content_research_packets[0].actor_metadata.source_freshness_receipt.expires_at = '2026-10-01T00:00:00Z'
    expect((await getCampaignReviewBacklog('campaign', now)).blocked).toBe(12)
    delete db.tables.social_content_research_packets[0].actor_metadata.source_freshness_receipt.expires_at
    expect((await getCampaignReviewBacklog('campaign', now)).rows[0].reason).toContain('Undated freshness windows observed: 1; required: 0')
    db.tables.social_content_research_packets[0].actor_metadata.source_freshness_receipt.expires_at = '2026-10-31T00:00:00Z'
    db.tables.social_content_calendar_items[0].authorization_status = 'pending'
    db.tables.agent_work_items[1].metadata.campaign_id = 'other'
    db.tables.agent_work_items[2].metadata.research_packet_ids = ['missing']
    const result = await prepareCampaignReviewBatch('campaign', { now })
    expect(result.blocked).toBe(3)
    expect(result.rows[0].href).toContain('calendar_item=calendar-0')
    expect(db.tables.agent_work_items[0].metadata.channel_lanes).toBeUndefined()
  })
  it('does not overwrite concurrent reviewer changes, reviewed drafts, or hide errors', async () => {
    seed(1); db.race = true
    expect((await prepareCampaignReviewBatch('campaign', { now })).prepared_count).toBe(0)
    db.tables.social_content_queue[0].status = 'approved'
    expect((await prepareCampaignReviewBatch('campaign', { now })).rows[0].state).toBe('reviewed')
    db.tables.social_content_queue[0].status = 'draft'; db.fail = true
    await expect(prepareCampaignReviewBatch('campaign', { now })).rejects.toThrow('write failed')
  })
  it('revalidates changed evidence, reports shortages, honors calendar dates, and keeps dry runs read-only', async () => {
    seed(1); await prepareCampaignReviewBatch('campaign', { now })
    db.tables.social_content_research_packets[0].pattern_packet = { changed: true }
    expect((await getCampaignReviewBacklog('campaign', now)).ready).toBe(0)
    db.tables.social_content_calendar_items[0].metadata.review_due_at = '2026-12-01T00:00:00Z'
    expect((await getCampaignReviewBacklog('campaign', now)).rows[0].trigger_at).toBe('2026-10-04T12:00:00.000Z')
    seed(2); const result = await prepareCampaignReviewBatch('campaign', { now, dryRun: true })
    expect(result.gap).toBe(10); expect(db.writes).toEqual([])
    expect((await prepareCampaignReviewBatch('campaign', { now })).gap).toBe(8)
  })
  it('saves configuration only in canonical calendar metadata', async () => {
    await saveCampaignReviewCadence('campaign', { target_ready: 7, primary_limit: 2 })
    const result = await prepareCampaignReviewBatch('campaign', { now })
    expect(result.prepared_count).toBe(2); expect(result.config.target_ready).toBe(7)
    expect(db.writes[0].table).toBe('social_content_calendar_items')
  })
  it('blocks an unversioned existing review packet and changed sources', async () => {
    seed(1); await prepareCampaignReviewBatch('campaign', { now })
    const meta = db.tables.agent_work_items[0].metadata
    const packet = structuredClone(meta.channel_lanes.linkedin.draft_packet)
    delete meta.rolling_review
    expect((await getCampaignReviewBacklog('campaign', now)).rows[0]).toMatchObject({
      state: 'blocked',
      reason: expect.stringContaining('lacks a current version'),
    })
    expect((await prepareCampaignReviewBatch('campaign', { now })).prepared_count).toBe(0)
    expect(meta.channel_lanes.linkedin.draft_packet).toEqual(packet)
    meta.channel_lanes.linkedin.draft_packet.shared_source.campaign_id = 'different'
    expect((await getCampaignReviewBacklog('campaign', now)).blocked).toBe(1)
  })
  it('never preserves a legacy in-review packet that omitted the practitioner receipt', async () => {
    seed(1); await prepareCampaignReviewBatch('campaign', { now })
    const meta = db.tables.agent_work_items[0].metadata
    delete meta.rolling_review
    delete meta.channel_lanes.linkedin.draft_packet.fields.practitioner_quality_receipt
    delete meta.channel_lanes.linkedin.draft_packet.fields.practitioner_content_quality

    const result = await getCampaignReviewBacklog('campaign', now)

    expect(result.ready).toBe(0)
    expect(result.rows[0]).toMatchObject({
      state: 'blocked',
      reason: expect.stringContaining('missing its passed practitioner-quality receipt'),
      href: '/admin/social-content/draft-0?step=copy',
    })
  })
  it('dedupes shared social drafts and honors campaign boundaries and external locks', async () => {
    seed(3)
    db.tables.social_content_calendar_items[1].social_content_id = 'draft-0'
    db.tables.agent_work_items[1].metadata.social_content_id = 'draft-0'
    db.tables.agent_work_items[2].metadata.external_execution_enabled = true
    expect((await prepareCampaignReviewBatch('campaign', { now })).prepared_count).toBe(1)
    db.tables.attraction_campaigns[0].ends_at = '2026-10-08T00:00:00Z'
    expect((await getCampaignReviewBacklog('campaign', now)).rows).toEqual([])
  })

  it('claims due items in priority order and does not let a future trigger defer preparation', async () => {
    seed(3)
    db.tables.social_content_calendar_items[0].metadata.review_priority = 'low'
    db.tables.social_content_calendar_items[0].metadata.review_trigger_at = now.toISOString()
    db.tables.social_content_calendar_items[1].metadata.review_priority = 'urgent'
    db.tables.social_content_calendar_items[1].metadata.review_trigger_at = now.toISOString()
    db.tables.social_content_calendar_items[2].metadata.review_priority = 'high'
    db.tables.social_content_calendar_items[2].metadata.review_trigger_at = '2026-10-06T11:00:00Z'

    const result = await prepareCampaignReviewBatch('campaign', {
      now,
      dueOnly: true,
      calendarItemIds: ['calendar-0', 'calendar-1', 'calendar-2'],
    })

    expect(result.prepared_items.map(item => item.calendar_item_id)).toEqual(['calendar-1', 'calendar-2', 'calendar-0'])
    expect(result.prepared_items.every(item => /^[a-f0-9]{64}$/.test(item.content_version))).toBe(true)
    expect(db.tables.agent_work_items[2].metadata.rolling_review).toBeDefined()
  })

  it('builds a complete receipt-backed practitioner record when the marker is omitted and approved inputs are sufficient', async () => {
    seed(1)
    delete db.tables.social_content_queue[0].rag_context.practitioner_content_quality

    const result = await prepareCampaignReviewBatch('campaign', { now })

    expect(result.prepared_count).toBe(1)
    expect(result.blocked_items).toEqual([])
    expect(db.tables.social_content_queue[0]).toMatchObject({
      status: 'draft',
      hormozi_framework: { framework_type: 'proof_stacking' },
      rag_context: {
        practitioner_content_quality: {
          version: 'practitioner_evidence_v1',
          evidence_packet: {
            status: 'approved',
            source_provenance: [expect.objectContaining({ source_id: 'evidence', approved_for_public_use: true })],
            redaction_receipt: { status: 'passed' },
          },
          framework_application: {
            status: 'applied',
            content_shape: {
              format: 'justified_short_form',
              target_min_characters: 800,
              target_max_characters: 1799,
            },
            performance_calibration: {
              status: 'applied',
              reference_ids: ['portfolio-social-published-calibration-1'],
              causal_claim_boundary: 'correlational_only',
            },
          },
          deterministic_visual: {
            candidate: { status: 'in_review', renderer: 'html_svg' },
            art_direction_receipt: { provider: 'none', status: 'not_called' },
          },
        },
      },
    })
    expect(db.tables.social_content_queue[0].post_text.length).toBeGreaterThanOrEqual(800)
    expect(db.writes.map(write => write.table)).toEqual(['social_content_queue', 'agent_work_items', 'agent_work_items'])
    expect(db.writes[0].update).not.toHaveProperty('image_url')
    expect(db.writes[0].update).not.toHaveProperty('video_url')
    expect(db.writes[0].update).not.toHaveProperty('scheduled_for')
    expect(db.writes[0].update).not.toHaveProperty('status')
    const packet = db.tables.agent_work_items[0].metadata.channel_lanes.linkedin.draft_packet
    expect(packet.fields.practitioner_quality_receipt).toMatchObject({ status: 'passed', social_content_id: 'draft-0' })
    expect(packet.fields.canonical_practitioner_copy.post_text).toBe(db.tables.social_content_queue[0].post_text)
    expect(Object.values(packet.side_effects).every(value => value === false)).toBe(true)
  })

  it('hydrates the untouched PR #1045 practitioner scaffold from approved inputs', async () => {
    seed(1)
    const plannedAngle = 'A practical workflow review'
    const scaffold = buildPractitionerContentQualityScaffold({
      channel: 'linkedin',
      title: 'Review 0',
      plannedAngle,
    })
    db.tables.social_content_queue[0].post_text = [
      'Calendar draft seed: Review 0',
      `Planned angle: ${plannedAngle}`,
      'Campaign phase: teach',
      'This is an internal draft seed. Shaka/content agents should turn it into reviewed channel copy before any publish approval.',
    ].join('\n\n')
    db.tables.social_content_queue[0].rag_context = {
      source: 'social_content_calendar_authorization',
      campaign_phase: 'teach',
      planned_angle: plannedAngle,
      ...scaffold,
    }

    const result = await prepareCampaignReviewBatch('campaign', { now })

    expect(result.prepared_count).toBe(1)
    expect(db.writes.map(write => write.table)).toEqual(['social_content_queue', 'agent_work_items', 'agent_work_items'])
    expect(db.tables.social_content_queue[0].rag_context.practitioner_content_quality).toMatchObject({
      evidence_packet: { status: 'approved' },
      framework_application: {
        status: 'applied',
        content_shape: {
          format: 'justified_short_form',
          target_min_characters: 800,
          target_max_characters: 1799,
        },
      },
    })
    expect(db.tables.social_content_queue[0].rag_context).toMatchObject({
      source: 'social_content_calendar_authorization',
      source_type: 'social_content_calendar_item',
      calendar_item_id: 'calendar-0',
      campaign_id: 'campaign',
      campaign_phase: 'teach',
      channel: 'linkedin',
      publish_gate: 'draft_only',
      external_execution_enabled: false,
    })
  })

  it('restores a legacy calendar draft-only boundary before copy approval', async () => {
    seed(1)
    db.tables.social_content_queue[0].rag_context = {}

    const result = await prepareCampaignReviewBatch('campaign', { now })

    expect(result.prepared_count).toBe(1)
    expect(db.tables.social_content_queue[0].rag_context).toMatchObject({
      source: 'social_content_calendar_authorization',
      source_type: 'social_content_calendar_item',
      calendar_item_id: 'calendar-0',
      campaign_id: 'campaign',
      campaign_phase: 'teach',
      channel: 'linkedin',
      publish_gate: 'draft_only',
      external_execution_enabled: false,
      approval_boundary: expect.stringContaining('does not publish'),
    })
  })

  it('preserves substantive human edits to an incomplete practitioner scaffold', async () => {
    seed(1)
    const plannedAngle = 'A practical workflow review'
    const scaffold = buildPractitionerContentQualityScaffold({
      channel: 'linkedin',
      title: 'Review 0',
      plannedAngle,
    })
    scaffold.practitioner_content_quality.evidence_packet.situation = 'A practitioner added this specific operating situation for revision.'
    db.tables.social_content_queue[0].post_text = [
      'Calendar draft seed: Review 0',
      `Planned angle: ${plannedAngle}`,
      'Campaign phase: teach',
      'This is an internal draft seed. Shaka/content agents should turn it into reviewed channel copy before any publish approval.',
    ].join('\n\n')
    db.tables.social_content_queue[0].rag_context = {
      source: 'social_content_calendar_authorization',
      campaign_phase: 'teach',
      planned_angle: plannedAngle,
      ...scaffold,
    }

    const result = await prepareCampaignReviewBatch('campaign', { now })

    expect(result.prepared_count).toBe(0)
    expect(result.blocked_items[0]).toMatchObject({
      recovery_action: '/admin/social-content/draft-0?step=copy',
    })
    expect(result.blocked_items[0].reason).toContain('[packet_not_approved]')
    expect(db.tables.social_content_queue[0].rag_context.practitioner_content_quality.evidence_packet.situation)
      .toBe('A practitioner added this specific operating situation for revision.')
    expect(db.writes).toEqual([])
  })

  it('loses a concurrent markerless hydration without overwriting the canonical draft', async () => {
    seed(1)
    delete db.tables.social_content_queue[0].rag_context.practitioner_content_quality
    const originalPostText = db.tables.social_content_queue[0].post_text
    db.race = true

    const result = await prepareCampaignReviewBatch('campaign', { now })

    expect(result.prepared_count).toBe(0)
    expect(db.tables.social_content_queue[0].post_text).toBe(originalPostText)
    expect(db.tables.social_content_queue[0].rag_context.practitioner_content_quality).toBeUndefined()
    expect(db.tables.agent_work_items[0].metadata.channel_lanes).toBeUndefined()
    expect(db.writes).toEqual([])
  })

  it('fails closed without writes when approved practitioner inputs are missing', async () => {
    seed(1)
    delete db.tables.social_content_queue[0].rag_context.practitioner_content_quality
    delete db.tables.social_content_research_packets[0].pattern_packet.practitioner_evidence

    const result = await prepareCampaignReviewBatch('campaign', { now })

    expect(result.prepared_count).toBe(0)
    expect(result.blocked_items).toEqual([expect.objectContaining({
      calendar_item_id: 'calendar-0',
      reason: expect.stringContaining('[practitioner_source_missing]'),
      recovery_action: '/admin/agents/social-insights/work-0?channel=linkedin',
    })])
    expect(db.writes).toEqual([])
  })

  it.each([
    ['redaction receipt', (tables: Record<string, any[]>) => { tables.social_content_research_packets[0].pattern_packet.practitioner_evidence.redaction_receipt.status = 'blocked' }, '[practitioner_redaction_receipt_missing]'],
    ['framework receipt', (tables: Record<string, any[]>) => { delete tables.social_content_research_packets[0].pattern_packet.practitioner_framework }, '[practitioner_framework_incomplete]'],
    ['performance calibration', (tables: Record<string, any[]>) => { tables.social_content_queue = tables.social_content_queue.filter(row => row.id !== 'published-calibration-1') }, '[practitioner_performance_calibration_missing]'],
  ])('does not partially persist markerless content when the approved %s is unavailable', async (_label, mutate, expectedCode) => {
    seed(1)
    delete db.tables.social_content_queue[0].rag_context.practitioner_content_quality
    mutate(db.tables)

    const result = await prepareCampaignReviewBatch('campaign', { now })

    expect(result.prepared_count).toBe(0)
    expect(result.blocked_items[0].reason).toContain(expectedCode)
    expect(result.blocked_items[0].recovery_action).toBe('/admin/agents/social-insights/work-0?channel=linkedin')
    expect(db.tables.social_content_queue[0].rag_context.practitioner_content_quality).toBeUndefined()
    expect(db.writes).toEqual([])
  })

  it('propagates concrete practitioner receipt failures to the Social Content recovery route', async () => {
    seed(1)
    const quality = db.tables.social_content_queue[0].rag_context.practitioner_content_quality
    quality.evidence_packet.redaction_receipt.status = 'blocked'
    quality.framework_application.performance_calibration.status = 'blocked'
    quality.framework_application.performance_calibration.fallback_reason = null
    quality.deterministic_visual.candidate.status = 'draft'

    const result = await prepareCampaignReviewBatch('campaign', { now })

    expect(result.prepared_count).toBe(0)
    expect(result.blocked_items[0]).toMatchObject({
      recovery_action: '/admin/social-content/draft-0?step=copy',
    })
    expect(result.blocked_items[0].reason).toEqual(expect.stringContaining('[redaction_not_passed]'))
    expect(result.blocked_items[0].reason).toEqual(expect.stringContaining('[calibration_trace_missing]'))
    expect(result.blocked_items[0].reason).toEqual(expect.stringContaining('[visual_candidate_not_ready]'))
    expect(db.writes).toEqual([])
  })

  it('keeps overdue eligible items inside the bounded campaign projection', async () => {
    seed(1)
    db.tables.social_content_calendar_items[0].scheduled_for = '2026-09-30T11:00:00Z'
    db.tables.social_content_calendar_items[0].metadata.review_trigger_at = '2026-09-30T11:00:00Z'

    const projected = await getCampaignReviewBacklog('campaign', now)
    const result = await prepareCampaignReviewBatch('campaign', {
      now,
      dueOnly: true,
      calendarItemIds: ['calendar-0'],
    })

    expect(projected.rows).toEqual([expect.objectContaining({ id: 'calendar-0', state: 'eligible' })])
    expect(result.prepared_items).toEqual([expect.objectContaining({ calendar_item_id: 'calendar-0' })])

    seed(1)
    db.tables.social_content_calendar_items[0].scheduled_for = '2026-08-30T11:00:00Z'
    db.tables.social_content_calendar_items[0].metadata.review_trigger_at = '2026-08-30T11:00:00Z'
    expect((await getCampaignReviewBacklog('campaign', now)).rows).toEqual([])
  })

  it('invalidates a prepared packet when its practitioner receipt lineage changes', async () => {
    seed(1)
    await prepareCampaignReviewBatch('campaign', { now })
    db.tables.social_content_queue[0].rag_context.practitioner_content_quality.evidence_packet.redaction_receipt.receipt_id = 'redaction-revised'

    const projection = await getCampaignReviewBacklog('campaign', now)

    expect(projection.ready).toBe(0)
    expect(projection.rows[0]).toMatchObject({
      state: 'blocked',
      reason: 'The prepared packet lacks a current version, trigger, or exact calendar binding. Recheck the source and revise it in the existing review panel.',
    })
  })

})

const reviewNow = new Date('2026-12-14T18:00:00Z')
const slot = '2026-12-15T17:00:00+00:00'
const cycle = { now: reviewNow, scheduled: true, dueOnly: true, preserveSocialContent: true, syncCalendarPreparation: true }
const version = '2026-12-14T12:00:00.123456+00:00'
function carouselFixture(decemberRegression = false) {
  seed(1)
  const calendar = db.tables.social_content_calendar_items[0]
  const item = db.tables.social_content_queue[0]
  const work = db.tables.agent_work_items[0]
  const source = db.tables.social_content_research_packets[0]
  const campaign = decemberRegression ? 'b160eab6-1a5a-478d-954a-ca59a3a10e34' : 'campaign'
  const calendarId = decemberRegression ? 'fc23411f-f756-4ed8-8e5b-40ff26cf144e' : calendar.id
  const itemId = decemberRegression ? '34471e82-2cb4-4e06-b3ec-d48f9739bb0f' : item.id
  const identity = { campaign_id: campaign, calendar_item_id: calendarId }
  const manifest = '6cc68cc04befaeee4e946db98c3610d3152e5cec56dc63fa6f1b00047ba34297'
  const urls = approvedRasterUrls(8)
  const hashes = approvedRasterHashes(8)
  const receipts = ['source', 'voice', 'framework', 'privacy', 'visual', 'challenger'].map((kind, index) => ({
    ...identity, social_content_id: itemId, receipt_kind: kind, receipt_id: 'receipt-' + kind, status: 'approved',
    content_updated_at: version, source_content_updated_at: '2026-12-13T12:00:00Z',
    evidence_ref: 'test/' + kind, evidence_sha256: String(index).repeat(64),
    receipt_payload: { packet_id: source.id, readiness_packet_id: 'review', content_updated_at: version,
      external_execution: false, source_manifest_sha256: manifest,
      ...(kind === 'visual' && { asset_count: 8, carousel_asset_count: 8, asset_sha256s: hashes, carousel_slide_urls: urls }) },
  }))
  db.tables.social_content_platform_submission_receipts = structuredClone(receipts)
  db.tables.social_content_publishes = []
  db.tables.attraction_campaigns[0].id = campaign
  Object.assign(calendar, { id: calendarId, campaign_id: campaign, social_content_id: itemId,
    scheduled_for: slot, updated_at: '2026-12-14T13:00:00Z', channel: 'instagram' })
  Object.assign(calendar.metadata, {
    primary_cta_url: 'https://amadutown.com/accelerated', jit_refresh_status: 'passed_internal_review',
    jit_refresh_packet_sha256: '039488c2ef7fa22f6872617f70060893c49d03ee0936170379a44a2e1f9a18b8',
    jit_refreshed_at: '2026-12-14T10:00:00Z', content_packet_status: 'human_review_ready',
    visual_asset_binding: { kind: 'carousel', source_manifest_sha256: manifest },
    visual_source_manifest_sha256: manifest, visual_human_qa_approved_at: '2026-12-14T11:00:00Z',
    review_checks: { source: 'pass_with_jit_refresh', privacy: 'pass', originality: 'pass' },
    external_execution_enabled: false, provider_generation_enabled: false, upload_enabled: false,
    schedule_enabled: false, publish_enabled: false, outreach_send_enabled: false,
  })
  Object.assign(work.metadata, { ...identity, social_content_id: itemId, channel: 'instagram', scheduled_for: slot,
    external_execution_enabled: false, channel_lanes: { instagram_reels: { status: 'not_started' } } })
  Object.assign(item, { id: itemId, status: 'approved', updated_at: version, platform: 'instagram',
    target_platforms: ['instagram'], voiceover_text: null, content_format: 'carousel', cta_url: calendar.metadata.primary_cta_url,
    carousel_slides: urls.map((_, i) => ({ type: 'principle', headline: 'Intake step ' + (i + 1) })), carousel_slide_urls: urls })
  const context = item.rag_context
  context.content_calibration.experiment_tags.channel = 'instagram'
  context.practitioner_content_quality.deterministic_visual.aspect_ratio = '4:5'
  Object.assign(context, { ...identity, source: 'social_content_calendar_authorization', channel: 'instagram',
    scheduled_for: slot, publish_gate: 'platform_review_gated', platform_submission_gate: { status: 'pending' },
    mobile_decision_review: { ...identity, content_id: itemId, content_updated_at: version,
      packet_id: 'review', source_packet_id: source.id, current_gate: 'platform_submission',
      next_gate: 'final_platform_submission_readiness', external_execution: false,
      source_manifest_sha256: manifest, asset_sha256s: hashes,
      receipts: Object.fromEntries(receipts.map(row => [row.receipt_kind, row])) } })
  source.actor_metadata.source_freshness_receipt.expires_at = '2026-12-16T00:00:00Z'
  if (decemberRegression) {
    context.scheduled_for = '2026-11-20T23:00:00Z'
    context.platform_submission_gate.prior_gate = { status: 'uncertain' }
    db.tables.social_content_publishes.push({ content_id: itemId, status: 'skipped', error_message: 'Cancelled' })
    delete source.actor_metadata.source_freshness_receipt
  }
  return { calendar, item, work, source, context, campaign, receipts: db.tables.social_content_platform_submission_receipts }
}

describe('standard Instagram carousel recurring review', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(reviewNow)
    vi.stubEnv('CRON_SECRET', 'synthetic-cron')
    vi.stubEnv('SOCIAL_CALENDAR_PREPARATION_NOTIFICATIONS_ENABLED', 'true')
    vi.mocked(runAgentSlackNotificationSweep).mockClear()
  })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.restoreAllMocks() })
  const sweep = async (query = '') => {
    const response = await dueGate(new Request('http://localhost/api/cron/social-content-calendar-due-gates' + query,
      { headers: { authorization: 'Bearer synthetic-cron' } }) as never)
    expect(response.status).toBe(200)
    return response.json()
  }
  it('reviews the exact approved carousel once, without generating Reels, editing the queue or rebinding evidence', async () => {
    const { calendar, item, work, receipts } = carouselFixture()
    const originals = structuredClone({ item, receipts })
    const draftBuilder = vi.spyOn(intelligence, 'buildLinkedInYoutubeReviewDrafts')
    expect(await prepareCampaignReviewBatch('campaign', { ...cycle, dryRun: true })).toMatchObject({ would_prepare_count: 1, prepared_count: 0 })
    expect(db.writes).toEqual([])
    const result = await prepareCampaignReviewBatch('campaign', cycle)
    expect(result.rows[0]).toMatchObject({ state: 'ready', reason: '' })
    expect(result.prepared_count).toBe(1)
    expect(result.calendar_receipts).toEqual([expect.objectContaining({ state: 'ready', evidence_version: result.rows[0].lineage })])
    expect(calendar.metadata.publish_preparation).toMatchObject({ status: 'ready', content_updated_at: version,
      scheduled_for: slot, trigger_at: '2026-12-09T17:00:00.000Z', source_expires_at: '2026-12-16T00:00:00.000Z',
      content_version: result.rows[0].content_version, review_path: '/admin/social-content/draft-0?step=copy' })
    expect(work.metadata.channel_lanes.instagram_reels).toEqual({ status: 'not_started' })
    expect(work.metadata.channel_lanes.instagram.draft_packet).toMatchObject({
      channel: 'instagram', approval_status: 'in_review', enrichment_receipt: { status: 'passed' },
      shared_source: { content_updated_at: version, evidence_ids: ['evidence'], scheduled_for: slot },
      fields: { content_format: 'carousel', post_text: item.post_text, carousel_slide_urls: item.carousel_slide_urls,
        practitioner_quality_receipt: { status: 'passed' } }, side_effects: { publish: false, schedule: false, approve: false },
    })
    receipts.reverse()
    expect(await prepareCampaignReviewBatch('campaign', cycle)).toMatchObject({ ready: 1, prepared_count: 0, calendar_receipts: [] })
    receipts.reverse()
    expect({ item, receipts }).toEqual(originals)
    expect(db.writes.map(w => w.table)).toEqual(['agent_work_items', 'agent_work_items', 'social_content_calendar_items'])
    expect(draftBuilder).not.toHaveBeenCalled()
  })
  it.each(['', '?mode=review_backlog&campaign_id=campaign'])('uses the existing due gate once and detects date drift %s', async query => {
    const { calendar, item } = carouselFixture()
    item.status = 'draft'
    await sweep(query ? query + '&dry_run=1' : '?dry_run=1')
    expect(db.writes).toHaveLength(0)
    expect(runAgentSlackNotificationSweep).not.toHaveBeenCalled()
    await sweep(query)
    expect(calendar.metadata.publish_preparation.status).toBe('ready')
    await sweep(query)
    expect(db.writes).toHaveLength(3)
    expect(runAgentSlackNotificationSweep).not.toHaveBeenCalled()
    calendar.scheduled_for = '2026-12-15T18:00:00Z'
    vi.setSystemTime(reviewNow.getTime() + 1000)
    await sweep(query)
    expect(calendar.metadata.publish_preparation.status).toBe('blocked')
    expect(item.rag_context.scheduled_for).toBe(slot)
    expect(db.writes).toHaveLength(4)
    expect(runAgentSlackNotificationSweep).not.toHaveBeenCalled()
  })
  it('keeps the approved December 15 cancellation blocked in projection, hourly and scheduled preparation', async () => {
    const { campaign, item, calendar, receipts } = carouselFixture(true)
    const originals = structuredClone({ item, receipts })
    const projection = await getCampaignReviewBacklog(campaign, reviewNow)
    expect(projection.rows[0]).toMatchObject({ state: 'blocked', reason: expect.stringMatching(/prior Instagram/) })
    expect(await sweep()).toMatchObject({ preparation_blocked_count: 1, preparation_count: 0 })
    expect(await sweep('?mode=review_backlog&campaign_id=' + campaign)).toMatchObject({ prepared_count: 0, calendar_receipts: [] })
    await sweep()
    expect(calendar.scheduled_for).toBe(slot)
    expect(calendar.metadata.publish_preparation).toMatchObject({ status: 'blocked', retry_count: 0 })
    expect(db.writes.map(w => w.table)).toEqual(['social_content_calendar_items'])
    expect(runAgentSlackNotificationSweep).not.toHaveBeenCalled()
    expect({ item, receipts }).toEqual(originals)
  })
  it('allows one recheck when missing immutable evidence arrives and loses a concurrent claim safely', async () => {
    const { calendar, receipts } = carouselFixture()
    const missing = receipts.pop()
    await prepareCampaignReviewBatch('campaign', cycle)
    expect(calendar.metadata.publish_preparation).toMatchObject({ status: 'blocked', retry_count: 0 })
    receipts.push(missing)
    vi.setSystemTime(reviewNow.getTime() + 1000)
    const next = { ...cycle, now: new Date() }
    db.race = true
    expect((await prepareCampaignReviewBatch('campaign', next)).prepared_count).toBe(0)
    expect(db.writes).toHaveLength(1)
    expect((await prepareCampaignReviewBatch('campaign', next)).prepared_count).toBe(1)
    expect(calendar.metadata.publish_preparation).toMatchObject({ status: 'ready', retry_count: 1 })
    expect((await prepareCampaignReviewBatch('campaign', next)).calendar_receipts).toEqual([])
    expect(db.writes).toHaveLength(4)
  })
  it('preserves existing Instagram review metadata during an unrelated channel preparation', async () => {
    seed(1)
    const work = db.tables.agent_work_items[0]
    const lane = { status: 'in_review', draft_packet: { channel: 'instagram', fields: { content_format: 'carousel' } } }
    work.metadata.channel_lanes = { instagram: structuredClone(lane) }
    expect((await prepareCampaignReviewBatch('campaign', { now })).prepared_count).toBe(1)
    expect(work.metadata.channel_lanes.instagram).toEqual(lane)
  })
  type Fixture = ReturnType<typeof carouselFixture>
  const failures: Array<[string, (f: Fixture) => void]> = [
    ['prior skipped publication', f => { db.tables.social_content_publishes.push({ content_id: f.item.id, status: 'skipped' }) }],
    ['prior uncertain gate', f => { f.context.platform_submission_gate.prior_gate = { status: 'uncertain' } }],
    ['prior claim', f => { f.context.platform_submission_gate.release_id = 'old' }],
    ['active approval', f => { f.context.platform_submission_gate.status = 'approved' }],
    ['scheduled queue', f => { f.item.scheduled_for = slot }],
    ['stale queue time', f => { f.context.scheduled_for = '2026-11-20T23:00:00Z' }],
    ['work date drift', f => { f.work.metadata.scheduled_for = '2026-12-15T17:00:00.000001Z' }],
    ['future calendar version', f => { f.calendar.updated_at = slot }],
    ['elapsed slot', f => { f.calendar.scheduled_for = f.context.scheduled_for = f.work.metadata.scheduled_for = reviewNow.toISOString() }],
    ['JIT older than 48h at slot', f => { f.calendar.metadata.jit_refreshed_at = '2026-12-13T16:59:59Z' }],
    ['missing linked research', f => { db.tables.social_content_research_packets = [] }],
    ['unrelated fresh research', f => { f.source.id = 'other'; f.work.metadata.research_packet_ids = ['other'] }],
    ['stale freshness version', f => { f.source.updated_at = '2026-12-12T12:00:00Z' }],
    ['expiry exactly at slot', f => { f.source.actor_metadata.source_freshness_receipt.expires_at = slot }],
    ['undated source', f => { delete f.source.actor_metadata.source_freshness_receipt }],
    ['unscored outlier', f => { delete f.source.outlier_score }],
    ['privacy gap', f => { delete f.source.privacy_notes }],
    ['unresolved redaction', f => { f.context.practitioner_content_quality.evidence_packet.redaction_receipt.status = 'pending' }],
    ['missing practitioner record', f => { delete f.context.practitioner_content_quality }],
    ['internal slide instructions', f => { f.item.carousel_slides[0].headline = 'System prompt: revise this text' }],
    ['duplicate receipt', f => { f.receipts[2].receipt_id = f.receipts[0].receipt_id }],
    ['missing receipt', f => { f.receipts.pop() }],
    ['conflicting packet identity', f => { f.context.mobile_decision_review.receipts.privacy.social_content_id = 'other' }],
    ['wrong owner', f => { f.receipts[2].calendar_item_id = 'other' }],
    ['receipt microsecond drift', f => { f.receipts[0].content_updated_at = version.replace('456', '457') }],
    ['receipt payload mismatch', f => { f.receipts[1].receipt_payload.external_execution = true }],
    ['wrong manifest', f => { f.calendar.metadata.visual_source_manifest_sha256 = 'b'.repeat(64) }],
    ['reordered assets', f => { f.item.carousel_slide_urls = [...f.item.carousel_slide_urls].reverse() }],
    ['reordered hashes', f => { f.context.mobile_decision_review.asset_sha256s = [...approvedRasterHashes(8)].reverse() }],
    ['external execution', f => { f.calendar.metadata.schedule_enabled = true }],
    ['wrong channel', f => { f.item.target_platforms = ['instagram_reels'] }],
    ['non-carousel', f => { f.item.content_format = 'single_image' }],
  ]
  it.each(failures)('blocks %s without retrying or writing queue or evidence', async (_label, change) => {
    const f = carouselFixture()
    change(f)
    const result = await prepareCampaignReviewBatch('campaign', cycle)
    expect(result.prepared_count).toBe(0)
    expect(f.calendar.metadata.publish_preparation).toMatchObject({ status: 'blocked', retry_count: 0 })
    expect((await prepareCampaignReviewBatch('campaign', cycle)).calendar_receipts).toEqual([])
    expect(db.writes.map(w => w.table)).toEqual(['social_content_calendar_items'])
  })
})
