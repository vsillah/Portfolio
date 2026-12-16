import { readFile } from 'node:fs/promises'
import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ACCELERATED_ACTIVATION_ITEMS, ACCELERATED_ACTIVATION_SCOPE, ACCELERATED_CAMPAIGN_ID,
  acceleratedCopyHash, approvedMediaBinding, approvedRasterHashes, approvedRasterUrls,
  hasApprovedAcceleratedVisualLifecycleEvidence,
} from '@/lib/accelerated-campaign-activation'
import { ACCELERATED_INSTAGRAM_ID as id, INSTAGRAM_CALENDAR_SCOPE, readInstagramEvidence } from '@/lib/accelerated-instagram-calendar'
import { preparationDeadline } from '@/lib/social-calendar-preparation-deadline'
import { releaseStore } from '@/lib/social-release-safety.test-fixtures'
import { publishSocialContentItem } from '@/lib/social-content-publisher'
import { GET, POST } from './route'

const mocks = vi.hoisted(() => ({ from: vi.fn(), provider: vi.fn() }))
const calendarGuard = vi.hoisted(() => vi.fn(async (): Promise<Response | null> => null))
vi.mock('@/lib/social-calendar-review-gate', () => ({
  calendarReviewConflict: calendarGuard, calendarReviewBlocker: async () => null,
}))
vi.mock('@/lib/auth-server', () => ({ verifyAdmin: async () => ({ user: { id: 'test-admin' } }), isAuthError: () => false }))
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: { from: mocks.from } }))
vi.mock('@/lib/publishing/instagram', () => ({ publishToInstagram: mocks.provider }))
vi.mock('@/lib/publishing/linkedin', () => ({ publishToLinkedIn: mocks.provider }))
vi.mock('@/lib/publishing/facebook', () => ({ publishToFacebook: mocks.provider }))
vi.mock('@/lib/publishing/youtube', () => ({ publishToYouTube: mocks.provider }))
vi.mock('@/lib/publishing/x', () => ({ publishToX: mocks.provider }))
vi.mock('@/lib/publishing/tiktok', () => ({ publishToTikTok: mocks.provider }))
vi.mock('@/lib/social-content-calendar-linkage', () => ({ syncCampaignCalendarForSocialContent: vi.fn() }))

const expected = ACCELERATED_ACTIVATION_ITEMS[id]
const originalHash = expected.copyHash
const manifest = '6cc68cc04befaeee4e946db98c3610d3152e5cec56dc63fa6f1b00047ba34297'
const jit = '039488c2ef7fa22f6872617f70060893c49d03ee0936170379a44a2e1f9a18b8'
const version = '2027-02-08T11:00:00.123456+00:00'
const calendarVersion = '2027-02-08T11:01:00.123456+00:00'
const scheduled = '2027-02-09T07:00:00+00:00'
const url = `http://localhost/api/admin/social-content/${id}/accelerated-activation`
const params = { params: { id } }
const get = async () => (await GET(new NextRequest(url), params)).json()
const post = (body: unknown) => POST(new NextRequest(url, { method: 'POST', body: JSON.stringify(body) }), params)
const dispatch = () => publishSocialContentItem({ admin: { from: mocks.from }, id })

