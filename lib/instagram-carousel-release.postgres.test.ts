// @vitest-environment node
import { createHash, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildApprovedSourceProjection } from './social-topic-source-receipts'
import { practitionerContentQaFixture } from './social-practitioner-content-qa-fixture'
import { validatePractitionerContentQuality } from './social-practitioner-content'
import { carouselFields, verifiedCarouselPackage, pristineInstagramPublish } from './agentified-instagram-carousel'
import { publishToInstagram } from './publishing/instagram'
import { authorizeCalendarDraftHandoff } from './social-content-calendar-handoff'
import { approveSocialContentItem } from './social-content-approval'
import { socialCopyVersion } from './social-copy-revision'
import { carouselPreparationBlocker } from './instagram-carousel-preparation'
import { prepareCampaignReviewBatch } from './campaign-review-backlog'
import { publishSocialContentItem } from './social-content-publisher'
import { POST as intake } from '@/app/api/admin/content/agentified/campaign/import/route'
import { POST as prepare } from '@/app/api/admin/social-content/[id]/prepare-instagram-platform-submission-review/route'
import { POST as finalApproval } from '@/app/api/admin/social-content/[id]/platform-submission/route'
import { releaseStore } from './social-release-safety.test-fixtures'
import { instagramCarouselReviews } from './agentified-instagram-review'

type Row = Record<string, any>
const mocks = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn(), create: vi.fn(), auth: vi.fn() }))
const calendarGuard = vi.hoisted(() => vi.fn(async (): Promise<Response | null> => null))
vi.mock('@/lib/social-calendar-review-gate', () => ({
  calendarReviewConflict: calendarGuard, calendarReviewBlocker: async () => null,
  campaignCalendarReviews: async (_admin: unknown, drafts: Array<{ rag_context: { calendar_item_id: string } }>) =>
    new Map(drafts.map(draft => [draft.rag_context.calendar_item_id, { version: 'reviewed', blocker: null }])),
}))
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: mocks }))
vi.mock('@/lib/agent-work-items', () => ({ createAgentWorkItem: mocks.create }))
vi.mock('@/lib/auth-server', () => ({ verifyAdmin: mocks.auth, isAuthError: () => false }))
vi.mock('@/lib/social-content-calendar-linkage', () => ({ syncCampaignCalendarForSocialContent: vi.fn() }))
// Only the test registry trusts these synthetic bytes. No real package or credentials.
const actor = randomUUID(), campaign = randomUUID(), research = randomUUID(), queue = randomUUID()
const hash = (s: string) => createHash('sha256').update(s).digest('hex')
const iso = (ms: number) => new Date(Date.now() + ms).toISOString()
const version = iso(-600000).replace(/\.\d+Z$/, '.123456+00:00')
const slot = iso(3600000), expiry = iso(86400000)
const claims = [
  'Every Friday, a nonprofit operations lead opened three spreadsheets to check one intake.',
  'Volunteer coverage changed weekly while the intake rules needed to stay stable.',
  'The practitioner checked one duplicate review queue before the Friday handoff.',
  'The team moved the rules into one reviewed queue and kept the decision with the operations lead.',
  'The duplicate review step disappeared from the weekly process.',
  'The team still needs time to measure the result of the change.',
  'Start with the repeated burden and keep one decision owner.',
  'Where does duplicate review still show up in your workflow?',
]
const caption = claims.join('\n\n')
const slides = claims.map((claim, i) => ({
  order: i + 1, claim, alt_text: 'Illustrated workflow step ' + (i + 1) + '. ' + claim,
  source_sha256: hash('source'), source_url: 'https://amadutown.com/agentified',
  asset_url: 'https://amadutown.com/review-assets/test/slide-' + i + '.png', asset_sha256: hash('image-' + i),
}))
const pins = {
  version: 1, product: 'agentified', reference: 'AW-IG-CAR-01', title: 'Who checked?', destination: '@amadutown',
  source_commit: 'a'.repeat(40), package_fingerprint: hash('package'), manifest_sha256: hash('manifest'),
  human_qa_sha256: hash('human decision'), expires_at: expiry,
  caption_sha256: hash(caption + '\n'), alt_text_sha256: hash(slides.map(s => 'Slide ' + s.order + '\n' + s.alt_text).join('\n\n') + '\n'),
  source_manifest_sha256: hash(JSON.stringify(slides.map(s => [s.order, s.asset_sha256, s.claim, s.source_sha256]))),
  source_order_sha256: hash(JSON.stringify(slides.map(s => [s.order, s.source_url, s.source_sha256]))),
}
const proof = buildApprovedSourceProjection({
  sourceGroup: 'repository_documents', sourceKind: 'approved_repository_document', sourceId: 'test',
  productIdentity: 'agentified', lifecycleStage: 'production_deployed', label: 'Test', approvedSummary: claims.join(' '),
  privacyClassification: 'public_safe', approvedAt: version, approvedBy: actor, provenance: 'Approved synthetic workflow',
  evidenceUrl: slides[0].source_url,
})
const binding = {
  product: pins.product, channel: 'instagram', reference: pins.reference, title: pins.title, destination: pins.destination,
  source_manifest_sha256: pins.source_manifest_sha256, package_fingerprint: pins.package_fingerprint, source_commit: pins.source_commit,
  manifest_sha256: pins.manifest_sha256, human_qa_sha256: pins.human_qa_sha256, asset_sha256s: slides.map(s => s.asset_sha256),
  scheduled_for: slot, expires_at: expiry, campaign_id: campaign, campaign_version: version,
  source_packet_id: research, source_receipt_id: proof.receipt_id, source_version: version,
}
const pack = { binding, ordered_slides: slides, caption, scope: 'internal_calendar_intake', authorized_at: version,
  visual_human_qa_approved_at: version, external_execution: false }
