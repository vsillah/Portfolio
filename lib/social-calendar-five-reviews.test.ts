// @vitest-environment node
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  buildCalendarCreativeBinding, REVIEW_SEQUENCE, REVIEW_VERSION, sha256, validateCalendarReviews,
  type ReviewRow, type CalendarReviewPacket,
} from './social-calendar-five-reviews'
import { calendarReviewBlocker, campaignCalendarReviews, workReviewAllowed } from './social-calendar-review-gate'
import { SOCIAL_CONTENT_CALENDAR_CHANNELS } from './social-content-calendar'

const double = vi.hoisted(() => ({
  from: vi.fn(), rpc: vi.fn(), work: vi.fn(), update: vi.fn(), list: vi.fn(),
}))
// Isolate the existing formal review and release controls. Full production
// signatures and database reads are exercised in social-calendar-production.test.ts.
vi.mock('@/lib/social-calendar-production', () => ({ verifyCalendarProduction: async () => null }))
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: { from: double.from, rpc: double.rpc } }))
vi.mock('@/lib/auth-server', () => ({ verifyAdmin: async () => ({ user: { id: 'operator' } }), isAuthError: () => false }))
vi.mock('@/lib/agent-work-items', () => ({
  getAgentWorkItem: double.work, updateAgentWorkItemMetadata: double.update, listAgentWorkItems: double.list,
}))
vi.mock('@/lib/agent-mission-control', () => ({ buildAgentMissionControlSnapshot: vi.fn() }))
vi.mock('@/lib/agent-run', () => ({ recordAgentEvent: vi.fn(), startAgentRun: vi.fn(), endAgentRun: vi.fn() }))
import { supabaseAdmin } from './supabase'
import { POST as prepare } from '@/app/api/admin/social-content/[id]/prepare-copy-review/route'
import { POST as decide } from '@/app/api/admin/social-content/[id]/decision/route'
import { POST as handoff } from '@/app/api/admin/social-content/[id]/linkedin-handoff-review/route'
import { POST as prepareDrafts } from '@/app/api/admin/agents/work-items/[id]/social-channels/prepare-review-drafts/route'
import { PATCH as approveAll } from '@/app/api/admin/agents/work-items/[id]/social-channels/approve-all/route'
import { PATCH as approveChannel } from '@/app/api/admin/agents/work-items/[id]/social-channels/[channel]/route'
import { seedAgentifiedXApprovedDrafts } from './agentified-x-approved-drafts'
import { buildAgentSlackNotificationPayload } from './agent-slack-notifications'

const now = new Date('2026-10-01T12:00:00Z')
const version = '2026-10-01T10:00:00.000123Z'
const id = randomUUID(), calendarId = randomUUID(), workId = randomUUID()
const work = { id: workId, source_type: 'social_topic_trigger', status: 'ready_for_review', metadata: {} }
const proof = { source_commit: '1'.repeat(40), source_manifest_sha256: sha256('source'), media_sha256s: [sha256('image')],
  alt_texts: ['Synthetic example'], review_mp4_sha256: sha256('walkthrough') }
let calendar: ReviewRow, queue: ReviewRow, packet: CalendarReviewPacket, tables: Record<string, ReviewRow[]>

