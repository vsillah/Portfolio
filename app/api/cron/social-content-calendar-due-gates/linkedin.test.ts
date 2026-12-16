// @vitest-environment node
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join as pathJoin } from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { createDatabase, pinSource, protectedFiles } from '@/lib/linkedin-qualification-fixture.test-helper'
import { byId, readStore } from '@/scripts/linkedin-qualification-store'
import { qualify } from '@/scripts/linkedin-qualification-transaction'
import { randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { baselineInputSha256, baselineReceiptSha256, policyApprovalSha256, rawResponseSha256, type Baseline } from '@/lib/attributable-performance-evidence'
import { type AcquisitionFixture } from '@/lib/attributable-performance-acquisition'
import { EVIDENCE_REPAIR_CANARY } from '@/lib/evidence-repair-canary'
import { measuredImageBlocker, type OwnerDecision } from '@/lib/linkedin-image-evidence'
import { linkedInImageScope } from '@/lib/linkedin-standalone-preparation'
import { projectReleaseAutomation, type ReleaseAutomationRow } from '@/lib/release-calendar-automation'
import { buildCalendarCreativeBinding, fingerprint, REVIEW_SEQUENCE, REVIEW_VERSION, sha256 } from '@/lib/social-calendar-five-reviews'
import { IMAGE_POLICY } from '@/lib/social-calendar-preparation'
import { CALENDAR_SIDE_EFFECTS, type SocialContentCalendarItem } from '@/lib/social-content-calendar'
import { buildApprovedSourceProjection } from '@/lib/social-topic-source-receipts'
import { practitionerContentQaFixture } from '@/lib/social-practitioner-content-qa-fixture'

const mocks = vi.hoisted(() => ({ from: vi.fn(), slack: vi.fn(), create: vi.fn(), campaign: vi.fn() }))
vi.mock('server-only', () => ({}))
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: { from: mocks.from } }))
vi.mock('@/lib/auth-server', () => ({ verifyAdmin: async () => ({ user: { id: 'operator' } }), isAuthError: () => false }))
vi.mock('@/lib/agent-slack-notification-sweep', () => ({ runAgentSlackNotificationSweep: mocks.slack }))
vi.mock('@/lib/agent-work-items', () => ({ createAgentWorkItem: mocks.create }))
vi.mock('@/lib/campaign-review-backlog', () => ({ prepareCampaignReviewBatch: mocks.campaign, getCampaignReviewBacklog: mocks.campaign }))
import { GET } from './route'
import { GET as list } from '@/app/api/admin/social-content/calendar/route'

type Row = Record<string, any>
// Public regression keys only. All content, analytics, authority and runs are invented.
const id = '65013dbb-5fe0-49dc-9846-8e183a34a5fc', calendarId = '3707e55d-33cb-4212-9997-22e4d9a41d0b'
const manifest = '0b8c46b0ca4f1ea2d0af134bb971334dc12a1aa42879455faeb690f108777a73'
const owner = randomUUID(), approval = randomUUID(), workId = randomUUID(), topicId = randomUUID(), packet = randomUUID()
const run = randomUUID(), artifactId = randomUUID()
const now = new Date('2026-12-15T12:00:00Z'), version = '2026-12-15T09:00:00.000123Z'
const observed = '2026-12-14T13:00:00Z', retrieved = '2026-12-15T07:00:00Z', researchAt = '2026-12-15T08:00:00Z'
const slot = '2026-12-20T12:00:00Z', expires = '2026-12-21T12:00:00Z', decision = '2026-12-15T11:30:00Z'
const account = 'urn:li:person:test-member'

const regression = { id, calendarId, manifest, approval, workId, topicId, packet, run, artifactId, slot }
function secondDraft(deadline = slot) {
  return { id: randomUUID(), calendarId: randomUUID(), manifest: sha256('other manifest'), approval: randomUUID(),
    workId: randomUUID(), topicId: randomUUID(), packet: randomUUID(), run: randomUUID(), artifactId: randomUUID(), slot: deadline }
}

function observation(index: number, engagements: number, decisionId = approval): AcquisitionFixture {
  const urn = 'urn:li:share:' + ((decisionId === approval ? 100 : 200) + index)
  const start = '2026-12-07T13:00:00Z', end = observed
  const permalink = 'https://www.linkedin.com/feed/update/' + urn + '/'
  const raw_response = { urn, authorUrn: account, publishedAt: start, permalink, mediaType: 'image',
    analytics: { scope: 'first_seven_days', origin: 'linkedin_reported', start, end, engagements, impressions: 1000 } }
  const o: AcquisitionFixture = {
    channel: 'linkedin', format: 'image', account_id: account, account_url: 'https://www.linkedin.com/in/test-member/',
    observed_at: observed, observation_window: { start, end }, observation_grade: 'decision', raw_response,
    baseline_id: 'test-base', baseline_version: 'v1', evidence_version: researchAt, source_policy_version: 'v1',
    cohort_id: 'test-image', collector_version: 'v1', audience: { observed_at: observed, subscribers_or_followers: 500 },
    source_class: 'owned_first_party', source_url: permalink, provenance: { record_id: 'test-' + index, captured_at: observed, method: 'member_export' },
    rights: { privacy_cleared: true, rights_cleared: true, rights_basis: 'test' },
    rollback: { historical_record_id: 'test-hist-' + index, supersedes_record_id: null, procedure: 'discard' },
    policy: { policy_id: 'test-policy', policy_version: 'v1', evidence_version: researchAt, platform: 'linkedin', format: 'image',
      source_class: 'owned_first_party', object_id: urn, observation_id: 'test-' + index, raw_response_sha256: rawResponseSha256(raw_response),
      approved: true, expiry_basis: 'approved_source_class_policy', issued_at: researchAt, expires_at: expires,
      approval: { receipt_id: decisionId, authority_id: owner, authority_version: 'v1', policy_sha256: '' } },
  }
  o.policy.approval.policy_sha256 = policyApprovalSha256(o.policy)
  return o
}

function snapshot(decisionId = approval) {
  const sample = (index: number, count: number) => observation(index, count, decisionId)
  const sources = Array.from({ length: 5 }, (_, i) => sample(i + 10, 10))
  const base: Baseline = {
    baseline_id: 'test-base', baseline_version: 'v1', platform: 'linkedin', format: 'image', account_id: account,
    metric_name: 'engagements', denominator_name: 'impressions', metric_value: 50, denominator: 5000, audience: 500,
    observed_at: observed, source_record_id: 'test-base-id', computation_method: 'aggregate_rate', computation_version: 'v1',
    computed_at: retrieved, input_sha256: '', receipt_sha256: '',
    contributions: sources.map(o => ({ record_id: o.provenance.record_id, raw_response_sha256: o.policy.raw_response_sha256,
      account_id: account, platform: 'linkedin', format: 'image', metric_name: 'engagements', denominator_name: 'impressions',
      metric_value: 10, denominator: 1000 })),
  }
  base.input_sha256 = baselineInputSha256(base)
  base.receipt_sha256 = baselineReceiptSha256(base)
  return { candidate: sample(0, 50), comparables: [10, 20, 30, 40, 60].map((n, i) => sample(i + 1, n)),
    baselines: [base], baseline_sources: sources }
}

let receipt: Row, c: Row, q: Row, work: Row, topic: Row, r: Row, a: Row, artifact: Row, reviews: Row[]
let writes: Row[], extra: Record<string, Row[]>, race: boolean, fail: string
let twin: ReturnType<typeof seed> | undefined
let priorPair: { calendar: Row; queue: Row } | undefined
let related: Record<string, Row[]>
let changeOnRecheck: boolean
const join = () => ({ ...c, social_content_queue: q })

// Keep this draft in the same scan, with its own preparation window still ahead.
function otherDraft(deadline = slot): Row {
  twin = seed(secondDraft(deadline))
  twin.c.metadata.preparation_lead_days = 4
  return Object.assign(twin.c, { social_content_queue: twin.q })
}

function fieldAt(row: Row, path: string) {
  return path.split(/->>?/).reduce<Row[string]>((item, key) => item?.[key], row)
}