proof.metadata = { instagram_carousel: pack }

const review = {
  jit_refreshed_at: version, jit_refresh_packet_sha256: hash('refresh'), jit_refresh_status: 'passed_internal_review',
  review_checks: { source: 'pass_with_jit_refresh', privacy: 'pass', originality: 'pass' },
  content_packet_status: 'human_review_ready', external_execution: false, evidence_version: version,
  scheduled_for: slot, package_fingerprint: pins.package_fingerprint, source_manifest_sha256: pins.source_manifest_sha256,
}
function sourceFixture() {
  const fixture = structuredClone(practitionerContentQaFixture()) as Row
  const { practitioner_content_quality: quality, content_calibration: calibration } = fixture.rag_context
  calibration.experiment_tags.channel = 'instagram'
  quality.deterministic_visual.aspect_ratio = '4:5'
  quality.framework_application.content_shape = { format: 'reviewed_instagram_carousel', short_form_justification: 'The approved slide sequence contains the full operating example.' }
  quality.framework_application.copy_beats = { hook_tension: claims[0], practitioner_scene: claims[0], operational_constraint: claims[1],
    decision_mechanism: claims[3], proof_result_boundary: claims[4], practical_takeaway: claims[6], cta: claims[7] }
  Object.assign(quality.evidence_packet, { approved_public_details: claims.slice(0, 3), supported_claims: claims,
    source_provenance: [{ source_id: proof.receipt_id, source_type: proof.source_kind, approved_for_public_use: true, label: 'Synthetic workflow' }] })
  quality.evidence_packet.redaction_receipt.reviewed_at = version
  return { id: research, platform: 'instagram', source_url: proof.evidence_url, updated_at: version, status: 'approved',
    pattern_status: 'usable_framework', outlier_score: 87, privacy_notes: 'Approved anonymized public workflow',
    pattern_packet: { practitioner_content_quality: quality, practitioner_evidence: quality.evidence_packet,
      content_calibration: calibration, hormozi_framework: fixture.hormozi_framework, hook_structure: 'Opening scene' },
    actor_metadata: { instagram_carousel_review: review, source_freshness_receipt: {
      evidence_version: version, source_url: proof.evidence_url, source_sha256: slides[0].source_sha256,
      source_hashes: { [slides[0].source_url]: slides[0].source_sha256 }, status: 'passed', observed_at: version, expires_at: expiry,
      provenance_status: 'verified_primary_source', privacy_clearance: { status: 'cleared' }, rights_clearance: { status: 'cleared_for_bounded_claim_support' },
    } } }
}
const migration = (name: string) => readFileSync('supabase/migrations/' + name + '.sql', 'utf8')
const json = JSON.stringify
const request = (body: unknown) => new Request('http://localhost/test', { method: 'POST', body: json(body) }) as never
async function setup(db: PGlite) {
  await db.exec( `
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE TABLE attraction_campaigns(id uuid PRIMARY KEY,status text,slug text,starts_at timestamptz,ends_at timestamptz,updated_at timestamptz);
    CREATE TABLE social_content_calendar_items(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),campaign_id uuid,channel text,campaign_phase text,title text,
      planned_angle text,scheduled_for timestamptz,authorization_status text,due_status text,autonomy_eligible boolean,metadata jsonb,
      created_by uuid,agent_work_item_id uuid,social_content_id uuid,updated_at timestamptz DEFAULT now());
    CREATE TABLE social_content_queue(id uuid PRIMARY KEY,platform text,status text,target_platforms text[],content_format text,scheduled_for timestamptz,
      published_at timestamptz,platform_post_id text,reviewed_by uuid,image_url text,video_url text,companion_post_text text,cta_url text,cta_text text,
      hashtags text[],post_text text,carousel_slide_urls text[],carousel_slides jsonb,rag_context jsonb,updated_at timestamptz,hormozi_framework jsonb);
    CREATE FUNCTION touch() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.updated_at := now(); RETURN NEW; END $$;
    CREATE TRIGGER touch BEFORE UPDATE ON social_content_queue FOR EACH ROW EXECUTE FUNCTION touch();
    CREATE TABLE social_content_publishes(id uuid DEFAULT gen_random_uuid(),content_id uuid, platform text,status text, created_at timestamptz DEFAULT now(),
      updated_at timestamptz DEFAULT now(),error_message text,published_at timestamptz,platform_post_id text,platform_post_url text);
    CREATE TABLE social_content_research_packets(id uuid,status text,pattern_status text,pattern_packet jsonb,actor_metadata jsonb,
      privacy_notes text, source_url text,platform text, outlier_score numeric,updated_at timestamptz);
    CREATE TABLE agent_work_items(id uuid,title text,objective text,status text,priority text,owner_agent_key text,owner_runtime text,
      source_type text,source_id text,source_label text,source_run_id uuid,active_run_id uuid,overlap_group text,
      validation_summary text,approval_id uuid,metadata jsonb,idempotency_key text,updated_at timestamptz,blocker_summary text);
    CREATE TABLE agent_runs(id uuid,agent_key text,runtime text,kind text,title text,status text,subject_type text,subject_id text,
      subject_label text,current_step text,trigger_source text,triggered_by_user_id uuid,metadata jsonb,idempotency_key text,updated_at timestamptz,error_message text);
    CREATE TABLE agent_approvals(id uuid,run_id uuid,approval_type text,status text,requested_by_agent_key text,metadata jsonb,
      decided_by_user_id uuid,decided_at timestamptz,decision_notes text);
    CREATE TABLE social_content_decision_receipts(id uuid DEFAULT gen_random_uuid(),social_content_id uuid,agent_run_id uuid,agent_approval_id uuid,
      agent_work_item_id uuid,content_updated_at timestamptz,decision text,decided_by_user_id uuid,current_gate text,next_internal_gate text,
      receipt_bundle jsonb,candidate_projection jsonb,idempotency_key text,command_name text,command_payload jsonb,created_at timestamptz DEFAULT now());
    CREATE TABLE dark_castle_prerequisite_receipts(id uuid, social_content_id uuid, content_version text);
    CREATE TABLE agent_run_events(run_id uuid,event_type text,severity text,message text,metadata jsonb,idempotency_key text);
    CREATE FUNCTION public.update_updated_at_column() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.updated_at := now(); RETURN NEW; END $$;
  `)
  await db.exec(migration('20261010153000_social_topic_source_coverage').split('ALTER TABLE')[0])
  await db.exec(migration('20261102040000_reconcile_youtube_final_receipt_versions'))
  await db.exec(migration('20261213050000_prepare_instagram_platform_submission_review'))
  await db.exec(migration('20261215070000_agentified_instagram_carousel'))
  await db.query("INSERT INTO attraction_campaigns VALUES ($1,'active','agentified-workshop-test',now()-interval '1 day',now()+interval '5 day',$2)", [campaign,version])
  await db.query('INSERT INTO social_topic_source_receipts SELECT * FROM jsonb_populate_record(NULL::social_topic_source_receipts,$1)', [json({ ...proof,created_at:version,updated_at:version })])
  await db.query('INSERT INTO social_content_research_packets SELECT * FROM jsonb_populate_record(NULL::social_content_research_packets,$1)', [json(sourceFixture())])
}