function registered() {
  const { binding, reviews } = packet
  return reviews.map((review, index) => ({
    version: packet.version, calendar_item_id: calendar.id, social_content_id: queue.id,
    content_updated_at: binding.content_updated_at, position: index + 1, review, binding,
  }))
}
function request(body: ReviewRow = {}) {
  return new NextRequest('http://localhost/', { method: 'POST', body: JSON.stringify(body) })
}
function publishPacket() {
  const updated = '2026-10-01T11:07:00.000321Z'
  const mobile = {
    version: 'social-content-decision-review/v1', approval_id: randomUUID(), run_id: randomUUID(), work_item_id: workId,
    content_id: id, content_updated_at: updated, current_gate: 'copy_review', next_gate: 'visual_review',
    source_content_updated_at: version, candidate_projection: { headline: 'Synthetic' },
    receipts: Object.fromEntries(['source','voice','framework','privacy','visual','challenger'].map(name =>
      [name, { status: 'approved', content_updated_at: updated, receipt_id: randomUUID() }])),
  }
  queue.updated_at = updated
  queue.rag_context = { mobile_decision_review: mobile }
  const metadata = { review_packet: structuredClone(mobile), external_execution: false }
  tables.agent_approvals = [{ id: mobile.approval_id, run_id: mobile.run_id, approval_type: 'social_content_internal_review', status: 'pending', metadata }]
  tables.agent_work_items = [{ id: workId, status: 'ready_for_review', source_type: 'social_content_internal_review',
    active_run_id: mobile.run_id, approval_id: mobile.approval_id, source_id: id, metadata }]
  return mobile
}

beforeEach(() => {
  vi.resetAllMocks()
  calendar = { id: calendarId, social_content_id: id, authorization_status: 'authorized', due_status: 'planned',
    channel: 'linkedin', scheduled_for: '2026-10-07T12:00:00Z', metadata: {}, campaign_id: null }
  queue = { id, updated_at: version, platform: 'linkedin', target_platforms: ['linkedin'], status: 'draft',
    content_format: 'single_image', post_text: 'Synthetic copy.', image_url: 'https://example.test/image.png', rag_context: {} }
  const binding = buildCalendarCreativeBinding(calendar, queue, proof)
  packet = { version: REVIEW_VERSION, binding, reviews: REVIEW_SEQUENCE.map((agent_key, i) => ({
    agent_key, run_id: randomUUID(), decision: 'passed', completed_at: '2026-10-01T11:0' + i + ':00Z',
    creative_sha256: binding.creative_sha256, predecessor_sha256: i ? sha256(String(i - 1)) : null, result_sha256: sha256(String(i)),
  })) }
  tables = { social_content_calendar_items: [calendar], social_content_queue: [queue],
    social_calendar_review_results: registered(), social_content_publishes: [] }
  double.from.mockImplementation((table: string) => {
    const data = tables[table]
    const response = { data, error: data ? null : { message: 'not readable' } }
    const query = {
      select: () => query, contains: () => query, in: () => query, eq: () => query, or: vi.fn(() => query), limit: () => query,
      not: () => query, gte: () => query, lte: () => query, order: () => query,
      single: async () => ({ ...response, data: data?.[0] }), maybeSingle: async () => ({ ...response, data: data?.[0] }),
      then: (resolve: (result: typeof response) => void) => resolve(response),
    }
    return query
  })
  double.work.mockResolvedValue(work)
  double.list.mockResolvedValue([work])
})