// Evaluate the Supabase client's actual OR expression, including JSON paths
// and a single level of AND groups. Values here are UUIDs, timestamps or labels.
function matchesOwnership(row: Row, filter: string) {
  const equals = (term: string) => {
    const [path, value] = term.split('.eq.')
    return value != null && fieldAt(row, path) === value
  }
  const terms = filter.slice(1, -1).match(/and\([^)]+\)|[^,]+/g) ?? []
  return terms.some(term => term.startsWith('and(') ? term.slice(4, -1).split(',').every(equals) : equals(term))
}

type CalendarOrigin = { fk: string | null; adjust?: (calendar: Row, handoff: Row, queue: Row) => void }

function seed({ id, calendarId, manifest, approval, workId, topicId, packet, run, artifactId, slot } = regression, origin?: CalendarOrigin) {
  const data = snapshot(approval)
  const receipt: Row = buildApprovedSourceProjection({ sourceGroup: 'app_prototypes', sourceKind: 'app_prototype', sourceId: 'test-source-' + id,
    productIdentity: 'test_product', label: 'Example', lifecycleStage: 'insight', approvedSummary: 'A synthetic account review.',
    privacyClassification: 'public_safe', provenance: 'test', approvedBy: owner, approvedAt: retrieved })
  const { receipt_id, source_id, summary_sha256, approval_status, raw_content_included, privacy_classification } = receipt
  const source_receipts = [{ receipt_id, source_id, summary_sha256, approval_status, raw_content_included, privacy_classification }]
  const proof = { source_manifest_sha256: manifest, source_commit: '1'.repeat(40), review_mp4_sha256: sha256('video' + id),
    media_sha256s: [sha256('one image' + id)], alt_texts: ['One reviewed queue and its decision owner.'] }
  const q: Row = { ...practitionerContentQaFixture(), id, updated_at: version, image_url: 'https://amadutown.com/fixtures/' + id + '.png', voiceover_text: null }
  if (id !== regression.id) q.post_text = 'What makes a review useful? ' + q.post_text
  const { practitioner_content_quality, content_calibration } = q.rag_context
  q.rag_context = { source_receipts, publishing_authorized: false, provider_actions_enabled: false, practitioner_content_quality, content_calibration, source: 'social_topic_trigger', source_work_item_id: topicId,
    external_execution_enabled: false, platform_submission_gate: { status: 'pending' } }
  const r: Row = { id: packet, platform: 'linkedin', source_url: data.candidate.source_url, title: 'Test image reference',
    status: 'approved', updated_at: researchAt, retrieved_at: retrieved, pattern_status: 'usable_framework',
    pattern_packet: { hook: 'test pattern' }, privacy_notes: 'cleared', outlier_score: 80,
    actor_metadata: { source_freshness_receipt: { status: 'passed', observed_at: retrieved, evidence_version: researchAt,
      expires_at: expires, provenance_status: 'verified_primary_source', source_url: data.candidate.source_url, source_sha256: sha256('retained'),
      privacy_clearance: { status: 'cleared' }, rights_clearance: { status: 'cleared' } } } }
  const topic: Row = { id: topicId, status: 'proposed', updated_at: researchAt, source_type: 'social_topic_trigger',
    metadata: { source_receipts, research_packet_ids: [packet], insight: { source_receipts, title: 'Test topic', approved_research_patterns: [{ ...structuredClone(r), packet_id: packet }] },
      channel_lanes: { linkedin: { status: 'approved', selected_for_content_id: id, draft_packet: { channel: 'linkedin', approval_status: 'approved' } } } } }
  const work: Row = { id: workId, status: 'queued', updated_at: version, source_type: 'social_content_calendar_authorization', source_id: calendarId,
    metadata: { source: 'social_content_calendar_authorization', calendar_item_id: calendarId, social_content_id: id, campaign_id: null,
      agent_work_item_id: topicId, scheduled_for: slot, channel: 'linkedin', campaign_phase: 'teach', authorized_at: version,
      authorized_by: owner, draft_handoff_only: true, approval_boundary: 'internal_platform_draft_handoff_only', external_execution_enabled: false,
      side_effects: { ...CALENDAR_SIDE_EFFECTS, social_content_draft_created: true } } }
  const snapshot_sha256 = fingerprint(data)
  const c: Row = { id: calendarId, title: 'Test topic', channel: 'linkedin', campaign_id: null, campaign_phase: 'teach', updated_at: version,
    authorization_status: 'authorized', due_status: 'planned', autonomy_eligible: false, scheduled_for: slot,
    agent_work_item_id: topicId, social_content_id: id, metadata: { source_work_item_id: topicId, publishing_authorized: false, provider_actions_enabled: false,
      draft_handoff_only: true, external_execution_enabled: false, authorized_at: version, authorized_by: owner,
      platform_draft_handoff: { work_item_id: workId, social_content_id: id, kind: 'linkedin_social_content_draft', status: 'queued', created_at: version },
      review_checks: { privacy: 'pass', originality: 'pass', source: 'pass_with_jit_refresh' },
      jit_refresh_status: 'passed_internal_review', jit_refresh_packet_sha256: sha256('refresh'), jit_refreshed_at: researchAt, jit_refresh_expires_at: expires,
      visual_asset_binding: { kind: 'single_image', primary_asset: q.image_url, asset_sha256s: proof.media_sha256s, alt_texts: proof.alt_texts,
        linkedin_image_evidence: { approval_id: approval, snapshot_sha256, research_sha256: fingerprint(r) } } } }
  // Calendar-created drafts bind their research to the handoff itself.
  if (origin) {
    c.agent_work_item_id = origin.fk
    delete c.metadata.source_work_item_id
    delete q.rag_context.source_work_item_id
    Object.assign(work.metadata, { agent_work_item_id: origin.fk, research_packet_ids: [packet], insight: topic.metadata.insight })
    Object.assign(q.rag_context, { source: work.source_type, authorization_status: 'authorized', publish_gate: 'draft_only',
      linked_agent_work_item_id: origin.fk, calendar_item_id: c.id, campaign_id: null, channel: c.channel,
      campaign_phase: c.campaign_phase, scheduled_for: slot, authorized_by: owner, authorized_at: version })
    origin.adjust?.(c, work, q)
  }
  const source = origin ? null : topic
  c.metadata.visual_asset_binding.linkedin_image_evidence.work_sha256 = fingerprint({ work, topic: source })
  const binding = buildCalendarCreativeBinding(c, q, proof)
  const reviews: Row[] = REVIEW_SEQUENCE.map((agent_key, i) => ({ calendar_item_id: calendarId, social_content_id: id,
    content_updated_at: version, position: i + 1, version: REVIEW_VERSION, binding,
    review: { agent_key, decision: 'passed', completed_at: '2026-12-15T10:0' + i + ':00Z', run_id: randomUUID(),
      creative_sha256: binding.creative_sha256, predecessor_sha256: i ? sha256(String(i - 1)) : null, result_sha256: sha256(String(i)) } }))
  const artifact: Row = { id: artifactId, run_id: run, artifact_type: IMAGE_POLICY, ref_id: packet, created_at: version, metadata: data }
  const a: Row = { id: approval, run_id: run, status: 'approved', approval_type: IMAGE_POLICY, decided_at: decision, decided_by_user_id: owner,
    metadata: { calendar_item_id: calendarId, social_content_id: id, content_updated_at: version, work_item_id: workId, work_updated_at: version,
      research_packet_id: packet, research_updated_at: researchAt, artifact_id: artifactId, snapshot_sha256,
      scope_sha256: linkedInImageScope(c as SocialContentCalendarItem, q, work, r, binding, source), policy_id: 'test-policy', policy_version: 'v1',
      authority_version: 'v1', source_class: 'owned_first_party', source_route: 'member_export', evidence_kind: 'approved_historical',
      purpose: IMAGE_POLICY, privacy_cleared: true, rights_cleared: true, retention_approved: true, external_execution: false, expires_at: expires } }
  return { receipt, c, q, work, topic, r, a, artifact, reviews }
}

function primary(origin?: CalendarOrigin) {
  ;({ receipt, c, q, work, topic, r, a, artifact, reviews } = seed(regression, origin))
}

