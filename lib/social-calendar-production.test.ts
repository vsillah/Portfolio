// @vitest-environment node
import sharp from 'sharp'
import { PGlite } from '@electric-sql/pglite'
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createOpenBrainProposal, recordOpenBrainSource, reviewOpenBrainProposal } from './open-brain'
import { localSocialProjection } from '../scripts/social-open-brain-store'
import { attachAgentArtifact } from './agent-run'
import { makeSyntheticFacebookEvidence } from './__fixtures__/facebook-evidence'
import { authorizeCalendarDraftHandoff } from './social-content-calendar-handoff'
import { generateKeyPairSync, randomUUID } from 'node:crypto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { buildCalendarCreativeBinding, fingerprint, REVIEW_SEQUENCE, REVIEW_VERSION, sha256 } from './social-calendar-five-reviews'
import { brainCitation, brainProjection, SOCIAL_SCOPE } from './social-open-brain'
import { assessSavedCalendarReview, calendarReviewBlocker, campaignCalendarReviews, workReviewAllowed } from './social-calendar-review-gate'
import { advanceProduction } from '../scripts/social-calendar-production-worker'
import { POST as recordResearch } from '@/app/api/admin/social-content/intelligence/research-packets/route'
import { POST as reviewResearch, PATCH as inspectResearch } from '@/app/api/admin/social-content/intelligence/research-packets/[id]/review/route'
import { POST as createSlot } from '@/app/api/admin/social-content/calendar/route'
import { PATCH as bindSlot } from '@/app/api/admin/social-content/calendar/[id]/route'
import { POST as authorize } from '@/app/api/admin/social-content/calendar/[id]/authorize/route'
import { coordinateAuthorizedDraft, resumeFacebookProduction } from './social-calendar-coordination'
import { COORDINATION, type ProductionReference } from './social-calendar-production'
import { FACEBOOK_MEDIA, facebookMediaBinding } from './social-calendar-production-media'
import { prepareManualCopyUpdate, prepareSocialImageAttachment, socialCopyVersion } from './social-copy-revision'
import { supabaseAdmin } from './supabase'
import { GET as topics, PATCH as selectTopic } from '@/app/api/admin/social-content/topic-backlog/route'
import { GET as scan } from '@/app/api/cron/social-topic-backlog/route'

const mocks = vi.hoisted(() => ({ budget: vi.fn(), loadEvidence: vi.fn(), evidence: vi.fn(), download: vi.fn(), auth: vi.fn(), dispatch: vi.fn(), rpc: vi.fn(), from: vi.fn(), model: vi.fn(), create: vi.fn(), list: vi.fn(), get: vi.fn(), update: vi.fn() }))
vi.mock('server-only', () => ({}))
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: { from: mocks.from, rpc: mocks.rpc,
  storage: { from: (bucket: string) => { expect(bucket).toBe('social-content'); return { download: mocks.download } } } } }))
vi.mock('./social-facebook-evidence', () => ({
  verifyFacebookEvidence: mocks.evidence,
  loadFacebookResearchEvidence: mocks.loadEvidence,
}))
vi.mock('../scripts/social-calendar-budget', async importOriginal => ({
  ...await importOriginal<typeof import('../scripts/social-calendar-budget')>(),
  assertCalendarBudget: mocks.budget,
}))
vi.mock('../scripts/social-calendar-role-model', () => ({ completeRole: mocks.model }))
vi.mock('./social-calendar-role-transport', () => ({ dispatchCalendarRole: mocks.dispatch }))
vi.mock('@/lib/agent-work-items', () => ({
  createAgentWorkItem: mocks.create, listAgentWorkItems: mocks.list, getAgentWorkItem: mocks.get, updateAgentWorkItemMetadata: mocks.update,
}))
vi.mock('@/lib/auth-server', () => ({ verifyAdmin: mocks.auth, isAuthError: () => false }))

type Row = Record<string, any>
let tables: Record<string, Row[]>
let calendar: Row, queue: Row, work: Row
const now = () => new Date().toISOString()
const step = () => vi.setSystemTime(Date.now() + 1000)
const keys = REVIEW_SEQUENCE.map(() => generateKeyPairSync('ed25519'))
const outputs = [
  { objective: 'Explain ownership', audience: 'Operators', limits: 'No claims about savings' },
  { receipt_id: '', evidence: 'records handoffs', finding: 'Each change has an owner.', claim_boundary: 'No performance claims' },
  { post_text: 'Who takes over when a draft changes?', rationale: 'Start with ownership.' },
  { narrative_direction: 'Keep the ownership example first.', decision: 'accept' },
  { challenge: 'Is a performance claim implied?', resolution: 'No measured benefit is stated.', decision: 'accept' },
]
const source = () => tables.social_topic_source_receipts[0]
function query(table: string) {
  const filters: ((r: Row) => boolean)[] = []
  let patch: Row | null = null, single = false, created: Row | null = null
  function run() {
    const records = tables[table] ?? []
    let data = records.filter(row => filters.every(test => test(row)))
    if (created) {
      const record = { id: randomUUID(), created_at: now(), started_at: now(), updated_at: now(), ...created }
      records.push(record)
      data = [record]
    }
    if (patch) for (const r of data) Object.assign(r, structuredClone(patch))
    return { data: structuredClone(single ? data[0] ?? null : data), error: null }
  }
  const q = {
    select: () => q, limit: () => q, order: () => q, or: () => q,
    contains: (k: string, subset: Row) => {
      filters.push(row => Object.entries(subset).every(([key,value]) => row[k]?.[key] === value))
      return q
    },
    is: (k: string, value: null) => q.eq(k, value),
    in: (k: string, values: string[]) => { filters.push(r => values.includes(r[k])); return q },
    eq: (k: string, value: unknown) => {
      filters.push(r => k === 'outcome' ? fingerprint(r.outcome) === fingerprint(JSON.parse(String(value)))
        : k.split('->>').reduce((row, field) => row?.[field], r) === value)
      return q
    },
    insert: (row: Row) => { created = row; return q },
    update: (row: Row) => { patch = row; return q },
    single: () => { single = true; return run() }, maybeSingle: () => { single = true; return run() },
    then: (resolve: (value: unknown) => void) => resolve(run()),
  }
  return q
}
function seedCalendar() {
  const proof = brainProjection({ label: 'Portfolio', scope: SOCIAL_SCOPE, approved: now(), observed: now(),
    product: 'portfolio', approver: randomUUID(), summary: 'The project records handoffs.', source_sha256: sha256('source'),
    decision_sha256: sha256('decision'), artifact_sha256: sha256('artifact') }, new Date())
  outputs[1].receipt_id = proof.receipt_id
  const authorized_by = randomUUID()
  const id = randomUUID(), cid = randomUUID(), wid = randomUUID()
  const scheduled_for = '2026-12-18T12:00:00Z'
  queue = { id, platform: 'linkedin', status: 'draft', target_platforms: ['linkedin'], content_format: 'text_only',
    updated_at: now(), post_text: 'Seed', rag_context: { source: 'social_content_calendar_authorization', calendar_item_id: cid } }
  calendar = { id: cid, authorization_status: 'authorized', social_content_id: id, due_status: 'planned',
    campaign_id: null, channel: 'linkedin', scheduled_for, metadata: { authorized_by, draft_handoff_only: true, external_execution_enabled: false,
      platform_draft_handoff: { status: 'queued', social_content_id: id, work_item_id: wid } } }
  work = { id: wid, source_id: cid, source_type: 'social_content_calendar_authorization', status: 'queued',
    metadata: { authorized_by, source_receipts: [brainCitation(proof)],
      calendar_item_id: cid, social_content_id: id, campaign_id: null, scheduled_for, draft_handoff_only: true,
      channel: 'linkedin', external_execution_enabled: false } }
  tables = {
    social_open_brain_projection: [{ scope: SOCIAL_SCOPE, checked_at: now(), pins: { [proof.receipt_id]: fingerprint(proof) } }],
    social_topic_source_receipts: [proof], social_content_calendar_items: [calendar], social_content_queue: [queue],
    agent_registry: REVIEW_SEQUENCE.map((key, i) => ({ key, id: randomUUID(), active: true, runtime: i % 2 ? 'n8n' : 'codex' })),
    agent_work_items: [work], agent_runs: [], agent_handoffs: [], agent_run_artifacts: [], agent_run_events: [],
    social_content_publishes: [], social_calendar_review_results: [], social_content_platform_submission_receipts: [],
  }
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(vi.getRealSystemTime() - 120_000))
  mocks.from.mockImplementation(query)
  mocks.auth.mockResolvedValue({ user: { id: 'operator' } })
  vi.stubEnv('SOCIAL_AGENT_PUBLIC_KEYS', JSON.stringify(Object.fromEntries(REVIEW_SEQUENCE.map((key, i) =>
    [key, keys[i].publicKey.export({ format: 'pem', type: 'spki' })]))))
  seedCalendar()
  mocks.model.mockImplementation(async req => {
    const data = JSON.parse(req.userPrompt)
    const i = data.prior.length
    expect(data.source.receipt_id).toBe(source().receipt_id)
    expect(data.prior.map((r: Row) => r.output)).toEqual(outputs.slice(0, i))
    step()
    return { model: 'synthetic', provider: 'openai', content: JSON.stringify(outputs[i]) }
  })
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs() })