describe('five distinct, ordered results', () => {
  it.each(SOCIAL_CONTENT_CALENDAR_CHANNELS)('binds the current %s creative', channel => {
    const platform = channel === 'instagram_reels' ? 'instagram' : ['youtube_shorts','thumbnail'].includes(channel) ? 'youtube' : channel
    calendar.channel = channel
    Object.assign(queue, { platform, target_platforms: [platform] })
    packet.binding = buildCalendarCreativeBinding(calendar, queue, proof)
    for (const result of packet.reviews) result.creative_sha256 = packet.binding.creative_sha256
    expect(validateCalendarReviews(calendar, queue, packet, now)).toBeNull()
  })
  it('rejects incomplete, static, mismatched, rejected, stale, reordered, duplicate and future evidence', () => {
    const [first, second, ...rest] = packet.reviews
    for (const reviews of [REVIEW_SEQUENCE, [], [first, ...rest], [second, first, ...rest], [...packet.reviews, first],
      ...[{ agent_key: first.agent_key }, { decision: 'rejected' }, { predecessor_sha256: null }, { run_id: first.run_id },
        { result_sha256: first.result_sha256 }, { completed_at: first.completed_at }, { creative_sha256: sha256('changed') },
        { completed_at: '2026-10-02T12:00:00Z' }, { run_id: 'Amina' }].map(diff => [first, { ...second, ...diff }, ...rest]),
      [{ ...first, completed_at: '2026-10-01T10:00:00.000122Z' }, second, ...rest]]) {
      expect(validateCalendarReviews(calendar, queue, { ...packet, reviews }, now)).toBeTruthy()
    }
  })
  it('checks actual persisted copy, ordered media, alt, source, version, cancellation and reconciliation', () => {
    const urls = ['https://example.test/1', 'https://example.test/2']
    Object.assign(queue, { content_format: 'carousel', carousel_slide_urls: urls,
      carousel_slides: [{ alt_text: 'First' }, { alt_text: 'Second' }] })
    packet.binding = buildCalendarCreativeBinding(calendar, queue, { ...proof, alt_texts: ['First', 'Second'], media_sha256s: [sha256('1'), sha256('2')] })
    for (const result of packet.reviews) result.creative_sha256 = packet.binding.creative_sha256
    expect(validateCalendarReviews(calendar, queue, packet, now)).toBeNull()
    for (const diff of [{ post_text: 'edited' }, { updated_at: version.replace('123', '124') },
      { carousel_slide_urls: [...urls].reverse() }, { carousel_slides: [{ alt_text: 'Other' }] }, { cta_url: 'changed' },
      { rag_context: { platform_submission_gate: { prior_gate: { status: 'uncertain' } } } }]) {
      expect(validateCalendarReviews(calendar, { ...queue, ...diff }, packet, now)).toBeTruthy()
    }
    for (const diff of [{ id: randomUUID() }, { due_status: 'cancelled' }, { channel: 'facebook' },
      { metadata: { superseded_at: version } }, { scheduled_for: version }, { authorization_status: 'pending' }]) {
      expect(validateCalendarReviews({ ...calendar, ...diff }, queue, packet, now)).toBeTruthy()
    }
    for (const key of ['media_sha256s','alt_texts','review_mp4_sha256','source_commit','source_manifest_sha256']) {
      expect(validateCalendarReviews(calendar, queue, { ...packet, binding: { ...packet.binding, [key]: sha256('other') } }, now)).toBeTruthy()
    }
  })
})