function legacyDraft() {
  const visual = { packet_id: 'synthetic-visual', status: 'human_review_ready', side_effects: { publish: false } }
  Object.assign(q.rag_context, { source: 'approved_social_insight_linkedin_lane', source_type: 'agent_work_item',
    calendar_item_id: c.id, reviewed_visual_packet: visual })
  Object.assign(c.metadata, { purpose: 'internal_review', human_gate_required: true, reviewed_visual_packet_id: visual.packet_id })
  topic.metadata.insight.sensitivity = 'public_safe'
  topic.metadata.channel_lanes.linkedin = { status: 'approved', draft_packet: {
    channel: 'linkedin', approval_status: 'approved', fields: { post_text: q.post_text },
    asset_review_packet: structuredClone(visual), editorial_revision_receipt: { status: 'passed' },
    orchestration_evidence: { editorial_challenger: { status: 'passed' } },
  } }
}

function historicalPair() {
  const content = randomUUID(), updated = '2026-12-01T12:00:00.000123Z'
  const identity = { product_id: 'prior-product', content_version: 'older-copy-v1', stable_campaign_identity: 'campaign:old:v1' }
  const calendar: Row = { id: randomUUID(), social_content_id: content, channel: 'linkedin', agent_work_item_id: topicId,
    campaign_id: null, scheduled_for: '2026-12-02T12:00:00Z', updated_at: updated, autonomy_eligible: false,
    due_status: 'cancelled', authorization_status: 'expired', metadata: { ...identity, purpose: 'internal_review',
      social_content_id: content, review_only: true, publishing_authorized: false, provider_actions_enabled: false,
      operator_calendar_decision: { decision: 'held', external_execution_authorized: false, decided_at: updated, reason: 'Old campaign held.' } } }
  const queue: Row = { id: content, updated_at: '2026-11-30T12:00:00.000123Z', platform: 'linkedin', target_platforms: ['linkedin'], status: 'draft', scheduled_for: null,
    post_text: 'Earlier campaign copy.', image_url: null, rag_context: { ...identity, source: 'human_qa_approved_jit_campaign_packet',
      review_only: true, workflow_state: 'human_review_required', source_lineage: ['https://example.test/other-source'] } }
  return { calendar, queue }
}

// Bind the synthetic decisions after constructing the candidate. A contradictory
// source must fail even if the owner approved a digest of those exact bytes.
function bindLegacy() {
  c.metadata.visual_asset_binding.linkedin_image_evidence.work_sha256 = fingerprint({ work, topic })
  const binding = buildCalendarCreativeBinding(c, q, reviews[0].binding)
  for (const row of reviews) {
    row.binding = binding
    row.review.creative_sha256 = binding.creative_sha256
  }
  a.metadata.scope_sha256 = linkedInImageScope(c as SocialContentCalendarItem, q, work, r, binding, topic, priorPair)
}

async function db(input: RequestInfo | URL, init?: RequestInit) {
  const url = new URL(String(input)), params = url.searchParams, table = url.pathname.split('/').pop()!
  const response = (value: unknown) => Response.json(value, { headers: { 'content-range': '0-0/1' } })
  if (table === fail) return Response.json({ message: 'private database error' }, { status: 403 })
  const drafts = [{ receipt, c, q, work, topic, r, a, artifact, reviews }, ...(twin ? [twin] : [])]
  const calendars = drafts.map(item => item.c)
  if (init?.method === 'PATCH') {
    const patch = JSON.parse(String(init.body))
    writes.push({ table, patch, filters: Object.fromEntries(params) })
    const target = calendars.find(row => params.get('id') === 'eq.' + row.id)
    if (race || !target || params.get('updated_at') !== 'eq.' + target.updated_at) return response([])
    target.metadata = patch.metadata
    target.updated_at = now.toISOString()
    return response([{ id: target.id }])
  }
  const or = params.get('or')
  if (table === 'social_content_calendar_items' && !or) {
    return response(drafts.map(item => ({ ...item.c, social_content_queue: item.q })))
  }
  const tables: Record<string, Row[]> = {
    social_content_calendar_items: calendars, social_content_queue: drafts.map(item => item.q),
    agent_work_items: drafts.flatMap(item => [item.work, item.topic]), social_content_research_packets: drafts.map(item => item.r),
    social_content_publishes: [], social_content_platform_submission_receipts: [],
    social_calendar_review_results: drafts.flatMap(item => item.reviews),
    agent_approvals: drafts.map(item => item.a), agent_run_artifacts: drafts.map(item => item.artifact),
    social_topic_source_receipts: drafts.map(item => item.receipt),
    social_linkedin_handoff_decisions: [], agent_runs: [], linkedin_calendar_work_dispositions: [],
    agent_run_events: [], agent_run_steps: [], agent_handoffs: [], cost_events: [], social_content_decision_receipts: [],
  }
  if (priorPair) {
    tables.social_content_calendar_items.unshift(priorPair.calendar)
    tables.social_content_queue.push(priorPair.queue)
  }
  const matches = [...tables[table], ...(related[table] ?? [])].filter(row => [...params].every(([key, filter]) => {
    if (key === 'or') return matchesOwnership(row, filter)
    if (['order', 'limit', 'select'].includes(key)) return true
    const field = fieldAt(row, key)
    if (filter.startsWith('eq.')) return field === filter.slice(3)
    if (filter.startsWith('neq.')) return field !== filter.slice(4)
    if (filter.startsWith('in.(')) return filter.slice(4, -1).split(',').includes(field)
    if (key === 'dependency_ids' && filter.startsWith('cs.')) return field?.includes(filter.slice(4, -1))
    if (filter.startsWith('cs.')) return filter === 'cs.' + JSON.stringify({ media_sha256s: field.media_sha256s })
    throw Error('Unexpected filter on ' + key)
  }))
  const result = response([...matches, ...(extra[table] ?? [])].slice(0, Number(params.get('limit') ?? Infinity)))
  if (changeOnRecheck && priorPair && table === 'social_content_queue' && matches.includes(priorPair.queue)) {
    priorPair.queue.updated_at = observed
  }
  return result
}