function advance(ref: ProductionReference | null, i: number) {
  step()
  vi.stubEnv('SOCIAL_AGENT_RUNTIME', ref?.coordination_id ? (i < 3 ? 'n8n' : 'codex') : (i % 2 ? 'n8n' : 'codex'))
  return advanceProduction(calendar.id, source().receipt_id, ref, REVIEW_SEQUENCE[i],
    String(keys[i].privateKey.export({ type: 'pkcs8', format: 'pem' })), 'synthetic')
}
async function produce() {
  let ref: ProductionReference | null = null
  for (let i = 0; i < 5; i++) {
    if (i === 3) {
      step()
      Object.assign(queue, prepareManualCopyUpdate({ current: queue as { id: string },
        patch: { post_text: tables.agent_run_artifacts[2].metadata.output.post_text },
        expectedVersion: socialCopyVersion(queue), actor: 'synthetic', now: now() }))
    }
    ref = await advance(ref, i)
  }
  return ref!
}
function review(production?: ProductionReference, media?: string) {
  const binding = buildCalendarCreativeBinding(calendar, queue, { production,
    media_sha256s: media ? [media] : [], alt_texts: media ? [queue.rag_context.alt_text] : [],
    review_mp4_sha256: sha256('walkthrough'), source_commit: 'a'.repeat(40), source_manifest_sha256: sha256('manifest') })
  tables.social_calendar_review_results = REVIEW_SEQUENCE.map((agent_key,i) => {
    step()
    return { calendar_item_id: calendar.id, social_content_id: queue.id, content_updated_at: queue.updated_at,
      version: REVIEW_VERSION, position: i+1, binding, review: { agent_key, run_id: randomUUID(), completed_at: now(),
        creative_sha256: binding.creative_sha256, decision: 'passed', result_sha256: sha256('formal' + i),
        predecessor_sha256: i ? sha256('formal' + (i-1)) : null } }
  })
}
const check = () => calendarReviewBlocker(supabaseAdmin, queue.id)
it('executes the five actual role dispatches, saves the generated text, then requires five distinct later formal reviews', async () => {
  const ref = await produce()
  expect(mocks.model).toHaveBeenCalledTimes(5)
  expect(tables.agent_handoffs.map(r => r.to_agent_key)).toEqual(REVIEW_SEQUENCE)
  expect(tables.agent_runs.map(r => r.runtime)).toEqual(['codex','n8n','codex','n8n','codex'])
  expect(await check()).toBeTruthy()
  review()
  expect(await check()).toMatch(/production/)
  review(ref)
  expect(await check()).toBeNull()
  expect((await campaignCalendarReviews(supabaseAdmin, [queue], new Date())).get(calendar.id)?.blocker).toBeNull()
  expect(await workReviewAllowed(supabaseAdmin, { id: work.id, metadata: work.metadata })).toBe(true)
  // Existing campaign preparation claims and completes the same work item.
  work.updated_at = now()
  work.metadata.rolling_review_claims = { linkedin: { status: 'preparing' } }
  expect(await check()).toBeNull()
  work.status = 'ready_for_review'
  work.metadata.channel_lanes = { linkedin: { status: 'in_review' } }
  work.metadata.rolling_review = { linkedin: { status: 'in_review' } }
  work.metadata.side_effects = { publish: false }
  expect(await check()).toBeNull()
  const all = structuredClone(tables)
  const corruptions: ((tables: Record<string, Row[]>) => void)[] = [
    t => { t.agent_runs[1].metadata.upload_enabled = true }, t => { t.agent_handoffs[2].metadata.publish_enabled = true },
    t => { t.agent_runs[0].trigger_source = 'other' }, t => { t.agent_handoffs[2].completed_at = null },
    t => { t.agent_handoffs[1].idempotency_key = 'other' }, t => { t.agent_run_artifacts[1].idempotency_key = 'other' },
    t => { t.agent_runs[0].status = 'cancelled' }, t => { t.agent_registry[1].active = false },
    t => { t.agent_runs[1].runtime = 'codex' }, t => { t.agent_registry[0].runtime = 'n8n' },
    t => { t.agent_run_artifacts[1].metadata.output.finding = 'Changed' }, t => { t.agent_run_artifacts.pop() },
    t => { t.agent_run_artifacts[2].metadata.signature = t.agent_run_artifacts[1].metadata.signature },
    t => { t.agent_handoffs[3].from_agent_key = 'chief-of-staff' }, t => { t.agent_work_items[0].status = 'cancelled' },
    t => { t.agent_work_items[0].metadata.new_source = true }, t => { t.social_open_brain_projection[0].pins = {} },
    t => { t.social_topic_source_receipts[0].approved_summary = 'Replacement' },
    t => { t.social_calendar_review_results[0].review.run_id = ref.run_ids[0] },
    t => { t.social_calendar_review_results[0].review.completed_at = t.agent_runs[4].completed_at },
    t => { t.social_calendar_review_results[0].binding.review_mp4_sha256 = sha256('changed') },
    t => { t.social_content_queue[0].post_text = 'Changed' },
    t => { t.social_content_calendar_items[0].due_status = 'cancelled' },
  ]
  for (const corrupt of corruptions) {
    tables = structuredClone(all)
    corrupt(tables)
    expect(await check(), String(corrupt)).toBeTruthy()
    expect((await assessSavedCalendarReview(supabaseAdmin, tables.social_content_calendar_items[0],
      tables.social_content_queue[0], tables.social_calendar_review_results, new Date())).blocker).toBeTruthy()
  }
  tables = all
  step()
  queue = tables.social_content_queue[0]
  queue.updated_at = now()
  review(ref)
  expect(await check()).toBeTruthy()
})
it('does not dispatch on replay, wrong role, held work or an unsaved generation', async () => {
  await expect(advance(null, 1)).rejects.toThrow()
  const first = await advance(null, 0)
  await expect(advance(null, 0)).rejects.toThrow()
  expect(mocks.model).toHaveBeenCalledTimes(1)
  const third = await advance(await advance(first, 1), 2)
  await expect(advance(third, 3)).rejects.toThrow(/Save/)
  tables.social_content_publishes.push({ status: 'cancelled', content_id: queue.id })
  await expect(advance(third, 3)).rejects.toThrow()
  expect(mocks.model).toHaveBeenCalledTimes(3)
})
it('never treats a challenge rejection as a completed production handoff', async () => {
  const original = outputs[4].decision
  try {
    outputs[4].decision = 'block'
    await expect(produce()).rejects.toThrow()
    expect(tables.agent_runs[4].status).toBe('failed')
    expect(tables.agent_handoffs).toHaveLength(4)
  } finally { outputs[4].decision = original }
})
it('only inherits citations from the matching available topic on this channel', async () => {
  const topic = { id: randomUUID(), source_type: 'other', status: 'proposed',
    metadata: { coverage_report: { status: 'ready' }, source_receipts: work.metadata.source_receipts,
      channel_lanes: { linkedin: { selected_for_content_id: queue.id } } } }
  tables.agent_work_items.push(topic)
  calendar.agent_work_item_id = work.metadata.agent_work_item_id = queue.rag_context.linked_agent_work_item_id = topic.id
  delete work.metadata.source_receipts
  await expect(advance(null, 0)).rejects.toThrow()
  topic.source_type = 'social_topic_trigger'
  topic.metadata.channel_lanes.linkedin.selected_for_content_id = randomUUID()
  await expect(advance(null, 0)).rejects.toThrow()
  topic.metadata.channel_lanes.linkedin.selected_for_content_id = queue.id
  topic.metadata.coverage_report.status = 'blocked'
  await expect(advance(null, 0)).rejects.toThrow()
  expect(mocks.model).not.toHaveBeenCalled()
  topic.metadata.coverage_report.status = 'ready'
  review(await produce())
  expect(await check()).toBeNull()
  topic.status = 'cancelled'
  expect(await check()).toBeTruthy()
})
it('blocks empty, stale and unattributed backlog rows independently, including PATCH and cron dry runs', async () => {
  const { receipt_id, source_id, source_kind, approval_status, approved_at, approved_by, privacy_classification,
    provenance, summary_sha256, raw_content_included } = source()
  const receipt = { receipt_id, source_id, source_kind, approval_status, approved_at, approved_by, privacy_classification,
    provenance, summary_sha256, raw_content_included, product_ids: ['portfolio'] }
  const item = (rows: Row[], report = { status: 'ready', blockers: [] as string[] }) => ({
    id: randomUUID(), source_type: 'social_topic_trigger', metadata: { source_receipts: rows, coverage_report: report },
  })
  const stale = item([{ ...receipt, source_id: 'wrong' }])
  mocks.list.mockResolvedValue([stale, item([receipt]), item([], { status: 'blocked', blockers: ['Restore product coverage.'] })])
  const request = () => new NextRequest('http://localhost/')
  const mixed = await (await topics(request())).json()
  expect(mixed.coverage_report.status).toBe('ready')
  expect(mixed.items.map((r: Row) => r.selectable)).toEqual([false,true,false])
  expect(mixed.items[2].blockers).toEqual(['Restore product coverage.'])
  mocks.get.mockResolvedValue(stale)
  const patch = await selectTopic(new NextRequest('http://localhost/', { method: 'PATCH', body: JSON.stringify({ id: stale.id }) }))
  expect(patch.status).toBe(409)
  expect(mocks.update).not.toHaveBeenCalled()
  mocks.list.mockResolvedValue([])
  expect((await (await topics(request())).json()).coverage_report.status).toBe('blocked')
  tables.social_open_brain_projection[0].pins = {}
  vi.stubEnv('CRON_SECRET', 'synthetic')
  const result = await scan(new NextRequest('http://localhost/?dry_run=1', { headers: { authorization: 'Bearer synthetic' } }))
  expect(await result.json()).toMatchObject({ readiness: 'blocked', source_counts: { open_brain: 0 } })
  expect(mocks.model).not.toHaveBeenCalled()
})
it.each([
  ['platform', () => { queue.platform = 'facebook' }],
  ['targets', () => { queue.target_platforms.push('facebook') }],
  ['calendar mismatch', () => { queue.rag_context.calendar_item_id = randomUUID() }],
  ['handoff cancellation', () => { calendar.metadata.platform_draft_handoff.status = 'cancelled' }],
  ['superseded slot', () => { calendar.metadata.superseded_by_agentified_packet = true }],
  ['upload enabled', () => { work.metadata.upload_enabled = true }],
  ['publish enabled', () => { work.metadata.side_effects = { publish: true } }],
  ['unbound source', () => { delete work.metadata.source_receipts }],
  ['different source', () => { work.metadata.source_receipts[0].receipt_id = sha256('another') }],
  ['wrong owner', () => { work.metadata.authorized_by = randomUUID() }],
  ['competing work', () => { calendar.metadata.work_item_id = randomUUID() }],
  ['held release', () => { queue.rag_context.platform_submission_gate = { status: 'uncertain' } }],
  ['inactive registry', () => { tables.agent_registry[3].active = false }],
  ['unapproved runtime', () => { tables.agent_registry[0].runtime = 'n8n' }],
] as const)('rejects %s before a model call', async (_name, mutate) => {
  mutate()
  await expect(advance(null, 0)).rejects.toThrow()
  expect(mocks.model).not.toHaveBeenCalled()
  expect(tables.agent_runs).toHaveLength(0)
})
it('carries local public approval through calendar authorization, Agent Ops and the saved-version prepare RPC exception', async () => {
  const root = mkdtempSync(join(tmpdir(), 'social-calendar-'))
  try {
    const owner = randomUUID()
    writeFileSync(join(root, 'asset.txt'), 'Synthetic asset')
    const evidence = await recordOpenBrainSource({ id: 'source', privacyTier: 'public_safe', kind: 'creative_project',
      title: 'Portfolio', path: 'asset.txt', summary: 'Local material', confidence: 1 }, root)
    const body = JSON.stringify({ scope: SOCIAL_SCOPE, product: 'portfolio', summary: 'The project records handoffs.',
      source_sha256: fingerprint(evidence), artifact_sha256: sha256('Synthetic asset') })
    const proposal = await createOpenBrainProposal({ kind: 'fact', title: 'Portfolio', body, privacyTier: 'public_safe',
      sourceIds: [evidence.id], reason: 'Synthetic' }, root)
    step()
    await reviewOpenBrainProposal(proposal.id, 'approved', 'Public summary', owner, root)
    const { rows } = localSocialProjection(root, root, owner, new Date())
    expect(rows.length).toBe(1)
    tables.social_topic_source_receipts = rows
    const receipt = rows[0]
    outputs[1].receipt_id = receipt.receipt_id
    tables.social_open_brain_projection = [{ scope: SOCIAL_SCOPE, pins: { [receipt.receipt_id]: fingerprint(receipt) }, checked_at: now() }]
    calendar.authorization_status = 'pending'
    calendar.metadata = { open_brain_receipt_id: receipt.receipt_id, source_receipts: [{ receipt_id: 'untrusted' }] }
    mocks.create.mockImplementation(async input => {
      Object.assign(work, { metadata: input.metadata, source_id: input.source.id, source_type: input.source.type, status: input.status })
      return work
    })
    await authorizeCalendarDraftHandoff(calendar.id, { user: { id: owner } })
    expect(work.metadata.source_receipts).toEqual([brainCitation(receipt)])
    const ref = await produce()
    review(ref)
    expect(await check()).toBeNull()
    step()
    const packet = { version: 'social-content-decision-review/v1', approval_id: randomUUID(), run_id: randomUUID(),
      work_item_id: randomUUID(), content_id: queue.id, content_updated_at: now(), current_gate: 'copy_review',
      source_content_updated_at: queue.updated_at }
    queue.updated_at = now()
    queue.rag_context.mobile_decision_review = packet
    const metadata = { external_execution: false, review_packet: structuredClone(packet) }
    tables.agent_approvals = [{ id: packet.approval_id, run_id: packet.run_id, approval_type: 'social_content_internal_review',
      status: 'pending', metadata }]
    tables.agent_work_items.push({ id: packet.work_item_id, active_run_id: packet.run_id, source_type: 'social_content_internal_review',
      source_id: queue.id, approval_id: packet.approval_id, status: 'ready_for_review', metadata })
    expect(await check()).toBeNull()
    tables.social_open_brain_projection[0].pins = {}
    expect(await check()).toMatch(/Open Brain/)
  } finally { rmSync(root, { recursive: true, force: true }) }
})

