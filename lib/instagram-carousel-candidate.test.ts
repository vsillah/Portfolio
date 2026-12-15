import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildApprovedSourceProjection } from './social-topic-source-receipts'
import { authorizeCalendarDraftHandoff } from './social-content-calendar-handoff'
import { POST as linkResearch } from '@/app/api/admin/agents/work-items/[id]/research-packets/route'
import { GET as cron } from '@/app/api/cron/social-content-calendar-due-gates/route'
import { getCampaignReviewBacklog } from './campaign-review-backlog'

type Row = Record<string, any>
const db = vi.hoisted(() => ({
  tables: {} as Record<string, Row[]>, writes: [] as string[], setup: false, race: false, slack: vi.fn(),
}))
vi.mock('@/lib/auth-server', () => ({ verifyAdmin: async () => ({ user: { id: 'editor' } }), isAuthError: () => false }))
vi.mock('@/lib/agent-slack-notification-sweep', () => ({ runAgentSlackNotificationSweep: db.slack }))
vi.mock('@/lib/agent-work-items', () => ({
  createAgentWorkItem: async (input: Row) => {
    if (!db.setup) throw new Error('Unexpected work')
    const work = { ...input, id: 'work', updated_at: new Date().toISOString(), source_id: input.source.id, source_type: input.source.type }
    db.tables.agent_work_items.push(work)
    return work
  },
  getAgentWorkItem: async () => db.tables.agent_work_items[0],
  updateAgentWorkItemMetadata: async ({ metadata }: Row) => Object.assign(db.tables.agent_work_items[0], { metadata }),
}))
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: { from(table: string) {
  const filters: Array<(r: Row) => boolean> = []
  let patch: Row | undefined, single = false, select = '*'
  const value = (r: Row, k: string) => k.split(/->>?/).reduce((a, b) => a?.[b], r)
  const q: any = {
    select: (fields: string) => { select = fields; return q },
    eq: (k: string, v: unknown) => { filters.push(r => value(r, k) === v); return q },
    in: (k: string, vs: unknown[]) => { filters.push(r => vs.includes(value(r, k))); return q },
    not: () => q, limit: () => q, gte: () => q, lte: () => q, order: () => q,
    range: async () => ({ data: db.tables[table].filter(r => filters.every(f => f(r))).map(r => ({
      ...structuredClone(r), social_content_queue: db.tables.social_content_queue.find(d => d.id === r.social_content_id),
    })), error: null }),
    single: () => { single = true; return q }, maybeSingle: () => { single = true; return q },
    contains: () => q,
    insert: (row: Row) => {
      if (table !== 'social_content_queue' || !db.setup) throw new Error('Unexpected insert')
      db.tables[table].push({ ...structuredClone(row), id: 'seed', updated_at: new Date().toISOString() })
      return q
    },
    update: (values: Row) => { patch = values; return q },
    then(resolve: (v: unknown) => void) {
      if (!db.tables[table]) throw new Error('Unexpected table ' + table)
      if (patch && db.race) db.tables[table][0].updated_at = '2026-12-14T17:59:59Z'
      let rows = db.tables[table].filter(r => filters.every(f => f(r)))
      if (patch) for (const row of rows) { db.writes.push(table); Object.assign(row, structuredClone(patch)) }
      if (select.includes('->')) rows = rows.map(r => Object.fromEntries(select.split(', ').map(key => {
        const [alias, path] = key.includes(':') ? key.split(':') : [key.split('->').at(-1), key]
        return [alias, value(r, path)]
      })))
      return resolve({ data: structuredClone(single ? rows[0] : rows), error: null })
    },
  }
  return q
} } }))

const now = '2026-12-14T18:00:00Z', slot = '2026-12-19T18:00:00Z'
const observed = '2026-12-13T11:00:00Z', version = '2026-12-14T10:00:00.123456+00:00'
const claims = ['Where did the request go?', 'A team member opens the intake list.', 'Each request has a named owner.',
  'The owner checks the submitted details.', 'Missing information stays visible.', 'A reviewer can return a request.',
  'The team can see the recorded decision.', 'Which handoff would you change first?']