describe('server-owned calendar gate', () => {
  it('loads fresh and reused evidence without trusting queue flags, including both legacy links', async () => {
    for (const metadata of [{ social_content_id: id }, { platform_draft_handoff: { social_content_id: id } }]) {
      calendar.social_content_id = null
      calendar.metadata = metadata
      expect(await calendarReviewBlocker(supabaseAdmin, id)).toBeNull()
      expect((await campaignCalendarReviews(supabaseAdmin, [queue], now)).get(calendarId)?.blocker).toBeNull()
    }
    tables.social_content_publishes.push({ content_id: id, status: 'pending', platform: 'linkedin' })
    expect(await calendarReviewBlocker(supabaseAdmin, id)).toBeNull()
    tables.social_content_publishes[0].error_message = 'cancelled'
    expect(await calendarReviewBlocker(supabaseAdmin, id)).toContain('Resolve prior')
    tables.social_content_publishes = []
    tables.social_content_calendar_items.push({ ...calendar, id: randomUUID() })
    expect(await calendarReviewBlocker(supabaseAdmin, id)).toContain('ambiguous')
    tables.social_content_calendar_items = []
    expect(await calendarReviewBlocker(supabaseAdmin, id)).toBeNull()
    queue.rag_context = { calendar_item_id: calendarId }
    expect(await calendarReviewBlocker(supabaseAdmin, id)).toContain('missing')
  })
  it('stops copy preparation, direct approvals and LinkedIn handoffs before the RPC when evidence is absent', async () => {
    delete tables.social_calendar_review_results
    queue.rag_context = { pass_to_human: true, five_reviews: packet, challenger_status: 'passed' }
    expect((await prepare(request({ reviews: packet }), { params: { id } })).status).toBe(409)
    const body = { decision: 'approve', work_item_id: workId, privacy_receipt_id: randomUUID(), handoff_created_at: version }
    expect((await handoff(request(body), { params: { id } })).status).toBe(409)
    publishPacket()
    expect((await decide(request(body), { params: { id } })).status).toBe(409)
    expect(double.rpc).not.toHaveBeenCalled()
    double.rpc.mockResolvedValue({ data: {}, error: null })
    expect((await handoff(request({ ...body, decision: 'request_revision', note: 'Revise' }), { params: { id } })).status).toBe(200)
  })
  it('accepts only an exact RPC-proven prepare transition before a decision and rejects edits', async () => {
    double.rpc.mockResolvedValueOnce({ data: { work_item_id: workId, current_gate: 'copy_review', external_execution: false } })
    expect((await prepare(request(), { params: { id } })).status).toBe(200)
    const mobile = publishPacket()
    double.rpc.mockResolvedValue({ data: { id: randomUUID(), decision: 'approve', external_execution: false } })
    expect((await decide(request({ decision: 'approve', work_item_id: workId }), { params: { id } })).status).toBe(200)
    expect(double.rpc).toHaveBeenCalledTimes(2)
    queue.post_text = 'Changed'
    expect(await calendarReviewBlocker(supabaseAdmin, id)).toBeTruthy()
    queue.post_text = 'Synthetic copy.'
    mobile.approval_id = randomUUID()
    expect(await calendarReviewBlocker(supabaseAdmin, id)).toBeTruthy()
  })
  it.each(['privacy', 'platform_submission'])('requires the exact input version and trusted work for %s', async gate => {
    const stage = { ...publishPacket(), current_gate: gate, prepared_from_content_updated_at: version, source_content_updated_at: '2026-09-01T10:00:00Z' }
    queue.rag_context = { mobile_decision_review: stage }
    const data = { review_packet: structuredClone(stage), external_execution: false }
    tables.agent_work_items[0].metadata = data
    tables.agent_approvals[0].metadata = data
    expect(await calendarReviewBlocker(supabaseAdmin, id)).toBeNull()
    tables.agent_work_items[0].active_run_id = randomUUID()
    expect(await calendarReviewBlocker(supabaseAdmin, id)).toBeTruthy()
    tables.agent_work_items[0].active_run_id = stage.run_id
    stage.prepared_from_content_updated_at = version.replace('123','124')
    expect(await calendarReviewBlocker(supabaseAdmin, id)).toBeTruthy()
  })
  it('blocks the static X calendar seed before any writes or publication entries', async () => {
    calendar.metadata = { agentified_asset_id: 'AGT-X-01' }
    await expect(seedAgentifiedXApprovedDrafts({ admin: supabaseAdmin, reviewedByUserId: 'synthetic' })).rejects.toThrow('five independent reviews')
    expect(double.rpc).not.toHaveBeenCalled()
    expect(tables.social_content_publishes).toEqual([])
  })
  it('finds the inverse topic trigger and suppresses unreviewed Slack and bulk or direct review actions', async () => {
    calendar.agent_work_item_id = workId
    calendar.metadata = { source_work_item_id: workId, work_item_id: workId }
    tables.social_calendar_review_results = []
    expect(await workReviewAllowed(supabaseAdmin, work)).toBe(false)
    expect(double.from.mock.results[0].value.or).toHaveBeenCalledWith(expect.stringContaining('metadata->>source_work_item_id.eq.' + workId))
    const params = { id: workId, channel: 'linkedin' }
    expect((await prepareDrafts(request(), { params })).status).toBe(409)
    expect((await approveAll(request(), { params })).status).toBe(409)
    expect((await approveChannel(request({ status: 'approved' }), { params })).status).toBe(409)
    expect((await buildAgentSlackNotificationPayload({ kind: 'review_ready' })).itemCount).toBe(0)
    expect((await buildAgentSlackNotificationPayload({ kind: 'social_calendar_approval_due' })).itemCount).toBe(0)
    expect(double.update).not.toHaveBeenCalled()
    expect(double.rpc).not.toHaveBeenCalled()
  })
})