function stage() {
  const actor = calendar.metadata.authorized_by
  for (const key of ['VERCEL', 'VERCEL_ENV', 'VERCEL_TARGET_ENV', 'VERCEL_URL', 'SOCIAL_AGENT_SIGNING_KEY_FILE']) vi.stubEnv(key, undefined)
  vi.stubEnv('SOCIAL_CALENDAR_COORDINATION', 'staging')
  vi.stubEnv('SOCIAL_CALENDAR_TEST_MODE', '1')
  vi.stubEnv('NEXT_PUBLIC_APP_ENV', 'staging')
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://xxissfhcdjivuhxwjyhv.supabase.co')
  vi.stubEnv('SOCIAL_CALENDAR_TARGET_ID', calendar.id)
  vi.stubEnv('SOCIAL_CALENDAR_RECEIPT_ID', source().receipt_id)
  tables.agent_registry.forEach((r,i) => { r.runtime = i < 3 ? 'n8n' : 'codex' })
  Object.assign(calendar, { updated_at: now(), title: 'Ownership', campaign_phase: 'teach', authorization_status: 'pending',
    metadata: { open_brain_receipt_id: source().receipt_id } })
  queue.rag_context.authorized_by = actor
  queue.post_text = 'Calendar draft seed: Ownership\n\nCampaign phase: teach\n\nThis is an internal draft seed. Shaka/content agents should turn it into reviewed channel copy before any publish approval.'
  mocks.auth.mockResolvedValue({ user: { id: actor } })
  mocks.create.mockImplementation(async input => {
    Object.assign(work, { metadata: input.metadata, source_id: input.source.id, source_type: input.source.type, status: input.status })
    return work
  })
  mocks.dispatch.mockImplementation((role, ref) => advance(ref, REVIEW_SEQUENCE.indexOf(role)))
  mocks.rpc.mockImplementation(async (name, params) => {
    expect(name).toBe('staging_calendar_generated_copy')
    queue = tables.social_content_queue[0]
    if (!params.p_context) return { data: { id: queue.id, saved: false } }
    step()
    Object.assign(queue, { post_text: tables.agent_run_artifacts[2].metadata.output.post_text,
      rag_context: params.p_context, updated_at: now() })
    return { data: { id: queue.id, saved: true, updated_at: queue.updated_at } }
  })
  const input = { calendarId: calendar.id, workId: work.id, draftId: queue.id, actor, seed: queue.post_text }
  return {
    start: async () => (await authorize(new NextRequest('http://localhost/', { method: 'POST' }), { params: { id: calendar.id } })).json(),
    replay: () => coordinateAuthorizedDraft(input),
  }
}
async function enforceRealBudget() {
  const actual = await vi.importActual<typeof import('../scripts/social-calendar-budget')>('../scripts/social-calendar-budget')
  mocks.budget.mockImplementation(actual.assertCalendarBudget)
}