async function sweep(suffix = '') {
  const req = new NextRequest('http://localhost/api/cron/social-content-calendar-due-gates' + suffix, { headers: { authorization: 'Bearer test' } })
  const res = await GET(req)
  expect(res.status).toBe(200)
  return res.json()
}
async function projection(target = calendarId) {
  const res = await list(new NextRequest('http://localhost/api/admin/social-content/calendar'))
  const body = await res.json()
  expect(res.status).toBe(200)
  return projectReleaseAutomation(body.items.find((item: Row) => item.id === target), now)
}
beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(now)
  vi.stubEnv('CRON_SECRET', 'test')
  vi.stubEnv('SOCIAL_CALENDAR_PREPARATION_NOTIFICATIONS_ENABLED', 'true')
  vi.stubGlobal('fetch', vi.fn(() => { throw Error('Unexpected external action') }))
  const admin = createClient('https://db.example.test', 'test', { global: { fetch: db }, auth: { persistSession: false } })
  mocks.from.mockImplementation((table: string) => admin.from(table))
  writes = []; extra = {}; race = false; fail = ''
  twin = undefined
  priorPair = undefined
  related = {}
  changeOnRecheck = false
  primary()
})
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled()
  expect(mocks.slack).not.toHaveBeenCalled()
  expect(mocks.create).not.toHaveBeenCalled()
  for (const write of writes) {
    expect(write.table).toBe('social_content_calendar_items')
    expect(Object.keys(write.patch)).toEqual(['metadata'])
    expect(write.patch.metadata.publish_preparation).toMatchObject({ external_execution_enabled: false, notifications_enabled: false })
    expect(JSON.stringify(write.patch)).not.toMatch(/test-member|raw_response|impressions":|private database error/)
  }
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('standalone LinkedIn preparation', () => {
  it('prepares only the due draft when independent image drafts share a Human QA deadline', async () => {
    const peer = otherDraft()
    const untouched = structuredClone(peer)
    expect(await sweep()).toMatchObject({ scanned_count: 2, preparation_count: 1, preparation_blocked_count: 0,
      side_effects: { slack_notification_requested: false, publish: false, upload: false, external_schedule: false },
      prepared: [{ calendar_item_id: calendarId, social_content_id: id, content_version: reviews[0].binding.creative_sha256 }] })
    expect((await projection()).state).toBe('ready for human review')
    expect(await sweep()).toMatchObject({ preparation_count: 0, preparation_blocked_count: 0 })
    expect(writes).toHaveLength(1)
    expect(writes[0].filters).toMatchObject({ id: 'eq.' + calendarId, scheduled_for: 'eq.' + slot })
    expect(peer).toEqual(untouched)
  })

  it('allows another channel to use the same topic with a separate queue and handoff', async () => {
    const peer = otherDraft()
    peer.channel = 'instagram'
    peer.social_content_queue.platform = 'instagram'
    peer.agent_work_item_id = topicId
    peer.metadata.source_work_item_id = topicId
    peer.social_content_queue.rag_context.source_work_item_id = topicId
    expect(await sweep()).toMatchObject({ preparation_count: 1, preparation_blocked_count: 0 })
  })

  describe.each([slot, '2026-12-21T12:00:00Z'])('peer deadline %s', deadline => {
    it.each([
      ['canonical queue', (row: Row) => { row.social_content_id = id }],
      ['queue alias', (row: Row) => { row.metadata.social_content_id = id }],
      ['handoff queue', (row: Row) => { row.metadata.platform_draft_handoff.social_content_id = id }],
      ['handoff work', (row: Row) => { row.metadata.platform_draft_handoff.work_item_id = workId }],
      ['handoff FK', (row: Row) => { row.agent_work_item_id = workId }],
      ['handoff alias', (row: Row) => { row.metadata.work_item_id = workId }],
      ['handoff as source', (row: Row) => { row.metadata.source_work_item_id = workId }],
      ['topic work', (row: Row) => { row.metadata.source_work_item_id = topicId }],
      ['topic FK', (row: Row) => { row.agent_work_item_id = topicId }],
      ['topic alias', (row: Row) => { row.metadata.work_item_id = topicId }],
      ['topic as handoff', (row: Row) => { row.metadata.platform_draft_handoff.work_item_id = topicId }],
      ['second queue for calendar', (row: Row) => { row.social_content_queue.rag_context.calendar_item_id = calendarId }],
      ['second queue for topic', (row: Row) => { row.social_content_queue.rag_context.source_work_item_id = topicId }],
      ['second linked queue for topic', (row: Row) => { row.social_content_queue.rag_context.linked_agent_work_item_id = topicId }],
      ['image URL', (row: Row) => { row.social_content_queue.image_url = q.image_url }],
      ['reviewed media hash', () => { twin!.reviews[0].binding.media_sha256s = reviews[0].binding.media_sha256s }],
    ] as const)('blocks a shared %s', async (_, conflict) => {
      const peer = otherDraft(deadline)
      conflict(peer)
      expect(await sweep()).toMatchObject({ preparation_count: 0, preparation_blocked_count: 1,
        preparation_blocked: [{ blocker: expect.stringContaining('duplicate ownership') }] })
      expect(c.metadata.publish_preparation.status).toBe('blocked')
    })
  })

  it('still requires current five-review evidence when the deadline is shared', async () => {
    otherDraft()
    reviews.pop()
    expect(await sweep()).toMatchObject({ preparation_count: 0, preparation_blocked_count: 1,
      preparation_blocked: [{ blocker: expect.stringContaining('five independent calendar reviews') }] })
  })

  it('prepares the exact saved version only once and verifies it again for the calendar', async () => {
    const first = await sweep()
    expect(first.preparation_blocked).toEqual([])
    expect(first).toMatchObject({ preparation_count: 1, prepared: [{ calendar_item_id: calendarId, social_content_id: id,
      work_item_id: workId, content_version: reviews[0].binding.creative_sha256, source_expires_at: expires }],
      side_effects: { slack_notification_requested: false, publish: false, upload: false, external_schedule: false } })
    expect(writes[0].filters).toMatchObject({ campaign_id: 'is.null', authorization_status: 'eq.authorized', updated_at: 'eq.' + version })
    expect(await sweep()).toMatchObject({ preparation_count: 0, preparation_blocked_count: 0 })
    expect(writes).toHaveLength(1)
    expect(mocks.campaign).not.toHaveBeenCalled()
    expect(await projection()).toMatchObject({ state: 'ready for human review', recoveryPath: '/admin/social-content/' + id + '?step=copy' })
    a.status = 'cancelled'
    expect((await projection()).state).toBe('blocked')
    expect((await sweep()).preparation_blocked_count).toBe(1)
    a.status = 'approved'
    expect((await sweep()).preparation_count).toBe(0)
    expect(writes).toHaveLength(2)
  })
})

describe('calendar-created LinkedIn drafts', () => {
  const alias = (id: string): CalendarOrigin => ({ fk: null, adjust: row => { row.metadata.work_item_id = id } })
  const origin = randomUUID()

  it.each([
    ['distinct foreign keys', { fk: origin }, { fk: randomUUID() }],
    ['no originating work', { fk: null }, { fk: null }],
    ['distinct metadata aliases', alias(origin), alias(randomUUID())],
    ['agreeing foreign key and alias', { ...alias(origin), fk: origin }, { fk: randomUUID() }],
  ] as const)('prepares two due drafts once with %s', async (_, first, second) => {
    primary(first)
    twin = seed(secondDraft(), second)
    expect(await sweep()).toMatchObject({ preparation_count: 2, preparation_blocked_count: 0 })
    expect((await projection()).state).toBe('ready for human review')
    expect((await projection(twin.c.id)).state).toBe('ready for human review')
    expect(await sweep()).toMatchObject({ preparation_count: 0, preparation_blocked_count: 0 })
    expect(writes).toHaveLength(2)
    twin.q.rag_context.platform_submission_gate = { status: 'uncertain', reconciliation_required: true }
    expect((await projection()).state).toBe('ready for human review')
    expect((await projection(twin.c.id)).state).toBe('blocked')
    expect(await sweep()).toMatchObject({ preparation_count: 0, preparation_blocked_count: 1 })
    expect(writes[2].filters.id).toBe('eq.' + twin.c.id)
  })

  describe.each([slot, '2026-12-20T13:00:00Z'])('second deadline %s', deadline => {
    it.each([
      ['foreign keys', { fk: origin }, { fk: origin }],
      ['foreign key and alias', { fk: origin }, alias(origin)],
      ['alias only', alias(origin), alias(origin)],
      ['topic and calendar', undefined, { fk: topicId }],
      ['topic and calendar alias', undefined, alias(topicId)],
    ] as const)('blocks both drafts sharing originating work through %s', async (_, first, second) => {
      primary(first)
      twin = seed(secondDraft(deadline), second)
      const result = await sweep()
      expect(result).toMatchObject({ preparation_count: 0, preparation_blocked_count: 2 })
      for (const item of [c, twin.c]) expect(item.metadata.publish_preparation).toMatchObject({
        status: 'blocked', blocker: expect.stringContaining('duplicate ownership'),
      })
      expect(await sweep()).toMatchObject({ preparation_count: 0, preparation_blocked_count: 0 })
      expect(writes).toHaveLength(2)
    })

    it('blocks an additional LinkedIn queue linked only by originating work', async () => {
      primary({ fk: origin })
      const peer = otherDraft(deadline)
      peer.social_content_queue.rag_context.linked_agent_work_item_id = origin
      expect(await sweep()).toMatchObject({ preparation_count: 0, preparation_blocked_count: 1 })
    })
  })

  it.each([
    ['invalid foreign key', { fk: 'bad,channel.eq.linkedin' }],
    ['invalid alias', alias('')],
    ['noncanonical alias', alias('Abcdefab-abcd-4567-abcd-abcdefabcdef')],
    ['conflicting origin aliases', { ...alias(randomUUID()), fk: origin }],
    ['handoff as origin', { fk: workId }],
    ['handoff as alias', alias(workId)],
    ['conflicting handoff', { fk: origin, adjust: (_c: Row, w: Row) => { w.metadata.agent_work_item_id = randomUUID() } }],
    ['conflicting queue', { fk: origin, adjust: (_c: Row, _w: Row, queue: Row) => { queue.rag_context.linked_agent_work_item_id = randomUUID() } }],
  ] as const)('rejects %s even when the supplied version was fully reviewed', async (_, candidate) => {
    primary(candidate)
    expect(await sweep()).toMatchObject({ preparation_count: 0, preparation_blocked_count: 1 })
    expect(c.metadata.publish_preparation.status).toBe('blocked')
  })
})

describe('legacy approved LinkedIn lane', () => {
  beforeEach(legacyDraft)

  it('accepts the verified legacy pair with an insight receipt and no historical peer', async () => {
    delete topic.metadata.source_receipts
    bindLegacy()
    expect(await sweep()).toMatchObject({ preparation_count: 1, preparation_blocked_count: 0 })
    expect((await projection()).state).toBe('ready for human review')
  })

  it.each([
    ['source', () => { q.rag_context.source = 'other' }],
    ['source type', () => { q.rag_context.source_type = 'social_topic_trigger' }],
    ['reverse link', () => { delete q.rag_context.calendar_item_id }],
    ['calendar FK', () => { work.metadata.agent_work_item_id = c.agent_work_item_id = null }],
    ['human gate', () => { c.metadata.human_gate_required = false }],
    ['topic type', () => { topic.source_type = 'other' }],
    ['source pins', () => { delete topic.metadata.insight.source_receipts; delete topic.metadata.source_receipts }],
    ['source approval', () => { receipt.approval_status = 'rejected' }],
    ['sensitivity', () => { topic.metadata.insight.sensitivity = 'private' }],
    ['lane decision', () => { topic.metadata.channel_lanes.linkedin.status = 'in_review' }],
    ['selected draft', () => { topic.metadata.channel_lanes.linkedin.selected_for_content_id = randomUUID() }],
    ['packet decision', (packet: Row) => { packet.approval_status = 'in_review' }],
    ['saved copy', (packet: Row) => { packet.fields.post_text += ' ' }],
    ['shared work', (packet: Row) => { packet.shared_source = { work_item_id: randomUUID() } }],
    ['shared receipt', (packet: Row) => { packet.shared_source = { source_receipts: [] } }],
    ['nested execution', (packet: Row) => { packet.fields.external_execution_enabled = true }],
    ['topic origin', () => { topic.metadata.source_work_item_id = randomUUID() }],
    ['calendar origin', () => { c.metadata.agent_work_item_id = randomUUID() }],
    ...['asset_sha256s', 'media_sha256s', 'alt_texts'].map(key =>
      ['visual proof ' + key, (packet: Row) => {
        packet.asset_review_packet[key] = [sha256('different')]
        q.rag_context.reviewed_visual_packet[key] = [sha256('different')]
      }] as const),
    ...['calendar_item_id', 'channel', 'social_content_id', 'agent_work_item_id'].map(key =>
      ['visual ' + key, (packet: Row) => {
        const value = key === 'channel' ? 'instagram' : randomUUID()
        packet.asset_review_packet[key] = value
        q.rag_context.reviewed_visual_packet[key] = value
      }] as const),
    ['visual bytes', (packet: Row) => { packet.asset_review_packet.changed = true }],
    ['visual ID', () => { c.metadata.reviewed_visual_packet_id = 'different' }],
    ['visual status', (packet: Row) => { packet.asset_review_packet.status = q.rag_context.reviewed_visual_packet.status = 'draft' }],
    ['revision', (packet: Row) => { packet.editorial_revision_receipt.status = 'rejected' }],
    ['challenger', (packet: Row) => { packet.orchestration_evidence.editorial_challenger.status = 'hold' }],
    ['side effect', (packet: Row) => { packet.side_effects = { upload: true } }],
  ] as const)('rejects an unverified %s even with a matching scope', async (_, change) => {
    change(topic.metadata.channel_lanes.linkedin.draft_packet)
    bindLegacy()
    expect(await sweep()).toMatchObject({ preparation_count: 0, preparation_blocked_count: 1 })
  })

  it('requires independent approval of the exact held versions, preserves history and revalidates on read and replay', async () => {
    bindLegacy()
    priorPair = historicalPair()
    const original = structuredClone(priorPair)
    expect(await sweep()).toMatchObject({ preparation_count: 0, preparation_blocked_count: 1 })
    expect(await sweep()).toMatchObject({ preparation_count: 0, preparation_blocked_count: 0 })
    bindLegacy()
    expect(await sweep()).toMatchObject({ preparation_count: 1, preparation_blocked_count: 0 })
    expect((await projection()).state).toBe('ready for human review')
    expect(await sweep()).toMatchObject({ preparation_count: 0, preparation_blocked_count: 0 })
    expect(writes).toHaveLength(2)
    expect(priorPair).toEqual(original)
    expect(writes.every(write => write.filters.id === 'eq.' + calendarId)).toBe(true)
    expect(JSON.stringify(writes)).not.toContain(priorPair.calendar.id)
    priorPair.queue.updated_at = '2026-11-30T12:00:00.000124Z'
    expect((await projection()).state).toBe('blocked')
    expect(await sweep()).toMatchObject({ preparation_count: 0, preparation_blocked_count: 1 })
  })

  it.each([
    ['third owner', () => { related.social_content_calendar_items = [historicalPair().calendar] }],
    ['alternate queue owner', (old: Row) => {
      related.social_content_calendar_items = [{ id: randomUUID(), metadata: { social_content_id: old.social_content_id } }]
    }],
    ['prior attempt', (old: Row) => { related.social_content_publishes = [{ content_id: old.social_content_id }] }],
    ['prior submission', (old: Row) => { related.social_content_platform_submission_receipts = [{ calendar_item_id: old.id }] }],
    ['prior handoff work', (old: Row) => { related.agent_work_items = [{ metadata: { social_content_id: old.social_content_id } }] }],
    ['calendar canary', (old: Row) => { old.id = EVIDENCE_REPAIR_CANARY.calendarIds[0] }],
    ['queue canary', (old: Row, queue: Row) => {
      old.social_content_id = old.metadata.social_content_id = queue.id = EVIDENCE_REPAIR_CANARY.queueIds[0]
    }],
    ['active slot', (old: Row) => { old.due_status = 'planned' }],
    ['authorization', (old: Row) => { old.authorization_status = 'authorized' }],
    ['autonomy', (old: Row) => { old.autonomy_eligible = true }],
    ['campaign', (old: Row) => { old.campaign_id = randomUUID() }],
    ['future', (old: Row) => { old.scheduled_for = slot }],
    ['work alias', (old: Row) => { old.metadata.work_item_id = topicId }],
    ['queue alias', (old: Row) => { old.metadata.social_content_id = id }],
    ['old handoff', (old: Row) => { old.metadata.platform_draft_handoff = { work_item_id: randomUUID() } }],
    ['hold missing', (old: Row) => { delete old.metadata.operator_calendar_decision }],
    ['hold for another calendar', (old: Row) => { old.metadata.operator_calendar_decision.calendar_item_id = randomUUID() }],
    ['hold time', (old: Row) => { old.metadata.operator_calendar_decision.decided_at = '2026-12-01T12:00:00.000124Z' }],
    ['hold execution', (old: Row) => { old.metadata.operator_calendar_decision.external_execution_authorized = true }],
    ['campaign drift', (_old: Row, queue: Row) => { queue.rag_context.stable_campaign_identity = 'other' }],
    ['targets', (_old: Row, queue: Row) => { queue.target_platforms.push('facebook') }],
    ['no target', (_old: Row, queue: Row) => { queue.target_platforms = null }],
    ['wrong target', (_old: Row, queue: Row) => { queue.target_platforms = ['instagram'] }],
    ['conflicting channel', (_old: Row, queue: Row) => { queue.rag_context.channel = 'instagram' }],
    ['agent alias', (_old: Row, queue: Row) => { queue.rag_context.agent_work_item_id = randomUUID() }],
    ['missing copy', (_old: Row, queue: Row) => { queue.post_text = null }],
    ['queue change after hold', (_old: Row, queue: Row) => { queue.updated_at = '2026-12-01T12:00:00.000124Z' }],
    ['execution authority', (_old: Row, queue: Row) => { queue.rag_context.external_execution_authorized = true }],
    ['duplicate copy', (_old: Row, queue: Row) => { queue.post_text = q.post_text }],
    ['duplicate URL', (_old: Row, queue: Row) => { queue.image_url = q.image_url }],
    ['duplicate hash', (_old: Row, queue: Row) => { queue.rag_context.approved_visual_sha256 = reviews[0].binding.media_sha256s[0] }],
    ['prefixed digest', (_old: Row, queue: Row) => { queue.rag_context.approved_visual_sha256 = 'sha256:' + reviews[0].binding.media_sha256s[0].toUpperCase() }],
    ['shared campaign', (old: Row) => { topic.metadata.stable_campaign_identity = old.metadata.stable_campaign_identity }],
    ['shared content version', (old: Row) => { c.metadata.content_version = old.metadata.content_version }],
    ['prefixed topic', (_old: Row, queue: Row) => { queue.rag_context.source_lineage = ['work:' + topicId] }],
    ['shared receipt', (_old: Row, queue: Row) => { queue.rag_context.source_lineage = [receipt.source_id] }],
    ['shared research', (_old: Row, queue: Row) => { queue.rag_context.source_lineage = [r.source_url] }],
    ['reverse link', (old: Row, queue: Row) => { queue.rag_context.calendar_item_id = old.id }],
    ['scheduled', (_old: Row, queue: Row) => { queue.scheduled_for = slot }],
    ['post-approval version', (_old: Row, queue: Row) => { queue.updated_at = now.toISOString() }],
    ['reconciliation', (_old: Row, queue: Row) => { queue.rag_context.reconciliation_required = true }],
    ['history read failure', () => { fail = 'social_linkedin_handoff_decisions' }],
    ['handoff receipt', (old: Row) => { related.social_linkedin_handoff_decisions = [{ social_content_id: old.social_content_id }] }],
    ['missing fifth review', () => { reviews.pop() }],
    ['drift on recheck', () => { changeOnRecheck = true }],
  ] as const)('keeps a held peer blocked on %s', async (_, change) => {
    priorPair = historicalPair()
    change(priorPair.calendar, priorPair.queue)
    bindLegacy()
    expect(await sweep()).toMatchObject({ preparation_count: 0, preparation_blocked_count: 1 })
    expect(c.metadata.publish_preparation?.status).not.toBe('ready')
  })
})

describe('holds and recovery', () => {
  it('reports missing media and analytics together, dedupes a blocker, then rechecks changed evidence once', async () => {
    const saved = q.image_url
    q.image_url = null
    const first = await sweep()
    expect(first.preparation_blocked[0].blocker).toMatch(/HTTPS image.*first-seven-day/)
    expect(first.preparation_blocked[0].blocker).not.toContain('active campaign')
    await sweep()
    expect(writes).toHaveLength(1)
    q.image_url = saved
    expect((await sweep()).preparation_count).toBe(1)
    expect(c.metadata.publish_preparation.retry_count).toBe(1)
    await sweep()
    expect(writes).toHaveLength(2)
  })

  it('leaves pending and cancelled slots, dry runs, previous locks and unrelated campaigns outside preparation', async () => {
    expect((await sweep('?dry_run=1')).dry_run).toBe(true)
    c.authorization_status = 'pending'
    c.scheduled_for = new Date(+now - 3600000).toISOString()
    await sweep()
    c.authorization_status = 'authorized'
    c.due_status = 'cancelled'
    await sweep()
    c.due_status = 'planned'
    c.metadata.publish_preparation = { status: 'cancelled' }
    await sweep()
    expect(writes).toHaveLength(0)
    const { standaloneLinkedInImage } = await import('@/lib/linkedin-standalone-preparation')
    expect(standaloneLinkedInImage({ ...join(), campaign_id: randomUUID() } as SocialContentCalendarItem)).toBe(false)
    expect(standaloneLinkedInImage({ ...join(), social_content_queue: { ...q, content_format: 'carousel' } } as SocialContentCalendarItem)).toBe(false)
  })

  it.each([
    ['missing five reviews despite prior approved lane', () => { reviews = [] }],
    ['broken review chain', () => { reviews[4].review.predecessor_sha256 = null }],
    ['different creative', () => { q.post_text += ' changed' }],
    ['microsecond drift', () => { q.updated_at = '2026-12-15T09:00:00.000124Z' }],
    ['alt text', () => { c.metadata.visual_asset_binding.alt_texts = ['wrong'] }],
    ['missing image', () => { q.image_url = null }],
    ['prior attempt', () => { extra.social_content_publishes = [{ status: 'failed' }] }],
    ['submission receipt', () => { extra.social_content_platform_submission_receipts = [{ id }] }],
    ['publish lock', () => { q.rag_context.platform_submission_gate.status = 'claimed' }],
    ['cancellation', () => { c.metadata.schedule_cancelled_at = version }],
    ['alias conflict', () => { c.metadata.social_content_id = randomUUID() }],
    ['duplicate calendar', () => { extra.social_content_calendar_items = [c] }],
    ['duplicate work', () => { extra.agent_work_items = [topic] }],
    ['duplicate queue', () => { extra.social_content_queue = [q] }],
    ['duplicate approval', () => { extra.agent_approvals = [a] }],
    ['duplicate snapshot', () => { extra.agent_run_artifacts = [artifact] }],
    ['topic owner drift', () => { topic.id = randomUUID() }],
    ['topic drift', () => { topic.updated_at = observed }],
    ['research link drift', () => { topic.metadata.insight.approved_research_patterns[0].source_url += 'other' }],
    ['wrong handoff', () => { work.source_id = randomUUID() }],
    ['handoff deadline drift', () => { work.metadata.scheduled_for = '2026-12-20T12:01:00Z' }],
    ['no origin', () => { delete c.metadata.source_work_item_id }],
    ['revoked original source', () => { receipt.approval_status = 'rejected' }],
    ['private source', () => { receipt.raw_content_included = true }],
    ['drifted summary', () => { receipt.approved_summary = 'other' }],
    ['source identity drift', () => { receipt.source_id = 'other' }],
    ['original privacy drift', () => { receipt.privacy_classification = 'client_safe_summary' }],
    ['test fixture', () => { c.metadata.is_test_data = true }],
    ['provider action enabled', () => { c.metadata.provider_actions_enabled = true }],
    ['publish authorized', () => { q.rag_context.publishing_authorized = true }],
    ['pending source', () => { r.status = 'review_ready' }],
    ['rights missing', () => { delete r.actor_metadata.source_freshness_receipt.rights_clearance }],
    ['stale source', () => { r.actor_metadata.source_freshness_receipt.expires_at = slot }],
    ['undated research', () => { delete r.actor_metadata.source_freshness_receipt.observed_at }],
    ['future observation', () => { r.actor_metadata.source_freshness_receipt.observed_at = slot }],
    ['held privacy', () => { c.metadata.review_checks.privacy = 'hold' }],
    ['failed JIT', () => { c.metadata.jit_refresh_status = 'failed' }],
    ['expired JIT', () => { c.metadata.jit_refresh_expires_at = now.toISOString() }],
    ['prior campaign', () => { topic.metadata.campaign_id = randomUUID() }],
    ['execution enabled', () => { work.metadata.side_effects.upload = true }],
    ['unverified artifact', () => { artifact.metadata.candidate.raw_response.analytics.impressions++ }],
    ['owner drift', () => { a.decided_by_user_id = randomUUID() }],
    ['stale approval', () => { a.metadata.expires_at = now.toISOString() }],
    ['synthetic approval', () => { a.metadata.evidence_kind = 'synthetic' }],
    ['scope drift', () => { a.metadata.scope_sha256 = sha256('other') }],
    ['failed protected read', () => { fail = 'agent_run_artifacts' }],
    ['calendar race', () => { race = true }],
  ] as const)('blocks %s', async (_, change) => {
    change()
    const result = await sweep()
    expect(result.preparation_count).toBe(0)
    expect(result.preparation_blocked_count).toBe(1)
    expect(c.metadata.publish_preparation?.status).not.toBe('ready')
    expect(JSON.stringify(result)).not.toContain('private database error')
  })

  it('rejects metadata alone, an expired refresh and a changed queue even after a good sweep', async () => {
    await sweep()
    expect(projectReleaseAutomation(join() as ReleaseAutomationRow, now).state).toBe('blocked')
    c.metadata.jit_refresh_expires_at = now.toISOString()
    expect((await projection()).state).toBe('blocked')
    c.metadata.jit_refresh_expires_at = expires
    q.updated_at = now.toISOString()
    expect((await projection()).state).toBe('blocked')
  })
})

describe('recomputation even with a matching protected snapshot digest', () => {
  function check(data: Row, score = 80) {
    const policy = { ...a.metadata, snapshot_sha256: fingerprint(data), id: approval, decided_by_user_id: owner, decided_at: decision }
    return measuredImageBlocker(data, policy as OwnerDecision, r.source_url, score)
  }
  it('passes at 75 and rejects lower scores even when a saved score is higher', () => {
    const data = snapshot()
    data.comparables.push(observation(6, 1), observation(7, 2), observation(8, 80))
    expect(check(data, 75)).toBeNull()
    data.comparables[0] = observation(1, 90)
    expect(check(data, 100)).toContain('below 75')
  })
  it.each([
    ['lifetime', (d: Row) => { d.candidate.raw_response.analytics.scope = 'lifetime' }],
    ['public counts', (d: Row) => { d.candidate.raw_response.analytics.origin = 'public' }],
    ['directional', (d: Row) => { d.comparables[0].observation_grade = 'directional' }],
    ['wrong grade', (d: Row) => { d.baseline_sources[0].observation_grade = 'directional' }],
    ['shifted window', (d: Row) => { d.candidate.observation_window.start = observed }],
    ['zero impressions', (d: Row) => { d.candidate.raw_response.analytics.impressions = 0 }],
    ['duplicate object', (d: Row) => { d.comparables[4] = d.candidate }],
    ['four comparisons', (d: Row) => d.comparables.pop()],
    ['wrong approval', (d: Row) => { d.candidate.policy.approval.receipt_id = randomUUID() }],
    ['stale policy', (d: Row) => { d.candidate.policy.expires_at = version }],
    ['missing baseline', (d: Row) => { d.baselines = [] }],
    ['changed contributions', (d: Row) => { d.baselines[0].contributions[0].metric_value++ }],
    ['unattributable contribution', (d: Row) => { d.baseline_sources.pop() }],
    ['wrong audience', (d: Row) => { d.comparables[0].audience.subscribers_or_followers = 5e6 }],
    ['different account', (d: Row) => { d.comparables[0].account_id = 'other' }],
    ['wrong cohort', (d: Row) => { d.comparables[0].cohort_id = 'other' }],
    ['test data', (d: Row) => { d.candidate.is_test_data = true }],
    ['synthetic', (d: Row) => { d.candidate.provenance.method = 'synthetic' }],
    ['API source', (d: Row) => { d.candidate.provenance.method = 'api_response' }],
    ['failed privacy', (d: Row) => { d.candidate.rights.privacy_cleared = false }],
    ['changed denominator', (d: Row) => { d.candidate.raw_response.analytics.impressions++ }],
  ] as const)('leaves %s unscored', (_, change) => {
    const data = snapshot()
    change(data)
    expect(check(data)).toContain('Unscored')
  })
})

it.each(['https://other.test/a.png', 'https://amadutown.com/a%20b.png', 'https://amadutown.com/a.png?x',
  'https://amadutown.com/../a.png', 'https://amadutown.com@other.test/a.png'])('rejects noncanonical media %s', async url => {
  q.image_url = c.metadata.visual_asset_binding.primary_asset = url
  bindLegacy()
  expect(await sweep()).toMatchObject({ preparation_count: 0, preparation_blocked_count: 1 })
})

it('stages an independently signed replacement and retires only untouched reminders before five new reviews, approval and readback', async () => {
  vi.useRealTimers()
  const dir = mkdtempSync(pathJoin(realpathSync(tmpdir()), 'qualification-'))
  const pg = new PGlite()
  try {
    legacyDraft()
    const caption = q.post_text + '\n', image = q.image_url
    q.post_text = topic.metadata.channel_lanes.linkedin.draft_packet.fields.post_text = 'Prior approved draft.'
    q.image_url = null
    receipt = pinSource(c, q, topic)
    const priorPacket = randomUUID()
    topic.metadata.research_packet_ids = [priorPacket]
    topic.metadata.insight.approved_research_patterns = [
      { packet_id: priorPacket, platform: 'linkedin', retrieved_at: '2026-10-10T01:00:00Z', pattern_status: 'usable_framework' },
    ]
    priorPair = historicalPair()
    priorPair.calendar.campaign_phase = 'teach'
    const { db: store, reminders } = await createDatabase(pg, owner, {
      social_content_calendar_items: [c, priorPair.calendar], social_content_queue: [q, priorPair.queue],
      agent_work_items: [topic, work], social_content_research_packets: [r], social_topic_source_receipts: [receipt],
    }, priorPair.calendar)
    const current = async () => ({
      c: await byId(store, 'social_content_calendar_items', calendarId), q: await byId(store, 'social_content_queue', id),
      topic: await byId(store, 'agent_work_items', topicId), work: await byId(store, 'agent_work_items', workId),
    })
    const original = await current()
    const { intake, prepareReviews, save, spec, proposal, grant, dateReceipt } = protectedFiles(dir, original, r, a, artifact, caption, image)
    expect(() => intake(undefined, {}, false)).toThrow()
    expect(() => intake(undefined, { expires_at: '2026-12-15T11:59:00Z' })).toThrow()
    expect(() => intake(undefined, { rights_cleared: false })).toThrow()
    expect(() => intake(undefined, { history_sha256: sha256('different') })).toThrow()
    expect(() => intake(undefined, { original_export_sha256: sha256('substituted') })).toThrow()
    const altered = structuredClone(artifact.metadata)
    altered.candidate.raw_response.extra = 'Unapproved field'
    expect(() => intake(undefined, { history_sha256: save('measurements.json', altered) })).toThrow()
    delete altered.candidate.raw_response.extra
    altered.candidate.policy.expires_at = slot
    expect(() => intake(undefined, { history_sha256: save('measurements.json', altered) })).toThrow()
    save('measurements.json', artifact.metadata)
    for (const change of [{ post_sha256: sha256(caption.trim()) }, { alt_text: spec.alt_text.trim() }, { image_sha256: sha256('x') }]) {
      expect(() => intake(undefined, { request_sha256: save('request.json', { ...spec, ...change }) })).toThrow()
    }
    save('request.json', spec)
    for (const change of [{ queue: randomUUID() }, { source_commit: proposal.commit }, { external_execution: true }]) {
      expect(() => intake(undefined, { proposal_sha256: save('proposal.json', { ...proposal, ...change }) })).toThrow()
    }
    save('proposal.json', proposal)
    const { w, run: oldRun } = reminders[0]
    const check = async () => qualify(store, intake())
    await expect(qualify(store, intake(undefined, { date_transition_sha256: null }))).rejects.toThrow(/date authorization/)
    await expect(qualify(store, intake(undefined, { date_transition_sha256: dateReceipt({ prior_sha256: sha256('different') }) })))
      .rejects.toThrow(/date authorization/)
    expect(() => intake(undefined, { date_transition_sha256: dateReceipt({ handoff_id: randomUUID() }) })).toThrow()
    dateReceipt({})
    await expect(qualify(store, intake(undefined, { replacement_sha256: null }))).rejects.toThrow(/copy/)
    for (const change of [{ rebind: false }, { retire_reminders: false }]) {
      await expect(qualify(store, intake(undefined, { request_sha256: save('request.json', { ...spec, ...change }) }))).rejects.toThrow()
    }
    save('request.json', spec)
    const dry = await check()
    expect(dry).toMatchObject({ committed: false, external_execution: false })
    expect(await current()).toEqual(original)
    expect((await check()).plan_sha256).toBe(dry.plan_sha256)
    expect((await byId(store, 'agent_work_items', w.id)).status).toBe('queued')
    const admin = readStore(store)
    const { reminderTrace } = await import('@/lib/linkedin-calendar-reminders')
    const pending = await Promise.all(reminders.map(item => byId(store, 'agent_work_items', item.w.id)))
    expect(await reminderTrace(admin, priorPair.calendar, pending, now, owner, 'terminal')).toBeNull()
    expect(await reminderTrace(admin, priorPair.calendar, [pending[0], pending[0]], now, owner, 'before-closure')).toBeNull()
    for (const [statement, params] of [
      ['insert into agent_work_items(id,active_run_id) values($1,$2)', [randomUUID(), oldRun.id]],
      ['insert into agent_approvals(id,run_id) values($1,$2)', [randomUUID(), oldRun.id]],
      ['insert into agent_handoffs(id,work_item_id) values($1,$2)', [randomUUID(), w.id]],
      ['insert into cost_events values($1,$2)', [randomUUID(), oldRun.id]],
      ['insert into agent_work_items(id,dependency_ids) values($1,array[$2::uuid])', [randomUUID(), w.id]],
      ["update agent_run_events set metadata='{}' where event_type='run_started'", []],
      ["update agent_run_events set occurred_at='2030-01-01T12:00:00Z' where event_type='agent_work_item_created'", []],
      ["delete from agent_run_events where event_type='agent_work_item_created'", []],
    ] as const) {
      await pg.exec('begin')
      try {
        await pg.query(statement, [...params])
        expect(await reminderTrace(admin, priorPair.calendar, pending, now, owner, 'before-closure')).toBeNull()
      } finally {
        await pg.exec('rollback')
      }
    }
    await pg.query('insert into agent_run_steps values ($1,$2)', [randomUUID(), oldRun.id])
    await expect(check()).rejects.toThrow()
    await pg.exec('delete from agent_run_steps')
    await pg.query("update agent_work_items set status='assigned' where id=$1", [w.id])
    await expect(check()).rejects.toThrow()
    await pg.query("update agent_work_items set status='queued' where id=$1", [w.id])
    await pg.query("update agent_runs set current_step='claimed' where id=$1", [oldRun.id])
    await expect(check()).rejects.toThrow()
    await pg.query("update agent_runs set current_step='stale' where id=$1", [oldRun.id])
    await expect(qualify(store, intake(sha256('different-plan')))).rejects.toThrow()
    const stage = intake(dry.plan_sha256)
    // A late failure must roll back both dispositions and the changed draft.
    await pg.exec('alter table agent_run_artifacts add constraint fail_insert check (false)')
    await expect(qualify(store, stage)).rejects.toThrow()
    expect(await current()).toEqual(original)
    expect((await pg.query('select * from linkedin_calendar_work_dispositions')).rows).toHaveLength(0)
    await pg.exec('alter table agent_run_artifacts drop constraint fail_insert')
    expect(await qualify(store, stage)).toMatchObject({ committed: true })
    await expect(qualify(store, stage)).rejects.toThrow()
    await expect(pg.query("update agent_work_items set status='queued' where id=$1", [w.id])).rejects.toThrow(/Retired/)
    await expect(pg.query("update agent_runs set status='queued' where id=$1", [oldRun.id])).rejects.toThrow(/Retired/)
    await expect(pg.exec('delete from linkedin_calendar_work_dispositions')).rejects.toThrow(/Immutable/)
    const saved = await current()
    expect(saved.q.post_text).toBe(caption)
    expect(saved.topic.metadata.prior_linkedin_lane).toEqual(original.topic.metadata.channel_lanes.linkedin)
    expect(saved.topic.metadata.research_packet_ids).toEqual([r.id])
    expect(saved.topic.metadata.prior_linkedin_research.research_packet_ids).toEqual([priorPacket])
    expect(saved.topic.metadata.prior_linkedin_research.approved_research_patterns).toEqual(original.topic.metadata.insight.approved_research_patterns)
    expect(saved.q.rag_context.source_receipts[0].approved_at).toBe(receipt.approved_at)
    expect(saved.c.metadata.proposal_manifest_sha256).toBe(grant.proposal_sha256)
    expect(saved.c.scheduled_for).toBe(slot)
    expect(saved.q.scheduled_for).toBeNull()
    expect(JSON.stringify(saved.c)).not.toContain(account)
    expect((await pg.query('select * from agent_approvals')).rows).toHaveLength(0)
    expect((await pg.query('select * from social_calendar_review_results')).rows).toHaveLength(0)
    prepareReviews(saved.c, saved.q)
    await pg.exec("set test.clock='2026-12-15T11:40:00Z'")
    expect(() => intake(undefined, { issued_at: '2026-12-15T10:04:00Z' })).toThrow()
    const registration = await check()
    const apply = intake(registration.plan_sha256)
    expect(apply.packet!.binding.source_manifest_sha256).not.toBe(grant.proposal_sha256)
    await pg.query("update social_content_queue set post_text='drifted' where id=$1", [id])
    await expect(qualify(store, apply)).rejects.toThrow()
    await pg.query('update social_content_queue set post_text=$1 where id=$2', [caption, id])
    await pg.query("update agent_run_artifacts set created_at='2026-12-15T11:39:00Z' where id=$1", [artifact.id])
    await expect(qualify(store, apply)).rejects.toThrow()
    await pg.query('update agent_run_artifacts set created_at=$1 where id=$2', [saved.q.updated_at, artifact.id])
    expect(await qualify(store, apply)).toMatchObject({ committed: true, external_execution: false })
    await expect(qualify(store, apply)).rejects.toThrow()
    const records = async (table: string) => (await pg.query<{ value: Row }>('select to_jsonb(t) as value from ' + table + ' t')).rows.map(row => row.value)
    ;({ c, q, topic, work } = saved)
    ;[a] = await records('agent_approvals')
    ;[artifact] = await records('agent_run_artifacts')
    reviews = (await records('social_calendar_review_results')).sort((a, b) => a.position - b.position)
    expect(reviews).toHaveLength(5)
    expect(a.decided_at).toBe('2026-12-15T11:30:00+00:00')
    priorPair = { calendar: await byId(store, 'social_content_calendar_items', priorPair.calendar.id),
      queue: await byId(store, 'social_content_queue', priorPair.queue.id) }
    related.agent_work_items = (await records('agent_work_items')).filter(item => item.source_id === priorPair!.calendar.id)
    for (const table of ['agent_runs', 'agent_run_events', 'linkedin_calendar_work_dispositions']) related[table] = await records(table)
    vi.useFakeTimers()
    vi.setSystemTime(now)
    expect(await sweep()).toMatchObject({ preparation_count: 1 })
    expect((await projection()).state).toBe('ready for human review')
    expect(await sweep()).toMatchObject({ preparation_count: 0, preparation_blocked_count: 0 })
    expect(writes).toHaveLength(1)
    const savedDisposition = structuredClone(related.linkedin_calendar_work_dispositions)
    related.linkedin_calendar_work_dispositions[0].prior_sha256 = sha256('drift')
    expect((await projection()).state).toBe('blocked')
    related.linkedin_calendar_work_dispositions = savedDisposition
    related.agent_run_steps = [{ id: randomUUID(), run_id: oldRun.id }]
    expect((await projection()).state).toBe('blocked')
    related.agent_run_steps = []
    related.agent_work_items[0].status = 'queued'
    expect((await projection()).state).toBe('blocked')
    related.agent_work_items[0].status = 'cancelled'
    receipt.observed_at = '2026-12-15T06:00:00Z'
    expect((await projection()).state).toBe('blocked')
    receipt.observed_at = receipt.approved_at
    receipt.approved_at = '2026-12-15T08:00:00Z'
    expect((await projection()).state).toBe('blocked')
    receipt.approved_at = '2026-12-15T07:00:00Z'
    expect((await projection()).state).toBe('ready for human review')
    a.status = 'cancelled'
    expect((await projection()).state).toBe('blocked')
    expect(await sweep()).toMatchObject({ preparation_count: 0, preparation_blocked_count: 1 })
  } finally {
    vi.useRealTimers()
    await pg.close()
    rmSync(dir, { recursive: true, force: true })
  }
}, 30_000)
