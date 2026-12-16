// @vitest-environment node
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createOpenBrainProposal, recordOpenBrainSource, reviewOpenBrainProposal } from './open-brain'
import { localSocialProjection } from '../scripts/social-open-brain-store'
import { authorizeCalendarDraftHandoff } from './social-content-calendar-handoff'
import { generateKeyPairSync, randomUUID } from 'node:crypto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { buildCalendarCreativeBinding, fingerprint, REVIEW_SEQUENCE, REVIEW_VERSION, sha256 } from './social-calendar-five-reviews'
import { brainCitation, brainProjection, SOCIAL_SCOPE } from './social-open-brain'
import { assessSavedCalendarReview, calendarReviewBlocker, campaignCalendarReviews, workReviewAllowed } from './social-calendar-review-gate'
import { advanceProduction } from '../scripts/social-calendar-production-worker'
import type { ProductionReference } from './social-calendar-production'
import { prepareManualCopyUpdate, socialCopyVersion } from './social-copy-revision'
import { supabaseAdmin } from './supabase'
import { GET as topics, PATCH as selectTopic } from '@/app/api/admin/social-content/topic-backlog/route'
import { GET as scan } from '@/app/api/cron/social-topic-backlog/route'

const mocks = vi.hoisted(() => ({ from: vi.fn(), model: vi.fn(), create: vi.fn(), list: vi.fn(), get: vi.fn(), update: vi.fn() }))
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: { from: mocks.from } }))
vi.mock('@/lib/llm-dispatch', () => ({ generateJsonCompletion: mocks.model }))
vi.mock('@/lib/agent-work-items', () => ({
  createAgentWorkItem: mocks.create, listAgentWorkItems: mocks.list, getAgentWorkItem: mocks.get, updateAgentWorkItemMetadata: mocks.update,
}))
vi.mock('@/lib/auth-server', () => ({ verifyAdmin: async () => ({ user: { id: 'operator' } }), isAuthError: () => false }))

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
      const record = { id: randomUUID(), started_at: now(), ...created }
      records.push(record)
      data = [record]
    }
    if (patch) for (const r of data) Object.assign(r, structuredClone(patch))
    return { data: single ? data[0] ?? null : data, error: null }
  }
  const q = {
    select: () => q, limit: () => q, order: () => q, or: () => q,
    in: (k: string, values: string[]) => { filters.push(r => values.includes(r[k])); return q },
    eq: (k: string, value: unknown) => {
      filters.push(r => k.split('->>').reduce((row, field) => row?.[field], r) === value)
      return q
    },
    insert: (row: Row) => { created = row; return q },
    update: (row: Row) => { patch = row; return q },
    single: () => { single = true; return run() }, maybeSingle: () => { single = true; return run() },
    then: (resolve: (value: unknown) => void) => resolve(run()),
  }
  return q
}
beforeEach(() => {
  vi.resetAllMocks()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-15T12:00:00.000Z'))
  mocks.from.mockImplementation(query)
  vi.stubEnv('SOCIAL_AGENT_PUBLIC_KEYS', JSON.stringify(Object.fromEntries(REVIEW_SEQUENCE.map((key, i) =>
    [key, keys[i].publicKey.export({ format: 'pem', type: 'spki' })]))))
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
  vi.stubEnv('SOCIAL_AGENT_RUNTIME', i % 2 ? 'n8n' : 'codex')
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
function review(production?: ProductionReference) {
  const binding = buildCalendarCreativeBinding(calendar, queue, { production, media_sha256s: [], alt_texts: [],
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