it('preserves pending authorization and rejects direct coordination under the real zero cap', async () => {
  const { replay } = stage()
  calendar.social_content_id = null
  tables.social_content_queue = []
  await enforceRealBudget()
  const original = structuredClone(tables)
  const response = await authorize(new NextRequest('http://localhost/', { method: 'POST' }), { params: { id: calendar.id } })
  expect(response.status).toBe(409)
  expect(await response.json()).toEqual({
    error: expect.stringContaining('$0'), production: { status: 'blocked' }, external_execution: false,
  })
  expect((await replay()).blocker).toContain('$0')
  expect(mocks.budget).toHaveBeenCalledTimes(2)
  expect(mocks.create).not.toHaveBeenCalled()
  expect(mocks.dispatch).not.toHaveBeenCalled()
  expect(mocks.model).not.toHaveBeenCalled()
  expect(mocks.rpc).not.toHaveBeenCalled()
  expect(tables).toEqual(original)
})

it('retains generic staging redaction for an unrelated budget lookup failure', async () => {
  const { start } = stage()
  mocks.budget.mockImplementationOnce(() => { throw Error('private detail') })
  expect(await start()).toEqual({
    error: 'Check staging host, pending authorization, current receipt and Agent Ops history before continuing.',
    production: { status: 'blocked' }, external_execution: false,
  })
  expect(calendar.authorization_status).toBe('pending')
  expect(mocks.create).not.toHaveBeenCalled()
})

it('blocks repeated individual worker attempts before accessing the draft or starting a run', async () => {
  facebook()
  await enforceRealBudget()
  const original = structuredClone(tables)
  mocks.from.mockClear()
  await expect(advance(null, 0)).rejects.toThrow(/\$0/)
  await expect(advance(null, 0)).rejects.toThrow(/\$0/)
  expect(mocks.from).not.toHaveBeenCalled()
  expect(mocks.model).not.toHaveBeenCalled()
  expect(mocks.create).not.toHaveBeenCalled()
  expect(tables).toEqual(original)
})

it('keeps a finalized Facebook media checkpoint untouched on competing zero-budget resumes', async () => {
  const { resume, ref } = await pauseFacebook()
  await attachFacebookImage(ref)
  await enforceRealBudget()
  const original = structuredClone(tables)
  mocks.from.mockClear()
  for (const result of await Promise.all([resume(), resume()])) {
    expect(result.status).toBe('blocked')
    expect(result.blocker).toContain('$0')
  }
  await expect(advance(ref, 3)).rejects.toThrow(/\$0/)
  expect(mocks.from).not.toHaveBeenCalled()
  expect(mocks.dispatch).toHaveBeenCalledTimes(3)
  expect(mocks.model).toHaveBeenCalledTimes(3)
  expect(mocks.rpc).toHaveBeenCalledTimes(2)
  expect(tables).toEqual(original)
})

it('uses the actual new calendar seed through automatic exact copy saving with no prior draft', async () => {
  const { start } = stage()
  calendar.social_content_id = null
  tables.social_content_queue = []
  const result = await start()
  expect(result.production.status).toBe('awaiting_independent_reviews')
  expect(tables.social_content_queue).toHaveLength(1)
  expect(queue.post_text).toBe(outputs[2].post_text)
  expect(queue.id).toBe(calendar.social_content_id)
  expect(work.metadata.social_content_id).toBe(queue.id)
  expect(await check()).toBeTruthy()
})