function fixture(instant = scheduled) {
  const identity = { calendar_item_id: expected.calendarId, campaign_id: ACCELERATED_CAMPAIGN_ID }
  const receipts = ['source', 'voice', 'framework', 'privacy', 'visual', 'challenger'].map((kind, index) => ({
    ...identity, social_content_id: id, receipt_kind: kind, receipt_id: 'review-' + kind, status: 'approved',
    content_updated_at: version, source_content_updated_at: '2027-02-07T11:00:00Z',
    evidence_ref: 'test/' + kind, evidence_sha256: String(index).repeat(64),
    receipt_payload: { packet_id: 'source', readiness_packet_id: 'replacement', content_updated_at: version,
      external_execution: false, source_manifest_sha256: manifest,
      ...(kind === 'visual' && { asset_count: 8, carousel_asset_count: 8, asset_sha256s: approvedRasterHashes(8) }) },
  }))
  const packet = { ...identity, content_id: id, content_updated_at: version, packet_id: 'replacement',
    source_packet_id: 'source', current_gate: 'platform_submission', next_gate: 'final_platform_submission_readiness',
    external_execution: false, source_manifest_sha256: manifest, asset_sha256s: approvedRasterHashes(8),
    receipts: Object.fromEntries(receipts.map(row => [row.receipt_kind, row])) }
  const store = releaseStore({
    id, status: 'draft', platform: 'instagram', target_platforms: ['instagram'], updated_at: version, scheduled_for: null,
    post_text: 'Synthetic teaching copy for the carousel.', cta_url: 'https://amadutown.com/accelerated', hashtags: [],
    content_format: 'carousel', carousel_slides: Array.from({ length: 8 }, (_, index) => ({ index })), ...approvedMediaBinding(8),
    rag_context: { ...identity, channel: 'instagram', source: 'social_content_calendar_authorization', scheduled_for: instant,
      external_execution_enabled: false, publish_gate: 'platform_review_gated', mobile_decision_review: packet,
      platform_submission_gate: { status: 'pending' } },
  })
  // Only the synthetic copy gets a test hash. The real copy hash function and all raster digests stay intact.
  Object.assign(expected, { copyHash: acceleratedCopyHash(store.item()) })
  const calendar: Record<string, any> = {
    id: expected.calendarId, social_content_id: id, campaign_id: ACCELERATED_CAMPAIGN_ID, channel: 'instagram',
    authorization_status: 'authorized', due_status: 'planned', updated_at: calendarVersion, scheduled_for: instant,
    metadata: {
      primary_cta_url: store.item().cta_url, jit_refresh_status: 'passed_internal_review', jit_refresh_packet_sha256: jit,
      jit_refreshed_at: '2027-02-08T10:00:00Z', content_packet_status: 'human_review_ready',
      visual_asset_binding: { kind: 'carousel', source_manifest_sha256: manifest,
        primary_asset: 'artifacts/social-content/accelerated-campaign-visuals-2026-11-16/review-assets/carousel-faster-output/' },
      visual_source_manifest_sha256: manifest, visual_human_qa_approved_at: '2027-02-08T10:30:00Z',
      review_checks: { source: 'pass_with_jit_refresh', privacy: 'pass', originality: 'pass' },
      external_execution_enabled: false, provider_generation_enabled: false, upload_enabled: false,
      schedule_enabled: false, publish_enabled: false, outreach_send_enabled: false,
      publish_preparation: { status: 'ready', social_content_id: id, scheduled_for: instant,
        prepared_at: '2027-02-08T11:00:00Z', trigger_at: preparationDeadline({ scheduled_for: instant }),
        content_version: 'a'.repeat(64), source_lineage: 'b'.repeat(64), evidence_version: 'b'.repeat(64),
        source_freshness_status: 'fresh', source_expires_at: '2027-02-11T00:00:00Z' },
    },
  }
  const tables = store.tables
  tables.social_content_calendar_items = [calendar]
  tables.social_content_platform_submission_receipts = receipts
  tables.social_content_publishes = []
  tables.social_content_config = [{ platform: 'instagram', is_active: true,
    credentials: { access_token: 'synthetic', ig_user_id: 'test-account', scope: 'instagram_content_publish' },
    settings: { instagram_username: 'amadutown', instagram_content_publish_permission: true,
      instagram_account_type: 'business', meta_page_linked: true, campaign_zero_fee_verified: true, campaign_zero_fee_cap_usd: 0 } }]
  const insert = vi.fn((value: Record<string, unknown>) => {
    if (tables.social_content_publishes.length) throw new Error('Unexpected duplicate insert')
    const row = { ...value, id: 'fresh-pending', updated_at: new Date().toISOString() }
    tables.social_content_publishes.push(row)
    return { select: () => ({ single: async () => ({ data: structuredClone(row), error: null }) }) }
  })
  mocks.from.mockImplementation((table: string) => {
    const query = store.admin.from(table)
    if (table === 'social_content_publishes') query.insert = insert
    if (table === 'social_content_queue') {
      // The shared in-memory store uses a fixed trigger epoch. Use this scenario's clock instead.
      const update = query.update, execute = query.maybeSingle
      query.update = (patch: Record<string, unknown>) => {
        query.maybeSingle = async () => {
          const saved = await execute()
          if (saved.data) saved.data.updated_at = store.item().updated_at = new Date().toISOString()
          return saved
        }
        return update(patch)
      }
    }
    return query
  })
  return { ...store, calendar, receipts: tables.social_content_platform_submission_receipts, get packet() { return store.item().rag_context.mobile_decision_review }, insert }
}