async function rows(db: PGlite, table: string) {
  const result = await db.query<{ row: Row }>('SELECT to_jsonb(t) AS row FROM ' + table + ' t')
  return result.rows.map(r => r.row)
}
async function command(db: PGlite, name: string, params: Row) {
  const args = Object.keys(params).map((key, i) => key + ' => $' + (i + 1))
  const values = Object.values(params).map(v => v && typeof v === 'object' ? json(v) : v)
  const result = await db.query<{ result: Row }>('SELECT public.' + name + '(' + args.join(',') + ') AS result', values)
  return result.rows[0].result
}

beforeEach(() => {
  ;(instagramCarouselReviews as unknown as Row[]).push(pins)
  mocks.auth.mockResolvedValue({ user: { id: actor } })
  vi.stubGlobal('fetch', vi.fn(() => { throw new Error('Unexpected network') }))
})
afterEach(() => {
  ;(instagramCarouselReviews as unknown as Row[]).pop()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('approved Instagram carousel, synthetic PostgreSQL and in-memory transport', () => {
  it.each(['alt_text','claim','asset_sha256','order','source_url','source_sha256'])('rejects changed %s against an unchanged approval', key => {
    const changed: Row = structuredClone(pack)
    changed.ordered_slides[0][key] = 'changed'
    expect(verifiedCarouselPackage(changed)).toBeNull()
  })
  it('rejects an expired or unknown review and ambiguous pending rows', () => {
    expect(verifiedCarouselPackage(pack)).toBeTruthy()
    expect(verifiedCarouselPackage(pack, new Date(expiry))).toBeNull()
    expect(verifiedCarouselPackage({ ...pack, binding: { ...binding, human_qa_sha256: hash('substitute') } })).toBeNull()
    const pending = { content_id: queue, platform: 'instagram', status: 'pending', created_at: version, updated_at: version }
    for (const patch of [{ status: 'skipped' }, { error_message: 'uncertain' }, { platform_post_id: 'receipt' }, { updated_at: iso(-1) }]) {
      expect(pristineInstagramPublish([{ ...pending, ...patch }], queue)).toBe(false)
    }
    expect(pristineInstagramPublish([pending, pending], queue)).toBe(false)
  })
  it('rejects mutated requests before transport and verifies every image before creating even the first child', async () => {
    vi.useFakeTimers({toFake:['Date']})
    vi.setSystemTime(Date.parse(slot)+100)
    const store = releaseStore()
    store.tables.social_content_config=[config]
    mocks.from.mockImplementation(store.admin.from)
    const approved = verifiedCarouselPackage(pack)!
    const payload = {contentId:queue, postText:caption, instagramAccountId:'12345',releaseClaimId:randomUUID(),
      carouselReview:approved,carouselSlides:carouselFields(approved).carousel_slides,
      carouselSlideAltTexts:slides.map(s=>s.alt_text), carouselAssetHashes:binding.asset_sha256s,
      carouselSlideUrls:slides.map(s=>s.asset_url)}
    for (const patch of [{ctaText:claims[7]}, {videoUrl:'https://amadutown.com/test.mp4'},
      {carouselSlideAltTexts:undefined},{carouselSlideAltTexts:[...payload.carouselSlideAltTexts].reverse()},
      {carouselSlideUrls:[...payload.carouselSlideUrls].reverse()},{carouselAssetHashes:[...binding.asset_sha256s].reverse()},
      {carouselSlides:payload.carouselSlides.slice(0,7)}, {instagramAccountId:'123456'}]) {
      expect((await publishToInstagram({...payload,...patch})).success).toBe(false)
    }
    expect(fetch).not.toHaveBeenCalled()
    const image = (url:string) => new Response('image-'+slides.findIndex(s=>s.asset_url===url),{headers:{'content-type':'image/png'}})
    const transport = vi.fn(async (url:string, init:RequestInit)=>init.method==='GET' ? image(url===slides[7].asset_url ? slides[0].asset_url : url)
      : Response.json({id:'unexpected'}))
    vi.stubGlobal('fetch',transport)
    expect((await publishToInstagram(payload)).success).toBe(false)
    expect(transport.mock.calls.map(([,init])=>init.method)).toEqual(Array(8).fill('GET'))
    expect(store.writes).toHaveLength(0)
    store.tables.social_content_publishes=[{content_id:queue,platform:'instagram',status:'pending'}]
    transport.mockClear().mockImplementation(async (url,init)=>init.method==='GET' ? image(url)
      : Response.json({error:{message:'private provider payload'}},{status:400}))
    const log = vi.spyOn(console,'error').mockImplementation(()=>{})
    try {
      const result = await publishToInstagram(payload)
      expect(result.success).toBe(false)
      expect(transport).toHaveBeenCalledTimes(9)
      expect(store.publish()).toMatchObject({status:'failed',error_message:result.error})
      expect(json([result,store.writes,log.mock.calls])).not.toContain('private provider payload')
    } finally { log.mockRestore() }
  })
  it('imports one pending item, consumes the real handoff and six immutable receipts and sends exact alt text only after final approval', async () => {
    const db = new PGlite()
    try {
      await setup(db)
      mocks.rpc.mockImplementation(async (name, params) => ({ data: await command(db, name, params), error: null }))
      const source = sourceFixture()
      const workId = randomUUID()
      let work: Row = {}, draft: Row = {}, calendar: Row = {}
      mocks.create.mockImplementation(async input => {
        work = { ...input, id: workId, source_type: input.source.type, source_id: input.source.id, updated_at: version }
        return work
      })
      mocks.from.mockImplementation((table: string) => {
        const q: any = {
          eq: () => q, is: () => q, select: () => q, contains: () => q,
          single: async () => ({ data: table === 'social_content_calendar_items' ? calendar
            : table === 'social_content_queue' ? draft : { ...source, instagram_carousel_review: review } }),
          maybeSingle: async () => ({ data: table === 'social_topic_source_receipts' ? { ...proof, instagram_carousel: pack } : null }),
          insert: (values: Row) => { draft = { ...values, id: queue }; return q },
          update: (patch: Row) => { Object.assign(calendar, patch); return q },
        }
        return q
      })
      const body = { mode: 'instagram_carousel', action: 'preview', binding }
      await db.exec('BEGIN')
      await db.query("INSERT INTO social_content_calendar_items(channel,scheduled_for,due_status) SELECT 'linkedin',$1::timestamptz,'planned' FROM generate_series(1,3)",[slot])
      await expect(command(db,'intake_agentified_instagram_carousel',{ p_actor:actor,p_package:pack,p_preview:true })).rejects.toThrow('capacity')
      await db.exec('ROLLBACK')
      expect(await (await intake(request(body))).json()).toMatchObject({ preview: true, new_items: 1, external_execution: false })
      expect(await rows(db, 'social_content_calendar_items')).toHaveLength(0)
      body.action = 'prepare'
      expect(await (await intake(request(body))).json()).toMatchObject({ idempotent_replay: false })
      expect(await (await intake(request(body))).json()).toMatchObject({ idempotent_replay: true })
      await expect(command(db,'intake_agentified_instagram_carousel',{ p_actor: randomUUID(), p_package: pack, p_preview: false })).rejects.toThrow()
      const calendars = await rows(db,'social_content_calendar_items')
      expect(calendars).toHaveLength(1)
      calendar = calendars[0]
      expect(calendar).toMatchObject({ authorization_status: 'pending', autonomy_eligible: false, social_content_id: null })
      expect(mocks.create).not.toHaveBeenCalled()
      await authorizeCalendarDraftHandoff(calendar.id, { user: { id: actor } })
      expect(work.metadata).toMatchObject({ research_packet_ids: [research], insight: { approved_research_patterns: [{ packet_id: research }] } })
      expect(calendar.metadata.jit_refresh_packet_sha256).toBe(review.jit_refresh_packet_sha256)
      expect(draft).toMatchObject({ status: 'draft', post_text: caption, cta_url: null, hashtags: [], scheduled_for: null,
        carousel_slide_urls: slides.map(s => s.asset_url) })
      expect(draft.carousel_slides.map((s: Row) => s.alt_text)).toEqual(slides.map(s => s.alt_text))
      const quality = validatePractitionerContentQuality(draft as never)
      expect(quality.findings).toEqual([])
      expect(validatePractitionerContentQuality({ ...draft, platform: 'linkedin' } as never).status).toBe('blocked')
      const copy = structuredClone(draft)
      copy.rag_context.practitioner_content_quality.framework_application.content_shape.format = 'standard_post'
      expect(validatePractitionerContentQuality(copy as never).status).toBe('blocked')
      const copyStore = releaseStore({ ...draft, updated_at:iso(-700000) })
      copyStore.tables.social_content_publishes = []
      const expectedCopyVersion = socialCopyVersion(draft)
      const tampered = structuredClone(draft)
      tampered.carousel_slides[0].alt_text = 'Not reviewed'
      expect(socialCopyVersion(tampered)).not.toBe(expectedCopyVersion)
      const approval = await approveSocialContentItem({ admin:copyStore.admin as never,id:queue,reviewedByUserId:actor,expectedCopyVersion })
      expect(approval.publish_triggered).toBe(false)
      expect(approval.publishes).toMatchObject([{content_id:queue,platform:'instagram',status:'pending'}])
      // Separate synthetic human section decisions at a microsecond queue version.
      draft = { ...approval.item, updated_at:version }
      draft.rag_context.section_gate_reviews = { privacy: { status: 'approved' }, visual_assets: { status: 'approved' }, asset_packet: { status: 'approved' } }
      await db.query('INSERT INTO social_content_queue SELECT * FROM jsonb_populate_record(NULL::social_content_queue,$1)', [json(draft)])
      await db.query('INSERT INTO agent_work_items SELECT * FROM jsonb_populate_record(NULL::agent_work_items,$1)', [json(work)])
      await db.query("UPDATE social_content_calendar_items SET authorization_status='authorized',social_content_id=$1,metadata=$2", [queue,json(calendar.metadata)])
      const publication = copyStore.publish()
      await db.query("INSERT INTO social_content_publishes(content_id,platform,status) VALUES ($1,$2,$3)",[publication.content_id,publication.platform,publication.status])
      const receipts = Object.fromEntries(['source','voice','framework','privacy','visual','challenger'].map(k => [k, {
        receipt_kind:k, status:'approved', social_content_id:queue, campaign_id:campaign, calendar_item_id:calendar.id,
        receipt_id:'review-'+k, evidence_ref:'proof/'+k, evidence_sha256:hash(k), reviewed_by:actor,
        reviewed_at:version, content_updated_at:version, expires_at:expiry, external_execution:false,
        source_manifest_sha256:pins.source_manifest_sha256, package_fingerprint:pins.package_fingerprint,
        packet_id:research, source_version:version, manifest_sha256:pins.manifest_sha256,
        ...(k === 'visual' && { asset_count:8, asset_sha256s:binding.asset_sha256s, carousel_slide_urls:draft.carousel_slide_urls,
          alt_texts:slides.map(s=>s.alt_text), caption_sha256:pins.caption_sha256,human_qa_sha256:pins.human_qa_sha256 }),
      }]))
      const args = { p_social_content_id:queue, p_calendar_item_id:calendar.id, p_campaign_id:campaign,
        p_expected_content_updated_at:version, p_receipts:receipts, p_triggered_by_user_id:actor }
      const submit = (patch: Row = {}) => command(db,'prepare_fresh_instagram_carousel_review',{ ...args,...patch })
      for (const change of [
        "UPDATE agent_work_items SET metadata=metadata || '{\"publish_enabled\":true}'",
        "UPDATE agent_work_items SET metadata=metadata || '{\"scheduled_for\":\"2020-01-01T00:00:00Z\"}'",
        "UPDATE agent_work_items SET status='cancelled'",
        "UPDATE social_content_queue SET rag_context=rag_context || '{\"upload_enabled\":true}'",
        "UPDATE social_content_queue SET rag_context=rag_context || '{\"platform_submission_reconciliation\":{}}'",
        "UPDATE social_content_publishes SET status='skipped'",
        "UPDATE social_content_publishes SET error_message='prior attempt'",
        "UPDATE social_content_calendar_items SET due_status='cancelled'",
        "UPDATE social_content_research_packets SET actor_metadata='{}'",
        "UPDATE social_content_research_packets SET actor_metadata=actor_metadata - 'instagram_carousel_review'",
        "UPDATE social_content_calendar_items SET metadata=metadata - 'jit_refresh_packet_sha256'",
        "UPDATE attraction_campaigns SET status='paused'",
        "INSERT INTO social_content_queue(id,platform,post_text) SELECT gen_random_uuid(),'instagram',post_text FROM social_content_queue",
      ]) {
        await db.exec('BEGIN; ' + change)
        await expect(submit()).rejects.toThrow()
        await db.exec('ROLLBACK')
      }
      await expect(submit({ p_expected_content_updated_at:version.replace('456','457') })).rejects.toThrow()
      await expect(submit({ p_triggered_by_user_id:randomUUID() })).rejects.toThrow()
      await expect(submit({ p_receipts:{ ...receipts,visual:{ ...receipts.visual,alt_texts:[] } } })).rejects.toThrow()
      expect(await rows(db,'social_content_platform_submission_receipts')).toHaveLength(0)
      const response = await prepare(request({ mode:'fresh',expected_content_updated_at:version,source_content_updated_at:version,
        calendar_item_id:calendar.id,campaign_id:campaign,receipts }),{ params:{ id:queue } })
      expect(await response.json()).toMatchObject({ ok:true,packet:{ next_gate:'final_platform_submission_readiness' } })
      expect((await submit()).idempotent_replay).toBe(true)
      await expect(submit({ p_triggered_by_user_id:randomUUID() })).rejects.toThrow()
      const immutable = await rows(db,'social_content_platform_submission_receipts')
      expect(immutable).toHaveLength(6)
      await expect(db.exec("UPDATE social_content_platform_submission_receipts SET status='passed'")).rejects.toThrow('immutable')
      const current = (await rows(db,'social_content_queue'))[0]
      const linked = (await rows(db,'social_content_calendar_items'))[0]
      const pending = (await rows(db,'social_content_publishes'))[0]
      const evidence = { receipts: immutable, calendarIds:[calendar.id], publicationIds:[pending.id], verifiedPending:true }
      expect(carouselPreparationBlocker(linked,work,current,evidence,[source],new Date())).toBe('')
      expect(carouselPreparationBlocker(linked,work,current,{ ...evidence,verifiedPending:false },[source],new Date())).toMatch(/unattempted/)
      const packet = current.rag_context.mobile_decision_review
      expect(packet.source_content_updated_at).toBe(version)
      expect(packet.content_updated_at).toBe(current.updated_at)
      const backlog = releaseStore(current)
      Object.assign(backlog.tables, {
        social_content_calendar_items:[linked], attraction_campaigns:await rows(db,'attraction_campaigns'),
        social_content_platform_submission_receipts:immutable, social_content_publishes:[pending],
        social_content_research_packets:[source], agent_work_items:[work],
      })
      mocks.from.mockImplementation((table:string) => {
        const query = backlog.admin.from(table)
        query.order = () => query
        return query
      })
      const persistPreparation = async () => {
        await db.query('UPDATE agent_work_items SET metadata=$1,status=$2 WHERE id=$3',[json(work.metadata),work.status,work.id])
        await db.query('UPDATE social_content_calendar_items SET metadata=$1 WHERE id=$2',[json(linked.metadata),linked.id])
      }
      // Each backlog re-read must see the work stage already persisted.
      mocks.rpc.mockImplementation(async (name,params) => {
        await persistPreparation()
        return { data: await command(db,name,params), error:null }
      })
      const runBatch = () => prepareCampaignReviewBatch(campaign,{calendarItemIds:[linked.id],dueOnly:true,preserveSocialContent:true,syncCalendarPreparation:true})
      const batch = await runBatch()
      expect(batch.blocked_items).toEqual([])
      expect(batch.rows.map(r => r.state)).toEqual(['ready'])
      expect(batch.prepared_count).toBe(1)
      expect(linked.metadata.publish_preparation.status).toBe('ready')
      expect((await runBatch()).prepared_count).toBe(0)
      await persistPreparation()
      mocks.rpc.mockImplementation(async (name,params) => ({data:await command(db,name,params),error:null}))
      await db.query("SELECT record_social_content_stage_decision($1,$2,$3,'approve',$4,'synthetic-decision','approve_platform_submission')",
        [queue,packet.approval_id,packet.content_updated_at,actor])
      const check = () => command(db,'check_agentified_instagram_carousel',{p_package:pack,p_calendar_id:linked.id,p_content_id:queue})
      expect(await check()).toBe(true)
      for(const change of [
        "UPDATE agent_work_items SET metadata=metadata #- '{rolling_review,instagram,content_version}'",
        "UPDATE agent_work_items SET metadata=metadata #- '{rolling_review,instagram,lineage}'",
        "UPDATE agent_work_items SET metadata=metadata #- '{channel_lanes,instagram,draft_packet,shared_source,work_item_id}'",
        "UPDATE agent_work_items SET metadata=metadata #- '{side_effects,upload}'",
        "UPDATE social_content_calendar_items SET metadata=metadata - 'publish_preparation'",
        "UPDATE social_content_calendar_items SET metadata=metadata #- '{publish_preparation,evidence_version}'",
        "UPDATE social_content_calendar_items SET metadata=metadata #- '{platform_submission_review,approval_id}'",
      ]) {
        await db.exec('BEGIN; ' + change)
        await expect(check()).rejects.toThrow()
        await db.exec('ROLLBACK')
      }
      await exercisePublisher(db, linked, current.updated_at, pending)
    } finally { await db.close() }
  }, 30000)
})

const config = { platform:'instagram',is_active:true,
  credentials: { access_token:'fixture',ig_user_id:'12345',scope:'instagram_content_publish' },
  settings: { instagram_username:'amadutown',instagram_content_publish_permission:true,professional_account_confirmed:true,meta_page_linked:true } }
async function exercisePublisher(db:PGlite,linked:Row,reviewVersion:string,pending:Row) {
  const decided = (await rows(db,'social_content_queue'))[0]
  const store = releaseStore(decided)
  Object.assign(store.tables, {
    social_content_calendar_items:[linked],social_content_publishes:[pending],social_content_config:[config],
    social_content_platform_submission_receipts:await rows(db,'social_content_platform_submission_receipts'),
    social_content_decision_receipts:await rows(db,'social_content_decision_receipts'),
  })
  mocks.from.mockImplementation(store.admin.from)
  const admin = { ...store.admin, rpc:mocks.rpc }
  expect(decided.rag_context.platform_submission_gate.approved_version).toBe(reviewVersion)
  const approve = () => finalApproval(request({expected_updated_at:decided.updated_at,platforms:['instagram'],submit_after_approval:false}),{params:{id:queue}})
  const first = store.tables.social_content_platform_submission_receipts[0]
  first.receipt_payload.readiness_packet_id = randomUUID()
  expect((await approve()).status).toBe(409)
  first.receipt_payload.readiness_packet_id = decided.rag_context.mobile_decision_review.packet_id
  const final = await approve()
  expect(final.status, json(await final.json())).toBe(200)
  const publish = () => publishSocialContentItem({admin,id:queue,expectedUpdatedAt:store.item().updated_at,targetPlatforms:['instagram']})
  expect((await publish()).status).toBe(409)
  expect(fetch).not.toHaveBeenCalled()
  vi.useFakeTimers({toFake:['Date']})
  vi.setSystemTime(new Date(Date.parse(slot)+5000))
  store.item().carousel_slide_urls.reverse()
  expect((await publish()).status).toBe(409)
  store.item().carousel_slide_urls.reverse()
  expect(fetch).not.toHaveBeenCalled()
  const media:string[] = []
  const bodies:Row[] = []
  vi.stubGlobal('fetch',vi.fn(async (url:string,init:RequestInit) => {
    if(init.method==='GET'){
      media.push(url)
      return new Response('image-'+slides.findIndex(s=>s.asset_url===url),{headers:{'content-type':'image/png'}})
    }
    const body=Object.fromEntries(init.body as URLSearchParams)
    delete body.access_token
    bodies.push(body)
    return Response.json({id:'fake-'+bodies.length})
  }))
  const result = await publish()
  expect(result.status, json(result.body)).toBe(200)
  expect(media).toEqual(slides.map(s=>s.asset_url))
  expect(bodies).toEqual([
    ...slides.map(s=>({image_url:s.asset_url,alt_text:s.alt_text,is_carousel_item:'true'})),
    {caption,media_type:'CAROUSEL',children:slides.map(s=>'fake-'+s.order).join(',')},
    {creation_id:'fake-9'},
  ])
  expect(store.publish().status).toBe('published')
  await publish()
  expect(fetch).toHaveBeenCalledTimes(18)
}