it('automatically saves only the verified generation on calendar authorization, with no replacement approval', async () => {
  const { start, replay } = stage()
  const response = await start()
  const [control, ...runs] = tables.agent_runs
  expect(response.production).toMatchObject({ status: 'awaiting_independent_reviews', run_id: control.id,
    content_updated_at: queue.updated_at })
  expect(control.kind).toBe(COORDINATION)
  expect(runs.map(r => r.runtime)).toEqual(['n8n','n8n','n8n','codex','codex'])
  expect(mocks.dispatch.mock.calls.map(c => c[0])).toEqual(REVIEW_SEQUENCE)
  expect(mocks.rpc).toHaveBeenCalledTimes(2)
  expect(queue.post_text).toBe(outputs[2].post_text)
  expect(queue.rag_context.generated_copy_provenance).toMatchObject({ run_id: runs[2].id,
    coordination_id: control.id, result_sha256: fingerprint(tables.agent_run_artifacts[2].metadata) })
  expect(queue.status).toBe('draft')
  expect(tables.agent_approvals).toBeUndefined()
  expect((await start()).production).toBeUndefined()
  expect((await replay()).status).toBe('blocked')
  expect(mocks.model).toHaveBeenCalledTimes(5)
  expect(await check()).toBeTruthy()
  review(control.outcome.production)
  const fifth = tables.social_calendar_review_results.pop()!
  expect(await check()).toBeTruthy()
  tables.social_calendar_review_results.push(fifth)
  expect(await check()).toBeNull()
  control.status = 'cancelled'
  expect(await check()).toBeTruthy()
  control.status = 'completed'
  queue.rag_context.generated_copy_provenance.run_id = randomUUID()
  expect(await check()).toBeTruthy()
})
it.each([
  ['wrong project', () => vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL','https://example.invalid')],
  ['preview', () => vi.stubEnv('VERCEL_ENV','preview')],
  ['wrong environment', () => vi.stubEnv('NEXT_PUBLIC_APP_ENV','production')],
  ['wrong receipt', () => { calendar.metadata.open_brain_receipt_id = 'coverage:' + 'a'.repeat(32) }],
  ['missing selection', () => { delete calendar.metadata.open_brain_receipt_id }],
  ['withdrawn selection', () => { tables.social_open_brain_projection[0].pins = {} }],
  ['expired authorization', () => { calendar.authorization_status = 'expired' }],
  ['cancelled slot', () => { calendar.due_status = 'cancelled' }],
  ['stale handoff', () => { calendar.metadata.platform_draft_handoff = { status: 'cancelled' } }],
] as const)('preflights %s before creating a draft or work item', async (_name, change) => {
  const { start } = stage()
  calendar.social_content_id = null
  change()
  const original = structuredClone(tables)
  expect((await start()).production.status).toBe('blocked')
  expect(mocks.create).not.toHaveBeenCalled()
  expect(mocks.model).not.toHaveBeenCalled()
  expect(mocks.rpc).not.toHaveBeenCalled()
  expect(tables).toEqual(original)
})
it.each([
  ['wrong actor', () => { queue.rag_context.authorized_by = randomUUID() }],
  ['operator edit', () => { queue.post_text = 'Edited' }],
  ['existing decision', () => { queue.rag_context.section_gate_reviews = { copy: { status: 'approved' } } }],
  ['unresolved run', () => { tables.agent_runs.push({ kind: 'social-calendar-production/v1', subject_id: work.id, subject_type: 'agent_work_item', status: 'running' }) }],
  ['missing RPC', () => { mocks.rpc.mockResolvedValue({ error: 'unavailable' }) }],
] as const)('prevents staging dispatch for %s', async (_name, change) => {
  const { start } = stage()
  change()
  expect((await start()).production.status).toBe('blocked')
  expect(mocks.model).not.toHaveBeenCalled()
})
it.each(['disclosure','signature','source','cancel','drift','lost response','CAS mismatch','control drift','saved provenance','direction rejection'])(
  'blocks %s without replay or another approval', async failure => {
    const { start, replay } = stage()
    const send = mocks.dispatch.getMockImplementation()!
    const rpc = mocks.rpc.getMockImplementation()!
    const generation = outputs[2].post_text
    const direction = outputs[3].decision
    try {
      if (failure === 'disclosure') outputs[2].post_text = 'This example uses synthetic data.'
      if (failure === 'direction rejection') outputs[3].decision = 'revise'
      mocks.dispatch.mockImplementation(async (role, ref) => {
        const result = await send(role, ref)
        if (ref.run_ids.length === 2) {
          if (failure === 'source') tables.social_open_brain_projection[0].pins = {}
          if (failure === 'cancel') calendar.due_status = 'cancelled'
          if (failure === 'drift') queue.post_text = 'Another edit'
          if (failure === 'signature') tables.agent_run_artifacts[2].metadata.signature = tables.agent_run_artifacts[0].metadata.signature
        }
        return result
      })
      mocks.rpc.mockImplementation(async (name, params) => {
        if (params.p_context && failure === 'CAS mismatch') return { error: 'conflict' }
        const response = await rpc(name,params)
        if (params.p_context && failure === 'control drift') tables.agent_runs[0].outcome.draft_sha256 = sha256('changed')
        if (params.p_context && failure === 'saved provenance') queue.rag_context.generated_copy_provenance = {}
        if (params.p_context && failure === 'lost response') throw Error('sensitive detail')
        return response
      })
      const result = await start()
      expect(result.production.status).toBe('blocked')
      expect(JSON.stringify(result)).not.toContain('sensitive detail')
      expect(mocks.model).toHaveBeenCalledTimes(failure === 'direction rejection' ? 4 : 3)
      if (!['direction rejection','lost response','control drift','saved provenance'].includes(failure)) expect(queue.post_text).not.toBe(outputs[2].post_text)
      expect((await replay()).status).toBe('blocked')
      expect(tables.agent_runs[0].status).toBe('failed')
      expect(tables.agent_approvals).toBeUndefined()
      expect(await check()).toBeTruthy()
    } finally { outputs[2].post_text = generation; outputs[3].decision = direction }
  })

// Exercise the actual staging invoker function against the same signed records
// used by the authorization test. Only the transport around PostgREST is fake.
it('locks the verified staging rows in PostgreSQL, rejects replay, and uses the trigger-returned version', async () => {
  const db = new PGlite()
  const { start } = stage()
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create table social_content_queue(id uuid, post_text text, updated_at timestamptz, rag_context jsonb, status text,
        reviewed_by uuid, scheduled_for timestamptz, published_at timestamptz, platform_post_id text);
      create function bump_queue_version() returns trigger language plpgsql as $$ begin new.updated_at=clock_timestamp(); return new; end $$;
      create trigger version before update on social_content_queue for each row execute function bump_queue_version();
      create table social_content_calendar_items(id uuid, social_content_id uuid, agent_work_item_id uuid, metadata jsonb, due_status text, authorization_status text);
      create table agent_work_items(id uuid, metadata jsonb, source_id text, status text, active_run_id uuid, approval_id uuid, blocker_summary text);
      create table agent_runs(id uuid, status text, kind text, subject_type text, subject_id text, triggered_by_user_id uuid,
        current_step text, outcome jsonb, agent_key text, runtime text, metadata jsonb, idempotency_key text);
      create table agent_run_artifacts(run_id uuid, artifact_type text, ref_id text, metadata jsonb, idempotency_key text);
      create table agent_handoffs(run_id uuid, handoff_type text, work_item_id uuid, status text, to_agent_key text, metadata jsonb, idempotency_key text);
      create table social_content_publishes(content_id uuid);
      create table social_content_platform_submission_receipts(social_content_id uuid,calendar_item_id uuid);
      create table social_calendar_review_results(social_content_id uuid,calendar_item_id uuid);
      grant all on all tables in schema public to service_role;`)
    for (const file of ['migrations/20261010153000_social_topic_source_coverage','migrations/20261216020000_social_open_brain_projection',
      'staging/social_calendar_generated_copy']) await db.exec(readFileSync('supabase/' + file + '.sql', 'utf8'))
    const rows = async (table: string) => {
      const values = await db.query<{ row: Row }>(`insert into ${table} as a select * from jsonb_populate_recordset(null::${table},$1::jsonb) returning to_jsonb(a) as row`,
        [JSON.stringify(tables[table].map(row => ({ created_at: now(), updated_at: now(), ...row })))])
      return values.rows[0]?.row
    }
    let problem: unknown
    mocks.rpc.mockImplementation(async (_name, args) => {
      try {
        await db.exec('reset role')
        if (!args.p_context) {
          await rows('social_open_brain_projection')
          await rows('social_topic_source_receipts')
          await rows('social_content_queue')
          await rows('social_content_calendar_items')
          await rows('agent_work_items')
        } else {
          await db.exec('delete from agent_runs')
          await rows('agent_handoffs')
          await rows('agent_run_artifacts')
        }
        await rows('agent_runs')
        async function one(table: string) {
          return (await db.query<{ row: Row }>(`select to_jsonb(a) as row from ${table} a`)).rows[0].row
        }
        const params = [args.p_control, await one('social_content_queue'), await one('social_content_calendar_items'),
          await one('agent_work_items'), null, args.p_receipt, args.p_pin, args.p_signed, args.p_context]
        const invoke = () => db.query<{ result: Row }>('select public.staging_calendar_generated_copy($1,$2,$3,$4,$5,$6,$7,$8,$9) as result',
          params.map((x,i) => i && x && typeof x === 'object' ? JSON.stringify(x) : x))
        await db.exec('set role authenticated')
        await expect(invoke()).rejects.toThrow(/permission denied/)
        await db.exec('set role service_role')
        if (args.p_context) {
          for (const changed of [
            { external_execution_enabled: true }, { publish_enabled: true }, { source: 'other' },
            { authorized_by: randomUUID() }, { section_gate_reviews: { copy: { status: 'approved' } } },
            { platform_submission_gate: { status: 'approved' } }, { copy_revision: { completed_version: 'forged' } },
            { generated_copy_provenance: { ...args.p_context.generated_copy_provenance, external_execution: true } },
          ]) {
            params[8] = { ...args.p_context, ...changed }
            await expect(invoke()).rejects.toThrow(/context/)
          }
          params[8] = args.p_context
          await db.exec('begin')
          await expect(db.exec("update social_open_brain_projection set pins='{}'")).rejects.toThrow(/permission denied/)
          await db.exec('rollback')
          for (const mutation of [
            "update agent_runs set status='cancelled' where current_step='generation' and runtime='manual'",
            "update social_content_calendar_items set due_status='cancelled'",
            "update social_content_queue set post_text='Operator edit'",
            'insert into social_content_publishes select id from social_content_queue',
            'insert into social_calendar_review_results select id,social_content_id from social_content_calendar_items',
            "update agent_run_artifacts set metadata='{}'",
            "update social_topic_source_receipts set approved_by='other'",
            "insert into social_content_queue(post_text) values ('WHO TAKES OVER WHEN A DRAFT CHANGES?')",
          ]) {
            await db.exec('begin; ' + mutation)
            await expect(invoke(), mutation).rejects.toThrow()
            await db.exec('rollback')
          }
        }
        step()
        const data = (await invoke()).rows[0].result
        if (args.p_context) {
          await expect(invoke()).rejects.toThrow()
          const saved = await one('social_content_queue')
          expect(data.updated_at).toBe(saved.updated_at)
          Object.assign(queue, saved)
          vi.setSystemTime(Date.parse(saved.updated_at) + 1000)
        }
        return { data }
      } catch (e) { problem = e; throw e }
    })
    const response = await start()
    if (problem) throw problem
    expect(response.production.status).toBe('awaiting_independent_reviews')
    expect(queue.post_text).toBe(outputs[2].post_text)
    expect(queue.rag_context.generated_copy_provenance.run_id).toBe(tables.agent_runs[3].id)
    review(tables.agent_runs[0].outcome.production)
    expect(await check()).toBeNull()
  } finally { await db.close() }
})

const research = sha256('verified facebook research')
const project = 'https://xxissfhcdjivuhxwjyhv.supabase.co'
function facebook() {
  calendar.channel = work.metadata.channel = queue.platform = 'facebook'
  queue.content_format = 'single_image'
  queue.target_platforms = ['facebook']
  queue.rag_context.authorized_by = calendar.metadata.authorized_by
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', project)
  mocks.evidence.mockResolvedValue(research)
}

// Exercise the route contracts in order. Only simulate database defaults and
// trigger-assigned timestamps. Neither request knows its saved version in advance.
async function recordFacebookIntake(fixture: ReturnType<typeof makeSyntheticFacebookEvidence>) {
  const request = (body: Row, method = 'POST') => new NextRequest('http://localhost/', { method, body: JSON.stringify(body) })
  const owner = source().approved_by
  const packet = fixture.packet
  const actor = packet.actor_metadata
  const proof = packet.pattern_packet.facebook_evidence
  tables.social_content_research_packets = []
  const intake = await recordResearch(request({
    source_url: packet.source_url, creator_name: packet.creator_name, pattern_status: packet.pattern_status,
    actor_metadata: { public_signal_measurement_receipt: actor.public_signal_measurement_receipt,
      facebook_performance_input: actor.facebook_performance_input },
    pattern_packet: { ...packet.pattern_packet, facebook_evidence: { ...proof, owner_id: owner,
      first_party_receipt_id: source().receipt_id, first_party_proof_sha256: source().metadata.artifact_sha256 } },
    metrics: { views: 40000, followers: 4000, comments: 2000, likes: 8000, strategic_fit: 1, channel_relative_performance: 3 },
  }))
  expect(intake.status).toBe(200)
  const saved = tables.social_content_research_packets[0]
  expect(saved.platform).toBe('facebook')
  expect(saved.status).toBeUndefined()
  saved.status = 'review_ready'
  const params = { params: Promise.resolve({ id: saved.id }) }
  step()
  const inspection = await inspectResearch(request({ updated_at: saved.updated_at, evidence: actor.practitioner_evidence }, 'PATCH'), params)
  expect(inspection.status).toBe(200)
  saved.updated_at = now()
  step()
  const review = await reviewResearch(request({ updated_at: saved.updated_at, decision: 'approved',
    note: 'Synthetic review of structure and privacy.' }), params)
  expect(review.status).toBe(200)
  expect(saved.status).toBe('approved')
  step()
  saved.updated_at = now()
  fixture.packet = saved

  tables.social_content_calendar_items = []
  const slot = await createSlot(request({ title: calendar.title, channel: 'facebook', campaign_phase: 'teach',
    scheduled_for: calendar.scheduled_for, authorization_status: 'pending', due_status: 'planned',
    metadata: { open_brain_receipt_id: source().receipt_id } }))
  expect(slot.status).toBe(201)
  calendar = tables.social_content_calendar_items[0]
  const binding = { ...fixture.calendar.metadata.facebook_evidence, owner_id: owner,
    receipt_id: source().receipt_id, calendar_item_id: calendar.id, packet_id: saved.id,
    packet_version: saved.updated_at, source_freshness_receipt: { status: 'passed', packet_id: saved.id,
      evidence_version: saved.updated_at, source_sha256: sha256(saved.source_url), expires_at: proof.expires_at } }
  delete binding.queue_seed_version
  const bound = await bindSlot(request({ metadata: { facebook_evidence: binding } }, 'PATCH'), { params: { id: calendar.id } })
  expect(bound.status).toBe(200)
  step()
  calendar.updated_at = now()
  vi.stubEnv('SOCIAL_CALENDAR_TARGET_ID', calendar.id)
}

async function pauseFacebook(fixture?: ReturnType<typeof makeSyntheticFacebookEvidence>) {
  const { start } = stage()
  calendar.channel = 'facebook'
  calendar.social_content_id = null
  tables.social_content_queue = []
  if (fixture) {
    const actual = await vi.importActual<typeof import('./social-facebook-evidence')>('./social-facebook-evidence')
    mocks.loadEvidence.mockImplementation(actual.loadFacebookResearchEvidence)
    mocks.evidence.mockImplementation(actual.verifyFacebookEvidence)
    await recordFacebookIntake(fixture)
  } else {
    calendar.metadata.facebook_evidence = { owner_id: queue.rag_context.authorized_by }
    mocks.loadEvidence.mockResolvedValue({ packet: { id: 'synthetic-packet', platform: 'facebook' } })
    mocks.evidence.mockResolvedValue(research)
  }
  const result = await start()
  expect(result.production.status).toBe('awaiting_facebook_media')
  expect(mocks.model).toHaveBeenCalledTimes(3)
  expect(queue.post_text).toBe(outputs[2].post_text)
  expect(queue.content_format).toBe('single_image')
  const control = tables.agent_runs[0]
  expect(control.current_step).toBe('awaiting_facebook_media')
  expect(control.outcome.content_updated_at).toBe(queue.updated_at)
  const resume = () => resumeFacebookProduction(calendar.id, control.id, queue.updated_at)
  return { control, resume, start, ref: control.outcome.production as ProductionReference }
}

async function attachFacebookImage(ref: ProductionReference, variant = '') {
  const saved = structuredClone(queue)
  step()
  const image = sharp({ create: { width: 128, height: variant === 'rectangle' ? 64 : 128, channels: 3, background: '#098765' } })
  const bytes = await (variant === 'metadata' ? image.withMetadata() : image).png().toBuffer()
  const url = project + '/storage/v1/object/public/social-content/approved/image.png'
  Object.assign(queue, prepareSocialImageAttachment({ current: queue as { id: string }, url,
    actor: calendar.metadata.authorized_by, now: now(), storageOrigin: project,
    expectedVersion: socialCopyVersion(queue), sourceNote: 'Owned capture' }))
  step()
  Object.assign(queue, prepareManualCopyUpdate({ current: queue as { id: string }, now: now(), actor: calendar.metadata.authorized_by,
    expectedVersion: socialCopyVersion(queue), patch: { rag_context: {
      alt_text: variant === 'internal alt' ? 'Test fixture number 17' : 'The draft lists its sources beside the owner decision.',
      attached_image: { ...queue.rag_context.attached_image, privacy_status: variant === 'pending' ? 'pending' : 'approved' },
    } } }))
  step()
  const manifest = {
    version: FACEBOOK_MEDIA, first_party: true, rights_cleared: variant !== 'unverified rights', privacy_cleared: variant !== 'privacy',
    claim_verified: true, accessible: variant !== 'unverified accessibility', desktop_mobile_verified: true, external_execution: false,
    capture_source_sha256: sha256('owned original'), asset_sha256: sha256(bytes), source_commit: 'a'.repeat(40),
    captured_at: variant === 'captured later' ? new Date(Date.now() + 1000).toISOString()
      : variant === 'stale image' ? new Date(Date.now() - 8 * 86_400_000).toISOString() : saved.updated_at, saved_copy_at: saved.updated_at, expires_at: new Date(Date.now() + 60_000).toISOString(),
    binding_sha256: facebookMediaBinding(calendar, queue, saved, work.id, ref.run_ids[2], source().receipt_id,
      calendar.metadata.facebook_evidence_digest ?? research),
  }
  const owner = brainProjection({ label: 'Reviewed visual', scope: SOCIAL_SCOPE, approved: now(), observed: now(),
    product: 'portfolio', approver: variant === 'other owner' ? randomUUID() : source().approved_by,
    summary: 'The captured view shows the owner decision.', source_sha256: sha256('capture source'),
    decision_sha256: sha256('capture review'), artifact_sha256: fingerprint(manifest) }, new Date())
  tables.social_topic_source_receipts.push(owner)
  const head = tables.social_open_brain_projection[0]
  head.checked_at = now()
  head.pins[owner.receipt_id] = fingerprint(owner)
  const attached = await attachAgentArtifact({ runId: ref.run_ids[2], artifactType: FACEBOOK_MEDIA,
    refType: 'social_content_queue', refId: queue.id, idempotencyKey: FACEBOOK_MEDIA + ':' + queue.id, metadata: manifest })
  const row = tables.agent_run_artifacts.find(r => r.id === attached?.id)!
  mocks.download.mockImplementation(async key => {
    expect(key).toBe('approved/image.png')
    return { data: new Blob([new Uint8Array(bytes)]) }
  })
  return { row, owner, manifest }
}

it('Facebook pauses the real authorization, resumes only once, and requires five later reviews including the image and MP4', async () => {
  vi.setSystemTime(new Date('2026-12-17T15:00:00.000Z'))
  seedCalendar()
  calendar.metadata.authorized_by = source().approved_by
  const fixture = makeSyntheticFacebookEvidence()
  const { control, resume, start, ref } = await pauseFacebook(fixture)
  const digest = calendar.metadata.facebook_evidence_digest
  expect(digest).toMatch(/^[a-f0-9]{64}$/)
  expect(digest).not.toBe(research)
  expect(work.metadata.research_packet_ids).toEqual([fixture.packet.id])
  expect(queue.created_at).toBe(calendar.metadata.facebook_evidence.queue_seed_version)
  expect((await start()).production).toBeUndefined()
  expect(await resume()).toMatchObject({ status: 'blocked', blocker: expect.stringMatching(/Facebook image/) })
  expect(mocks.dispatch).toHaveBeenCalledTimes(3)
  const { manifest } = await attachFacebookImage(ref)
  const finalVersion = queue.updated_at
  const observation = fixture.packet.actor_metadata.facebook_performance_input.observations[0]
  expect(observation).not.toHaveProperty('raw_response')
  observation.raw_response = { synthetic: 'private observation' }
  expect((await resume()).status).toBe('blocked')
  expect(mocks.dispatch).toHaveBeenCalledTimes(3)
  delete observation.raw_response
  expect((await resumeFacebookProduction(calendar.id, control.id, manifest.saved_copy_at)).status).toBe('blocked')
  const results = await Promise.all([resume(), resume()])
  expect(mocks.download.mock.calls.length).toBeGreaterThanOrEqual(3)
  expect(results.map(r => r.status).sort()).toEqual(['awaiting_independent_reviews', 'blocked'])
  expect((await resume()).status).toBe('blocked')
  expect(control.status).toBe('completed')
  expect(mocks.dispatch.mock.calls.map(([key]) => key)).toEqual(REVIEW_SEQUENCE)
  expect(mocks.model).toHaveBeenCalledTimes(5)
  expect(mocks.rpc).toHaveBeenCalledTimes(2)
  expect(mocks.create).toHaveBeenCalledTimes(1)
  expect(queue.updated_at).toBe(finalVersion)
  expect(calendar.metadata.facebook_evidence_digest).toBe(digest)
  const prompts = mocks.model.mock.calls.map(([request]) => [request.systemPrompt, JSON.parse(request.userPrompt)])
  expect(JSON.stringify(prompts)).not.toMatch(/outlier_score|research_packet_ids|approved_research_patterns/)
  expect(JSON.stringify(prompts)).not.toContain(fixture.packet.source_url)
  for (const payload of [prompts, work, mocks.create.mock.calls[0][0], queue.rag_context]) {
    const text = JSON.stringify(payload)
    expect(text).not.toMatch(/raw_response|pattern_packet|performance_input|actor_metadata|public_signal_measurement|metric_value|denominator|subscribers_or_followers|public_attention_score|relevance_score/)
    expect(text).not.toMatch(/"(?:observations|baselines|account_id|account_url|cohort_id|raw_analytics)"|"metric":(?!null)|synthetic-account|synthetic-baseline/)
    expect(text).not.toContain(observation.raw_response_sha256)
    expect(text).not.toContain(fixture.performance.receipt_sha256)
    expect(text).not.toContain(fixture.measurement.receipt_id)
  }
  expect(tables.agent_approvals).toBeUndefined()
  expect(await check()).toBeTruthy()
  review(control.outcome.production, manifest.asset_sha256)
  const fifth = tables.social_calendar_review_results.pop()!
  expect(await check()).toBeTruthy()
  tables.social_calendar_review_results.push(fifth)
  expect(await check()).toBeNull()
  const proof = fixture.packet.pattern_packet.facebook_evidence
  const firstParty = proof.first_party_proof_sha256
  proof.first_party_proof_sha256 = sha256('unapproved proof')
  expect(await check()).toBeTruthy()
  proof.first_party_proof_sha256 = firstParty
  expect(await check()).toBeNull()
  tables.agent_runs.push({ ...tables.agent_runs[1], id: randomUUID(), status: 'failed' })
  expect(await check()).toBeTruthy()
  tables.agent_runs.pop()
  const mediaRow = tables.agent_run_artifacts.find(row => row.artifact_type === FACEBOOK_MEDIA)!
  const original = mediaRow.metadata
  mediaRow.metadata = { ...original, external_execution: true }
  expect(await check()).toBeTruthy()
  mediaRow.metadata = original
  review(control.outcome.production, sha256('changed'))
  expect(await check()).toBeTruthy()
  review(control.outcome.production, manifest.asset_sha256)
  mocks.download.mockResolvedValue({ data: new Blob(['changed']) })
  expect(await check()).toBeTruthy()
})

async function manualFacebookCopy() {
  facebook()
  vi.stubEnv('SOCIAL_CALENDAR_COORDINATION', undefined)
  let ref: ProductionReference | null = null
  for (let i = 0; i < 3; i++) ref = await advance(ref, i)
  step()
  Object.assign(queue, prepareManualCopyUpdate({ current: queue as { id: string },
    patch: { post_text: tables.agent_run_artifacts[2].metadata.output.post_text },
    expectedVersion: socialCopyVersion(queue), actor: calendar.metadata.authorized_by, now: now() }))
  return ref!
}

it('individual Facebook workers require the saved copy, approved image and current evidence before direction and challenge', async () => {
  const ref = await manualFacebookCopy()
  await expect(advance(ref, 3)).rejects.toThrow(/Facebook image/)
  expect(mocks.model).toHaveBeenCalledTimes(3)
  const { manifest } = await attachFacebookImage(ref)
  const fourth = await advance(ref, 3)
  expect(JSON.parse(mocks.model.mock.calls[3][0].userPrompt).approved_image_alt).toBe(queue.rag_context.alt_text)
  await expect(advance(ref, 3)).rejects.toThrow()
  mocks.evidence.mockResolvedValueOnce(sha256('other packet'))
  await expect(advance(fourth, 4)).rejects.toThrow()
  mocks.download.mockResolvedValueOnce({ data: new Blob(['other bytes']) })
  await expect(advance(fourth, 4)).rejects.toThrow()
  expect(mocks.model).toHaveBeenCalledTimes(4)
  const fifth = await advance(fourth, 4)
  expect(mocks.model).toHaveBeenCalledTimes(5)
  review(fifth, manifest.asset_sha256)
  expect(await check()).toBeNull()
  mocks.evidence.mockRejectedValueOnce(Error('expired'))
  expect(await check()).toBeTruthy()
  expect(mocks.rpc).not.toHaveBeenCalled()
})

it('checks Facebook evidence before the first worker and again before generation', async () => {
  facebook()
  mocks.evidence.mockRejectedValueOnce(Error('no research'))
  await expect(advance(null, 0)).rejects.toThrow()
  expect(mocks.evidence).toHaveBeenCalledWith(supabaseAdmin, {
    calendar, queue, work, receiptId: source().receipt_id, now: expect.any(Date),
  })
  expect(tables.agent_runs).toEqual([])
  const prior = await advance(await advance(null, 0), 1)
  mocks.evidence.mockResolvedValue(sha256('replaced packet'))
  await expect(advance(prior, 2)).rejects.toThrow()
  expect(mocks.model).toHaveBeenCalledTimes(2)
})

it.each(['pending', 'privacy', 'rectangle', 'metadata', 'other owner', 'no manifest', 'two manifests', 'wrong run',
  'replaced manifest', 'no owner pin', 'expired', 'captured later', 'wrong commit', 'oversized', 'new bytes',
  'changed URL', 'wrong project', 'other actor', 'alt', 'internal alt', 'CTA', 'copy', 'provenance', 'version',
  'work', 'source', 'research', 'stale research', 'cancellation', 'control actor', 'hold', 'reconciliation',
  'prior attempt', 'prior approval', 'prior review', 'other target', 'conflicting hash', 'stale image', 'unverified rights', 'unverified accessibility', 'control state', 'coordination disabled', 'preview', 'upload',
])('blocks Facebook resume before Amina on %s without resaving or starting over', async variant => {
  const { control, resume, ref } = await pauseFacebook()
  // Even a fresh visual approval must not hide edits made before attachment.
  if (variant === 'CTA') queue.cta_text = 'Changed call to action'
  if (variant === 'copy') queue.post_text += ' Changed.'
  if (variant === 'provenance') queue.rag_context.generated_copy_provenance.run_id = randomUUID()
  const { row, owner, manifest } = await attachFacebookImage(ref, variant)
  switch (variant) {
    case 'no manifest': tables.agent_run_artifacts.pop(); break
    case 'two manifests': tables.agent_run_artifacts.push({ ...row, id: randomUUID() }); break
    case 'wrong run': row.run_id = ref.run_ids[1]; break
    case 'replaced manifest': manifest.asset_sha256 = sha256('replacement'); break
    case 'no owner pin': delete tables.social_open_brain_projection[0].pins[owner.receipt_id]; break
    case 'expired': vi.setSystemTime(new Date(manifest.expires_at)); break
    case 'wrong commit': calendar.metadata.source_commit = 'b'.repeat(40); break
    case 'oversized': mocks.download.mockResolvedValue({ data: { size: 10 * 1024 * 1024 + 1 } }); break
    case 'new bytes': mocks.download.mockResolvedValue({ data: new Blob(['replaced']) }); break
    case 'changed URL': queue.image_url = project + '/storage/v1/object/public/social-content/other.png'; break
    case 'wrong project': vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.invalid'); break
    case 'other actor': queue.rag_context.attached_image.attached_by = randomUUID(); break
    case 'alt': queue.rag_context.alt_text += ' Changed.'; break
    case 'version': queue.updated_at = now(); break
    case 'work': work.metadata.changed = true; break
    case 'source': delete tables.social_open_brain_projection[0].pins[ref.receipt_id]; break
    case 'research': mocks.evidence.mockResolvedValue(sha256('replaced')); break
    case 'stale research': mocks.evidence.mockRejectedValue(Error('expired')); break
    case 'cancellation': control.status = 'cancelled'; break
    case 'control actor': control.triggered_by_user_id = randomUUID(); break
    case 'hold': work.blocker_summary = 'held'; break
    case 'reconciliation': queue.rag_context.reconciliation_required = true; break
    case 'prior attempt': tables.agent_runs.push({ ...tables.agent_runs[1], id: randomUUID(), status: 'failed' }); break
    case 'prior review': tables.social_calendar_review_results.push({ social_content_id: queue.id }); break
    case 'other target': queue.target_platforms.push('linkedin'); break
    case 'conflicting hash': queue.approved_visual_sha256 = sha256('other image'); break
    case 'prior approval': work.approval_id = randomUUID(); break
    case 'control state': control.outcome.draft_sha256 = sha256('substitute'); break
    case 'coordination disabled': vi.stubEnv('SOCIAL_CALENDAR_COORDINATION', undefined); break
    case 'preview': vi.stubEnv('VERCEL_ENV', 'preview'); break
    case 'upload': work.metadata.upload_enabled = true; break
  }
  expect((await resume()).status).toBe('blocked')
  expect(control.current_step).toBe('awaiting_facebook_media')
  expect(mocks.dispatch).toHaveBeenCalledTimes(3)
  expect(mocks.model).toHaveBeenCalledTimes(3)
  expect(mocks.rpc).toHaveBeenCalledTimes(2)
  expect(tables.agent_approvals).toBeUndefined()
})

it('blocks individual-mode substitution and preserves an ambiguous Amina call without retry', async () => {
  const { control, resume, ref } = await pauseFacebook()
  await attachFacebookImage(ref)
  vi.stubEnv('SOCIAL_CALENDAR_COORDINATION', undefined)
  await expect(advance({ ...ref, coordination_id: undefined }, 3)).rejects.toThrow()
  vi.stubEnv('SOCIAL_CALENDAR_COORDINATION', 'staging')
  mocks.dispatch.mockImplementationOnce(async (_role, prior) => {
    await advance(prior, 3)
    throw Error('lost response')
  })
  expect((await resume()).status).toBe('blocked')
  expect(control.status).toBe('failed')
  expect((await resume()).status).toBe('blocked')
  expect(mocks.model).toHaveBeenCalledTimes(4)
  expect(mocks.rpc).toHaveBeenCalledTimes(2)
})

it('rechecks exact Facebook storage bytes after dispatch and halts before Nzinga on replacement', async () => {
  const { control, resume, ref } = await pauseFacebook()
  await attachFacebookImage(ref)
  mocks.model.mockImplementationOnce(async () => {
    step()
    mocks.download.mockResolvedValue({ data: new Blob(['replacement']) })
    return { model: 'synthetic', provider: 'openai', content: JSON.stringify(outputs[3]) }
  })
  expect((await resume()).status).toBe('blocked')
  expect(control.status).toBe('failed')
  expect(tables.agent_runs[4].status).toBe('failed')
  expect(tables.agent_handoffs).toHaveLength(3)
  expect(mocks.model).toHaveBeenCalledTimes(4)
})