async function approval() {
  const view = await get()
  expect(view).toMatchObject({ ready: true, blockers: [], scope: INSTAGRAM_CALENDAR_SCOPE,
    calendarUpdatedAt: calendarVersion, contentUpdatedAt: version, preparationVersion: 'a'.repeat(64) })
  return { scope: view.scope, content_id: id, campaign_id: view.campaignId, calendar_item_id: view.calendarId,
    channel: view.channel, scheduled_for: view.scheduledFor, approve_scheduled_publication: true,
    expected_calendar_updated_at: view.calendarUpdatedAt, expected_updated_at: view.contentUpdatedAt,
    expected_preparation_version: view.preparationVersion, expected_evidence_sha256: view.evidenceSha256, copy_sha256: view.copyHash }
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2027-02-08T12:00:00Z'))
  vi.stubEnv('ACCELERATED_THREE_RECORD_ACTIVATION_ENABLED', 'true')
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (!approvedRasterUrls(8).includes(url)) throw new Error('Unexpected network boundary')
    return new Response(await readFile('public' + new URL(url).pathname), { headers: { 'content-type': 'image/png' } })
  }))
})
afterEach(() => {
  Object.assign(expected, { copyHash: originalHash })
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.useRealTimers()
})

describe('Instagram calendar release', () => {
  it.each([scheduled, '2027-02-09T12:30:00-05:00'])('requires a fresh decision and dispatches only once at %s', async instant => {
    const store = fixture(instant)
    const before = structuredClone(store.receipts)
    const body = await approval()
    expect(body.scheduled_for).toBe(new Date(instant).toISOString())
    expect(store.insert).not.toHaveBeenCalled()
    expect(store.writes).toHaveLength(0)
    expect((await post(body)).status).toBe(200)
    expect(store.item()).toMatchObject({ status: 'scheduled', scheduled_for: body.scheduled_for, ...approvedMediaBinding(8) })
    const evidence = await readInstagramEvidence(store.admin, store.item())
    expect(hasApprovedAcceleratedVisualLifecycleEvidence(store.item(), evidence!.config, undefined, evidence!)).toBe(true)
    expect((await post(body)).status).toBe(409)
    expect(store.insert).toHaveBeenCalledTimes(1)
    store.item().scheduled_for = new Date(instant).toISOString().replace('.000Z', '+00:00')
    vi.setSystemTime(Date.parse(instant) - 1)
    expect((await dispatch()).body.error).toMatch(/not due/)
    expect(mocks.provider).not.toHaveBeenCalled()
    vi.setSystemTime(Date.parse(instant))
    mocks.provider.mockImplementation(async () => {
      Object.assign(store.publish(), { status: 'published', platform_post_id: 'synthetic-post' })
      return { success: true }
    })
    expect((await dispatch()).body).toMatchObject({ published: true })
    expect((await dispatch()).status).toBe(409)
    expect(mocks.provider).toHaveBeenCalledTimes(1)
    expect(store.receipts).toEqual(before)
    expect(fetch).toHaveBeenCalledTimes(16)
  })
})