const sourceUrl = 'https://amadutown.com/portfolio'
const hashes = claims.map((_, i) => String(i + 1).repeat(64))
const urls = claims.map((_, i) => 'https://amadutown.com/campaigns/portfolio/step-' + i + '.png')
const modes = ['', '?mode=review_backlog&campaign_id=campaign']
async function sweep(query = '') {
  const response = await cron(new Request('http://localhost/api/cron/social-content-calendar-due-gates' + query,
    { headers: { authorization: 'Bearer synthetic-cron' } }) as never)
  expect(response.status).toBe(200)
  return response.json()
}
async function seed() {
  const proof = buildApprovedSourceProjection({ sourceGroup: 'repository_documents', sourceKind: 'approved_repository_implementation',
    sourceId: 'portfolio:intake', productIdentity: 'portfolio', lifecycleStage: 'production_deployed', label: 'Portfolio',
    approvedSummary: claims.join(' '), privacyClassification: 'public_safe', provenance: 'private provenance marker',
    evidenceUrl: sourceUrl, approvedAt: observed, approvedBy: 'private reviewer marker' })
  const source: Row = {
    id: 'research', status: 'approved', updated_at: version, source_url: sourceUrl, platform: 'instagram',
    privacy_notes: 'Approved public workflow steps only', outlier_score: 82, pattern_status: 'usable_framework',
    pattern_packet: { hook_structure: 'Opening question', source_use_boundary: 'Only these approved workflow steps',
      practitioner_evidence: { status: 'approved', disclosure_boundary: { classification: 'anonymized', summary: 'Use only the public workflow steps.', prohibited_details: ['client identity'] },
        supported_claims: [...claims], source_provenance: [{ source_id: proof.receipt_id, source_type: proof.source_kind, approved_for_public_use: true }],
        redaction_receipt: { receipt_id: 'private redaction marker', status: 'passed', reviewed_at: observed, unresolved_identifier_types: [] } } },
    actor_metadata: { source_freshness_receipt: { status: 'passed', evidence_version: version, source_url: sourceUrl,
      provenance_status: 'verified_primary_source', source_sha256: 'f'.repeat(64), observed_at: observed, expires_at: '2026-12-20T18:00:00Z',
      privacy_clearance: { status: 'cleared' }, rights_clearance: { status: 'cleared_for_bounded_claim_support' } } },
  }
  const visual = { capture_version: 'capture-v1', source_commit: 'a'.repeat(40),
    bindings: claims.map((claim, i) => ({ public_claim: claim, product_identity: 'portfolio', asset_url: urls[i],
      asset_sha256: 'sha256:' + hashes[i], captured_at: observed, route: '/admin/agents/review-' + i, approved: true,
      privacy_fixture: 'synthetic', privacy_receipt: 'private visual marker', rights_status: 'cleared',
      capture_version: 'capture-v1', source_commit: 'a'.repeat(40), editable_source: '/review/steps', editable_source_sha256: 'sha256:' + 'b'.repeat(64),
      logo_source: '/amadutown-logo-upscaled.png', logo_source_sha256: 'sha256:' + 'd'.repeat(64), instagram_format: 'portrait_4_5',
      alt_text: claim, rollback: 'Discard candidate', expires_at: '2026-12-21T00:00:00Z' })) }
  const calendar: Row = {
    id: 'slot', campaign_id: 'campaign', channel: 'instagram', title: 'Intake workflow', planned_angle: 'Trace one handoff.',
    campaign_phase: 'teach', authorization_status: 'pending', due_status: 'planned', scheduled_for: slot, updated_at: version,
    metadata: { product_identity: 'portfolio', visual_human_qa_approved_at: observed, visual_source_manifest_sha256: 'd'.repeat(64),
      visual_asset_binding: { kind: 'carousel', source_manifest_sha256: 'd'.repeat(64), asset_sha256s: [...hashes], carousel_slide_urls: [...urls] },
      instagram_carousel_preflight: visual, external_execution_enabled: false, provider_generation_enabled: false,
      upload_enabled: false, schedule_enabled: false, publish_enabled: false, outreach_send_enabled: false },
  }
  db.setup = true
  db.tables = { attraction_campaigns: [{ id: 'campaign', name: 'Portfolio', status: 'active', product_identity: 'portfolio' }],
    agent_work_items: [], social_content_calendar_items: [calendar], social_content_queue: [], social_content_research_packets: [source],
    social_topic_source_receipts: [proof], social_content_platform_submission_receipts: [], social_content_publishes: [] }
  await authorizeCalendarDraftHandoff(calendar.id, { user: { id: 'editor' } })
  const linked = await linkResearch(new Request('http://localhost/link', { method: 'POST',
    body: JSON.stringify({ packet_ids: [source.id], mode: 'link_approved' }) }) as never, { params: { id: 'work' } })
  expect(linked.status).toBe(200)
  db.setup = false
  db.writes = []
  db.race = false
  vi.setSystemTime(new Date(now))
  return { calendar, proof, source, work: db.tables.agent_work_items[0], draft: db.tables.social_content_queue[0] }
}