type Fixture = ReturnType<typeof fixture>
const drift: Array<[string, (store: Fixture) => void]> = [
  ['missing calendar', s => { s.tables.social_content_calendar_items = [] }],
  ['ambiguous calendar', s => { s.tables.social_content_calendar_items.push({ ...s.calendar, id: 'another' }) }],
  ['wrong calendar', s => { s.calendar.id = 'wrong' }],
  ['wrong content owner', s => { s.calendar.social_content_id = 'wrong' }],
  ['wrong campaign', s => { s.calendar.campaign_id = 'wrong' }],
  ['wrong channel', s => { s.calendar.channel = 'linkedin' }],
  ['cancelled calendar', s => { s.calendar.due_status = 'cancelled' }],
  ['expired authorization', s => { s.calendar.authorization_status = 'expired' }],
  ['missing calendar version', s => { delete s.calendar.updated_at }],
  ['past calendar', s => { s.calendar.scheduled_for = '2026-11-20T23:00:00Z' }],
  ['invalid date', s => { s.calendar.scheduled_for = '2027-02-30T00:00:00Z' }],
  ['sub-millisecond date drift', s => { s.calendar.scheduled_for = '2027-02-09T07:00:00.000001Z' }],
  ['wrong queue time', s => { s.item().rag_context.scheduled_for = '2026-11-20T23:00:00Z' }],
  ['wrong preparation instant', s => { s.calendar.metadata.publish_preparation.scheduled_for = '2027-02-09T08:00:00Z' }],
  ['missing preparation', s => { delete s.calendar.metadata.publish_preparation }],
  ['source expired', s => { s.calendar.metadata.publish_preparation.source_expires_at = '2027-02-08T12:00:00Z' }],
  ['source lineage', s => { s.calendar.metadata.publish_preparation.evidence_version = 'c'.repeat(64) }],
  ['stale JIT', s => { s.calendar.metadata.jit_refreshed_at = '2026-11-20T23:00:00Z' }],
  ['inconsistent execution lock', s => { s.calendar.metadata.publish_enabled = true }],
  ['wrong packet source', s => { s.packet.source_packet_id = 'another' }],
  ['missing manifest', s => { delete s.packet.source_manifest_sha256 }],
  ['missing ordered hashes', s => { delete s.packet.asset_sha256s }],
  ['missing visual count', s => { delete s.packet.receipts.visual.receipt_payload.carousel_asset_count
    delete s.receipts[4].receipt_payload.carousel_asset_count }],
  ['missing receipt', s => { s.receipts.pop() }],
  ['stale receipt version', s => { s.receipts[1].content_updated_at = '2027-02-08T11:00:00.123457+00:00' }],
  ['duplicate receipt', s => { s.receipts[1].receipt_id = s.receipts[0].receipt_id }],
  ['wrong receipt source', s => { s.receipts[1].source_content_updated_at = version }],
  ['copy drift', s => { s.item().post_text += ' changed' }],
  ['reordered raster', s => { s.item().carousel_slide_urls.reverse() }],
  ['extra video', s => { s.item().video_url = 'unapproved' }],
  ['prior claim', s => { s.item().rag_context.platform_submission_gate.release_id = 'old-release' }],
  ['previous delivery', s => { s.item().platform_post_id = 'already-published' }],
  ['prior cancellation', s => { s.item().rag_context.schedule_recovery_resolution = { action: 'cancel_scheduled_publication' } }],
  ['unverified account', s => { s.tables.social_content_config[0].settings.instagram_username = 'wrong' }],
  ['ambiguous account', s => { s.tables.social_content_config.push(s.tables.social_content_config[0]) }],
  ['fee drift', s => { s.tables.social_content_config[0].settings.campaign_zero_fee_cap_usd = 1 }],
  ['disabled deployment', () => { vi.stubEnv('ACCELERATED_THREE_RECORD_ACTIVATION_ENABLED', 'false') }],
]

describe('Instagram calendar guards', () => {
  it.each(drift)('blocks %s at review and publication', async (_label, change) => {
    const blocked = fixture()
    change(blocked)
    expect((await get()).ready).toBe(false)
    expect(blocked.insert).not.toHaveBeenCalled()
    expect(blocked.writes).toHaveLength(0)
    vi.stubEnv('ACCELERATED_THREE_RECORD_ACTIVATION_ENABLED', 'true')
    const store = fixture()
    expect((await post(await approval())).status).toBe(200)
    change(store)
    vi.setSystemTime(Date.parse(scheduled))
    expect((await dispatch()).status).toBe(409)
    expect(mocks.provider).not.toHaveBeenCalled()
    expect(store.writes).toHaveLength(1)
  })

  it.each([
    ['old scope', { scope: ACCELERATED_ACTIVATION_SCOPE }],
    ['absent decision', { approve_scheduled_publication: undefined }],
    ['stale calendar', { expected_calendar_updated_at: '2027-02-08T11:01:00.123457+00:00' }],
    ['stale queue', { expected_updated_at: '2027-02-08T11:00:00.123457+00:00' }],
    ['stale packet', { expected_preparation_version: 'b'.repeat(64) }],
    ['stale evidence', { expected_evidence_sha256: 'a'.repeat(64) }],
    ['changed instant', { scheduled_for: '2027-02-09T07:00:01Z' }],
  ])('rejects %s before inserting a pending receipt', async (_label, patch) => {
    const store = fixture()
    expect([400, 409]).toContain((await post({ ...await approval(), ...patch })).status)
    expect(store.insert).not.toHaveBeenCalled()
    expect(store.writes).toHaveLength(0)
  })

  it.each(['skipped', 'failed', 'pending', 'publishing', 'published'])('preserves an existing %s receipt', async status => {
    const store = fixture()
    const body = await approval()
    const prior = { id: 'old', content_id: id, platform: 'instagram', status, error_message: 'prior decision' }
    store.tables.social_content_publishes.push({ ...prior })
    expect((await post(body)).status).toBe(409)
    expect(store.tables.social_content_publishes).toEqual([prior])
    expect(store.insert).not.toHaveBeenCalled()
    expect(store.writes).toHaveLength(0)
  })

  it('never promotes an approved review packet or reuses an old activation', async () => {
    const store = fixture()
    const body = await approval()
    store.item().status = 'approved'
    expect((await get()).ready).toBe(false)
    expect((await post(body)).status).toBe(409)
    expect((await dispatch()).status).toBe(409)
    store.item().status = 'draft'
    store.item().rag_context.accelerated_campaign_activation = { scope: ACCELERATED_ACTIVATION_SCOPE }
    expect((await post(body)).status).toBe(409)
    expect(store.insert).not.toHaveBeenCalled()
    expect(store.writes).toHaveLength(0)
  })

  it('requires a new approval after a calendar move even when the queue copy is unchanged', async () => {
    fixture()
    const prior = await approval()
    const moved = fixture('2027-02-09T07:30:00+00:00')
    const current = await approval()
    expect(current.expected_evidence_sha256).not.toBe(prior.expected_evidence_sha256)
    expect((await post({ ...prior, scheduled_for: current.scheduled_for })).status).toBe(409)
    expect(moved.insert).not.toHaveBeenCalled()
    expect((await post(current)).status).toBe(200)
  })

  it('rejects an expired decision and disabled POST even if a valid review was displayed', async () => {
    const store = fixture()
    const body = await approval()
    vi.stubEnv('ACCELERATED_THREE_RECORD_ACTIVATION_ENABLED', 'false')
    expect((await post(body)).status).toBe(409)
    vi.stubEnv('ACCELERATED_THREE_RECORD_ACTIVATION_ENABLED', 'true')
    vi.setSystemTime(Date.parse(scheduled))
    expect((await post(body)).status).toBe(409)
    expect(store.insert).not.toHaveBeenCalled()
  })

  it('preserves a pending receipt on a lost queue claim and never retries it', async () => {
    const store = fixture()
    const body = await approval()
    store.controls.fail = () => true
    expect((await post(body)).status).toBe(409)
    expect(store.publish().status).toBe('pending')
    store.controls.fail = () => false
    expect((await post(body)).status).toBe(409)
    expect(store.insert).toHaveBeenCalledTimes(1)
    expect(store.writes).toHaveLength(0)
  })

  it('rechecks calendar freshness after verifying public raster bytes', async () => {
    const store = fixture()
    const body = await approval()
    const read = fetch
    vi.stubGlobal('fetch', async (url: string) => {
      store.calendar.updated_at = '2027-02-08T11:01:00.123457+00:00'
      return read(url)
    })
    expect((await post(body)).status).toBe(409)
    expect(store.insert).not.toHaveBeenCalled()
  })

  it.each([
    ['calendar version', (s: Fixture) => { s.calendar.updated_at = '2027-02-08T11:01:00.123457+00:00' }],
    ['source expiry', (s: Fixture) => { s.calendar.metadata.publish_preparation.source_expires_at = scheduled }],
    ['packet version', (s: Fixture) => { s.calendar.metadata.publish_preparation.content_version = 'f'.repeat(64) }],
    ['account identity', (s: Fixture) => { s.tables.social_content_config[0].credentials.ig_user_id = 'new-account' }],
    ['queue approval version', (s: Fixture) => { s.item().post_text += ' changed' }],
    ['skipped', (s: Fixture) => { s.publish().status = 'skipped' }],
    ['receipt replacement', (s: Fixture) => { s.publish().id = 'new-pending' }],
    ['duplicate target', (s: Fixture) => { s.tables.social_content_publishes.push({ ...s.publish(), id: 'second' }) }],
    ['prior failure', (s: Fixture) => { s.publish().error_message = 'failed' }],
    ['disabled execution', () => { vi.stubEnv('ACCELERATED_THREE_RECORD_ACTIVATION_ENABLED', 'false') }],
  ] as const)('halts on %s drift during the final queue claim', async (_label, change) => {
    const store = fixture()
    expect((await post(await approval())).status).toBe(200)
    vi.setSystemTime(Date.parse(scheduled))
    store.controls.beforeWrite = () => change(store)
    const result = await dispatch()
    expect(result.status).toBe(409)
    expect(result.body.reconciliation_required).toBe(true)
    expect(store.item().rag_context.platform_submission_gate.status).toBe('submitting')
    expect(mocks.provider).not.toHaveBeenCalled()
    expect((await dispatch()).status).toBe(409)
    expect(store.writes).toHaveLength(2)
  })
})