describe('recurring Instagram draft generation', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-14T12:00:00Z'))
    vi.stubEnv('CRON_SECRET', 'synthetic-cron')
    vi.stubEnv('SOCIAL_CALENDAR_PREPARATION_NOTIFICATIONS_ENABLED', 'true')
    db.slack.mockClear()
    vi.stubGlobal('fetch', vi.fn(() => { throw new Error('Network forbidden') }))
  })
  afterEach(() => {
    expect(db.slack).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
    vi.useRealTimers()
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })
  it.each(modes)('assembles an internal caption and eight slides from the actual calendar and research handoffs %s', async query => {
    const { calendar, draft, work, proof, source } = await seed()
    const original = structuredClone({ draft, work, proof, source })
    expect(draft.post_text).toMatch(/^Calendar draft seed:/)
    expect(draft.carousel_slides).toBeUndefined()
    await sweep(query ? query + '&dry_run=1' : '?dry_run=1')
    expect(db.writes).toEqual([])
    const result = await sweep(query)
    expect(result.preparation_count ?? result.prepared_count).toBe(0)
    const saved = calendar.metadata.publish_preparation
    expect(result.draft_review_items).toEqual([{ calendar_item_id: 'slot', content_version: saved.content_version }])
    if (query) expect(result.rows[0].draft_candidate).toEqual(saved.draft_packet)
    expect(saved).toMatchObject({ status: 'draft_review', scheduled_for: slot, content_version: expect.stringMatching(/^[a-f0-9]{64}$/),
      draft_packet: { approval_status: 'draft_review', fields: { post_text: claims.join('\n\n'), carousel_slide_urls: urls },
        shared_source: { receipt_id: proof.receipt_id, packet_id: 'research', evidence_version: version, asset_sha256s: hashes },
        side_effects: { approve: false, publish: false, provider_calls: false, schedule: false } } })
    expect(saved.draft_packet.fields.carousel_slides.map((slide: Row) => slide.headline)).toEqual(claims)
    expect(JSON.stringify(saved)).not.toMatch(/private |Calendar draft seed|instagram_reels/)
    const projection = await getCampaignReviewBacklog('campaign')
    expect(projection).toMatchObject({ ready: 0, eligible: 0, rows: [{ state: 'draft_review', draft_candidate: saved.draft_packet }] })
    expect((await sweep(query)).draft_review_items).toEqual([])
    await sweep(query ? '' : modes[1])
    expect(db.writes).toEqual(['social_content_calendar_items'])
    expect({ draft, work, proof, source }).toEqual(original)
    expect(calendar.scheduled_for).toBe(slot)
  })
  type Fixture = Awaited<ReturnType<typeof seed>>
  function linkedEvidence(f: Fixture) {
    return [f.source.pattern_packet, f.work.metadata.insight.approved_research_patterns[0].pattern_packet]
      .map(pattern => pattern.practitioner_evidence)
  }
  const invalid: Array<[string, (f: Fixture) => void]> = [
    ['private source', f => { f.proof.privacy_classification = 'client_safe_summary' }],
    ['contradictory receipt type', f => {
      for (const evidence of linkedEvidence(f)) evidence.source_provenance[0].source_type = 'public_repost'
    }],
    ['prohibited claim', f => {
      for (const evidence of linkedEvidence(f)) evidence.disclosure_boundary.prohibited_details = [claims[2]]
    }],
    ['unresolved redaction', f => {
      for (const evidence of linkedEvidence(f)) evidence.redaction_receipt.unresolved_identifier_types = ['phone']
    }],
    ['ambiguous source URL', f => {
      const url = 'https://amadutown.com//unrelated'
      f.source.source_url = f.source.actor_metadata.source_freshness_receipt.source_url = f.proof.evidence_url = url
      f.work.metadata.insight.approved_research_patterns[0].source_url = url
    }],
    ['missing source', () => { db.tables.social_topic_source_receipts = [] }],
    ['edited approval', f => { f.proof.approved_summary += ' unreviewed' }],
    ['unverified expiry', f => { delete f.source.actor_metadata.source_freshness_receipt.evidence_version }],
    ['expired at release', f => { f.source.actor_metadata.source_freshness_receipt.expires_at = slot }],
    ['research drift', f => { f.source.pattern_packet.practitioner_evidence.supported_claims[0] = 'Unverified claim' }],
    ['mismatched product identity', f => { f.work.metadata.product_identity = 'other' }],
    ['missing asset', f => { f.calendar.metadata.visual_asset_binding.asset_sha256s.pop() }],
    ['malformed asset', f => { f.calendar.metadata.instagram_carousel_preflight.bindings[1] = null }],
    ['invalid visual version', f => {
      for (const m of [f.calendar.metadata, f.draft.rag_context.calendar_metadata]) m.instagram_carousel_preflight.capture_version = {}
    }],
    ['duplicate visual', f => {
      for (const m of [f.calendar.metadata, f.draft.rag_context.calendar_metadata]) {
        m.visual_asset_binding.asset_sha256s[0] = hashes[1]
        m.instagram_carousel_preflight.bindings[0].asset_sha256 = 'sha256:' + hashes[1]
      }
    }],
    ['untrusted asset origin', f => {
      for (const m of [f.calendar.metadata, f.draft.rag_context.calendar_metadata]) {
        m.visual_asset_binding.carousel_slide_urls[0] = m.instagram_carousel_preflight.bindings[0].asset_url = 'https://other.test/asset.png'
      }
    }],
    ['unapproved visual', f => {
      for (const m of [f.calendar.metadata, f.draft.rag_context.calendar_metadata]) m.instagram_carousel_preflight.bindings[0].approved = false
    }],
    ['changed handoff copy', f => { f.draft.post_text += ' Edited' }],
    ['edited hashtags', f => { f.draft.hashtags.push('#Edited') }],
    ['changed work permission', f => { f.work.metadata.side_effects.notify = true }],
    ['handoff owner drift', f => { f.work.metadata.authorized_by = 'other' }],
    ['nested submission lock', f => { f.work.metadata.platform_submission_orchestration.sideEffectsUntilFinalGate.upload = true }],
    ['prior uncertain submission', f => { f.draft.rag_context.platform_submission_gate = { status: 'pending', prior_gate: { status: 'uncertain' } } }],
    ['cancelled publication', () => { db.tables.social_content_publishes.push({ content_id: 'seed', status: 'skipped' }) }],
    ['prior packet version', () => { db.tables.social_content_platform_submission_receipts.push({ social_content_id: 'seed', content_updated_at: observed }) }],
    ['prior submission under another queue ID', () => { db.tables.social_content_platform_submission_receipts.push({ social_content_id: 'old', calendar_item_id: 'slot' }) }],
    ['earlier queue ID', () => { db.tables.social_content_queue.push({ id: 'old', status: 'cancelled', rag_context: { calendar_item_id: 'slot' } }) }],
    ['another work owner', f => { db.tables.agent_work_items.push({ ...f.work, id: 'duplicate' }) }],
    ['reused cancelled assets', f => { db.tables.social_content_calendar_items.push({ ...f.calendar, id: 'old', campaign_id: 'other',
      social_content_id: 'prior', due_status: 'cancelled', metadata: { visual_asset_binding: { asset_sha256s: [hashes[2]] } } }) }],
    ['stale slot', f => { f.draft.rag_context.scheduled_for = observed }],
  ]
  it.each(invalid)('blocks %s once without generating a candidate', async (_name, mutate) => {
    const f = await seed()
    mutate(f)
    await sweep(modes[1])
    expect(f.calendar.metadata.publish_preparation).toMatchObject({ status: 'blocked', blocker: expect.any(String),
      recovery_action: expect.stringContaining('calendar_item=slot'), retry_count: 0 })
    await sweep(modes[1])
    expect(db.writes).toEqual(['social_content_calendar_items'])
  })
  it.each(['expiry', 'version', 'packet'])('hides a stored draft when its %s changes and records one blocker', async field => {
    const { source, calendar } = await seed()
    await sweep()
    const saved = calendar.metadata.publish_preparation
    expect(saved.status).toBe('draft_review')
    vi.setSystemTime(new Date('2026-12-14T18:00:03Z'))
    if (field === 'expiry') source.actor_metadata.source_freshness_receipt.expires_at = slot
    else if (field === 'version') saved.content_updated_at = observed
    else saved.draft_packet.fields.post_text = 'Edited copy'
    const row = (await getCampaignReviewBacklog('campaign')).rows[0]
    expect(row.state).toBe('blocked')
    expect(row.draft_candidate).toBeUndefined()
    await sweep()
    expect(calendar.metadata.publish_preparation.status).toBe('blocked')
    await sweep(modes[1])
    expect(db.writes).toHaveLength(2)
  })
  it.each(['cancelled', 'blocked'])('preserves cancellation history on a %s preparation unchanged', async status => {
    const { calendar } = await seed()
    const cancellation = { status, cancelled_at: observed }
    calendar.metadata.publish_preparation = cancellation
    await sweep()
    await sweep(modes[1])
    expect(calendar.metadata.publish_preparation).toEqual(cancellation)
    expect(db.writes).toEqual([])
  })
  it('recovers once when a missing source becomes available without approving or editing the queue', async () => {
    const { proof, calendar, draft } = await seed()
    db.tables.social_topic_source_receipts = []
    await sweep()
    expect(calendar.metadata.publish_preparation.status).toBe('blocked')
    vi.setSystemTime(new Date('2026-12-14T18:00:02Z'))
    db.tables.social_topic_source_receipts.push(proof)
    await sweep(modes[1])
    expect(calendar.metadata.publish_preparation).toMatchObject({ status: 'draft_review', retry_count: 1 })
    await sweep()
    expect(draft.status).toBe('draft')
    expect(db.writes).toEqual(['social_content_calendar_items', 'social_content_calendar_items'])
  })
  it('loses a concurrent slot edit without writing a candidate', async () => {
    const { calendar } = await seed()
    db.race = true
    await sweep()
    expect(calendar.metadata.publish_preparation).toBeUndefined()
    expect(db.writes).toEqual([])
  })
})
