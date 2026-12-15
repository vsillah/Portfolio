import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import { supabaseAdmin } from '@/lib/supabase'
import { instagramInstant, hasPriorInstagramAttempt, ACCELERATED_INSTAGRAM_ID } from '@/lib/accelerated-instagram-calendar'
import { ACCELERATED_ACTIVATION_ITEMS } from '@/lib/accelerated-campaign-activation'
import { projectInstagramCarouselPreflight } from '@/lib/instagram-carousel-preflight'
import { validateSocialContentFinalCopyQuality } from '@/lib/social-content-lifecycle'
import { sanitizeApprovedSourceSummary, SOCIAL_TOPIC_LIFECYCLE_STAGES } from '@/lib/social-topic-source-receipts'
import { REVIEW_SIDE_EFFECTS } from '@/lib/campaign-review-cadence'
import { CALENDAR_SIDE_EFFECTS } from '@/lib/social-content-calendar'

type Row = Record<string, any>
type Inputs = { proof?: Row; duplicate: boolean; prior: boolean; ambiguousOwner: boolean }
const digest = (s: string) => createHash('sha256').update(s).digest('hex')
const validHash = (v: unknown) => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v)
const timestamp = z.iso.datetime({ offset: true })
const dated = (v: unknown, now: Date) => timestamp.safeParse(v).success && Date.parse(String(v)) <= now.getTime()
const list = (v: unknown): any[] => Array.isArray(v) ? v : []
const text = (v: unknown): v is string => typeof v === 'string' && Boolean(v.trim())
const https = (v: unknown) => {
  if (!text(v) || !/^https:\/\/\S+$/.test(v) || !URL.canParse(v)) return false
  const url = new URL(v)
  return url.href === v && !url.username && !url.password && !url.search && !url.hash
}
const ownedRaster = (v: unknown) => https(v) && /^https:\/\/amadutown\.com\/(campaigns|review-assets)\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.(png|jpe?g|webp)$/i.test(String(v))
const locked = ['external_execution_enabled', 'provider_generation_enabled', 'upload_enabled',
  'schedule_enabled', 'publish_enabled', 'outreach_send_enabled']

// Calendar authorization creates a scaffold, not a submission review. Never
// reinterpret a partial edit of an existing submission packet as a new seed.
export function isCarouselSeed(item: Row | undefined): item is Row {
  return item?.content_format === 'carousel' && item.status === 'draft'
    && item.carousel_slides == null && item.carousel_slide_urls == null && item.rag_context?.mobile_decision_review == null
}

// Never replace a cancellation or an existing release decision with a blocker.
export function preservesPriorPreparation(previous: Row | null | undefined) {
  return previous != null && (!['blocked', 'draft_review'].includes(previous.status)
    || hasPriorInstagramAttempt(previous) || previous.prior_gate != null || previous.platform_submission_gate != null
    || previous.schedule_cancelled_at != null || previous.publication_cancelled_at != null)
}

function proofId(source?: Row) {
  const provenance = source?.pattern_packet?.practitioner_evidence?.source_provenance
  return Array.isArray(provenance) && provenance.length === 1 && provenance[0]?.approved_for_public_use === true
    && text(provenance[0].source_id) && /^coverage:[a-f0-9]{32}$/.test(provenance[0].source_id) ? provenance[0].source_id as string : ''
}

function sharesAssets(binding: Row, other?: Row) {
  return (text(binding.source_manifest_sha256) && other?.source_manifest_sha256 === binding.source_manifest_sha256)
    || list(other?.asset_sha256s).some(hash => list(binding.asset_sha256s).includes(hash))
    || list(other?.carousel_slide_urls).some(url => list(binding.carousel_slide_urls).includes(url))
}

// Scan only ownership and asset references, including cancelled and completed
// slots outside this campaign. Never infer absence from a partial history.
export async function loadCarouselCandidateInputs(calendar: Row[], drafts: Row[], works: Row[], research: Row[]) {
  const seeds = calendar.filter(c => c.channel === 'instagram' && c.authorization_status === 'authorized'
    && isCarouselSeed(drafts.find(d => d.id === c.social_content_id)))
  const result = new Map<string, Inputs>()
  if (!seeds.length || seeds.length > 100) return result
  const sourceFor = (c: Row) => {
    const work = works.find(w => w.id === c.metadata?.platform_draft_handoff?.work_item_id)
    return research.find(r => r.id === work?.metadata?.research_packet_ids?.[0])
  }
  const ids = [...new Set(seeds.map(c => proofId(sourceFor(c))).filter(Boolean))]
  const calendarIds = seeds.map(c => c.id)
  const [proofs, slots, items, owners, submissions, linkedItems, priorSlots] = await Promise.all([
    ids.length ? supabaseAdmin.from('social_topic_source_receipts')
      .select('receipt_id, source_kind, source_id, product_identity, lifecycle_stage, approved_summary, approval_status, privacy_classification, provenance, evidence_url, summary_sha256, approved_at, approved_by, observed_at, raw_content_included')
      .in('receipt_id', ids) : { data: [], error: null },
    supabaseAdmin.from('social_content_calendar_items')
      .select('id, social_content_id, metadata->visual_asset_binding, work_id:metadata->platform_draft_handoff->>work_item_id, metadata->candidate_key, proof_id:metadata->publish_preparation->draft_packet->shared_source->>receipt_id')
      .eq('channel', 'instagram').limit(1000),
    supabaseAdmin.from('social_content_queue')
      .select('id, carousel_slide_urls, asset_sha256s:rag_context->mobile_decision_review->asset_sha256s, visual_asset_binding:rag_context->calendar_metadata->visual_asset_binding')
      .eq('platform', 'instagram').limit(1000),
    supabaseAdmin.from('agent_work_items').select('id, source_id').eq('source_type', 'social_content_calendar_authorization')
      .in('source_id', seeds.map(c => c.id)).limit(1000),
    supabaseAdmin.from('social_content_platform_submission_receipts').select('social_content_id, calendar_item_id')
      .in('social_content_id', seeds.map(c => c.social_content_id)).limit(1000),
    supabaseAdmin.from('social_content_queue').select('id, calendar_item_id:rag_context->>calendar_item_id')
      .in('rag_context->>calendar_item_id', calendarIds).limit(1000),
    supabaseAdmin.from('social_content_platform_submission_receipts').select('calendar_item_id')
      .in('calendar_item_id', calendarIds).limit(1000),
  ])
  if ([proofs, slots, items, owners, submissions, linkedItems, priorSlots].some(r => r.error || !Array.isArray(r.data) || r.data.length >= 1000)) return result
  for (const c of seeds) {
    const binding = c.metadata?.visual_asset_binding ?? {}
    const workId = c.metadata?.platform_draft_handoff?.work_item_id
    const linked = owners.data.filter((w: Row) => w.source_id === c.id)
    const queueOwners = linkedItems.data.filter((i: Row) => i.calendar_item_id === c.id)
    const receiptId = proofId(sourceFor(c))
    const matches = proofs.data.filter((p: Row) => p.receipt_id === receiptId)
    result.set(c.id, {
      proof: matches.length === 1 ? matches[0] : undefined,
      ambiguousOwner: linked.length !== 1 || linked[0].id !== workId
        || queueOwners.length !== 1 || queueOwners[0].id !== c.social_content_id
        || !slots.data.some((s: Row) => s.id === c.id && s.social_content_id === c.social_content_id)
        || !items.data.some((i: Row) => i.id === c.social_content_id),
      prior: submissions.data.some((s: Row) => s.social_content_id === c.social_content_id)
        || priorSlots.data.some((s: Row) => s.calendar_item_id === c.id),
      duplicate: seeds.some(other => other.id !== c.id && receiptId && proofId(sourceFor(other)) === receiptId)
        || slots.data.some((s: Row) => s.id !== c.id && (s.social_content_id === c.social_content_id || (receiptId && s.proof_id === receiptId)
        || s.work_id === workId || sharesAssets(binding, s.visual_asset_binding)
        || (text(c.metadata?.candidate_key) && s.candidate_key === c.metadata.candidate_key)))
        || items.data.some((i: Row) => i.id !== c.social_content_id && (sharesAssets(binding, i) || sharesAssets(binding, i.visual_asset_binding))),
    })
  }
  return result
}

function approvedSource(source: Row, proof: Row | undefined, product: string, slot: number, now: Date) {
  const freshness = source.actor_metadata?.source_freshness_receipt
  const pattern = source.pattern_packet
  const practitioner = pattern?.practitioner_evidence
  const redaction = practitioner?.redaction_receipt
  if (!proof || !text(product) || product === 'unassigned_product' || proof.product_identity !== product
    || !['approved_repository_implementation', 'approved_repository_document', 'amadutown_product', 'app_prototype'].includes(proof.source_kind)
    || !text(proof.source_id) || !text(proof.provenance) || !text(proof.approved_by) || !SOCIAL_TOPIC_LIFECYCLE_STAGES.includes(proof.lifecycle_stage)
    || !dated(proof.observed_at, now) || !dated(proof.approved_at, now) || Date.parse(proof.observed_at) > Date.parse(proof.approved_at)
    || proof.approval_status !== 'approved' || proof.privacy_classification !== 'public_safe' || proof.raw_content_included !== false
    || proof.receipt_id !== proofId(source) || !text(proof.approved_summary) || digest(proof.approved_summary) !== proof.summary_sha256
    || proof.receipt_id !== 'coverage:' + digest([proof.source_kind, proof.source_id, product, proof.lifecycle_stage, proof.summary_sha256].join('|')).slice(0, 32)
    || proof.evidence_url !== source.source_url) {
    return 'Link one approved public-safe first-party product receipt with a matching summary digest and product identity.'
  }
  if (source.status !== 'approved' || source.pattern_status !== 'usable_framework' || !Number.isFinite(source.outlier_score)
    || !text(source.privacy_notes) || !https(source.source_url) || !/^https:\/\/amadutown\.com\/[\w-]+(?:\/[\w-]+)*\/?$/.test(source.source_url) || !dated(source.updated_at, now)
    || !text(pattern?.source_use_boundary) || !text(pattern?.hook_structure)
    || freshness?.status !== 'passed' || freshness.evidence_version !== source.updated_at
    || freshness.source_url !== source.source_url || !validHash(freshness.source_sha256)
    || freshness.provenance_status !== 'verified_primary_source' || freshness.privacy_clearance?.status !== 'cleared'
    || freshness.rights_clearance?.status !== 'cleared_for_bounded_claim_support'
    || !dated(freshness.observed_at, now) || Date.parse(freshness.observed_at) > Date.parse(source.updated_at)
    || !timestamp.safeParse(freshness.expires_at).success || Date.parse(freshness.expires_at) <= slot) {
    return 'Refresh the linked approved framework, outlier score, source verification and rights clearance through the calendar slot.'
  }
  if (practitioner?.status !== 'approved' || practitioner.disclosure_boundary?.classification !== 'anonymized'
    || !text(practitioner.disclosure_boundary.summary) || !Array.isArray(practitioner.disclosure_boundary.prohibited_details)
    || practitioner.disclosure_boundary.prohibited_details.some((detail: unknown) => !text(detail) || proof.approved_summary.toLowerCase().includes(detail.trim().toLowerCase()))
    || practitioner.source_provenance[0].source_type !== proof.source_kind
    || redaction?.status !== 'passed' || !text(redaction.receipt_id) || !dated(redaction.reviewed_at, now)
    || Date.parse(redaction.reviewed_at) > Date.parse(source.updated_at)
    || !isDeepStrictEqual(redaction.unresolved_identifier_types, [])) {
    return 'Obtain approved anonymized practitioner evidence and a dated redaction check with no unresolved identifiers.'
  }
  return ''
}

export function buildCarouselCandidate(input: {
  campaign: Row; calendar: Row; work: Row; item: Row; sources: Array<Row | undefined>; history?: Inputs
  evidence?: { receipts: Row[]; calendarIds: string[]; publicationIds: string[] }
  untouched: boolean; now: Date
}) {
  const { campaign, calendar, work, item, sources, history, evidence, now } = input
  const meta = calendar.metadata, wm = work.metadata ?? {}, context = item.rag_context
  const handoff = meta.platform_draft_handoff, gate = context?.platform_submission_gate
  const slot = instagramInstant(calendar.scheduled_for)
  const fail = (blocker: string) => ({ blocker, packet: null })
  if (!input.untouched || item.status !== 'draft' || item.platform !== 'instagram' || !isDeepStrictEqual(item.target_platforms, ['instagram'])
    || !isCarouselSeed(item) || item.hormozi_framework?.framework_type !== 'campaign_calendar_handoff'
    || !isDeepStrictEqual(item.hashtags, ['#AIProduct', '#ProductManagement', '#AmaduTownAdvisory'])
    || item.video_generation_method !== 'none' || wm.approval_boundary !== 'internal_platform_draft_handoff_only'
    || context?.source !== 'social_content_calendar_authorization' || context.authorization_status !== 'authorized'
    || context.channel !== 'instagram' || context.publish_gate !== 'platform_review_gated'
    || context.campaign_id !== campaign.id || context.calendar_item_id !== calendar.id || context.campaign_phase !== calendar.campaign_phase
    || context.planned_angle !== calendar.planned_angle || wm.insight?.title !== calendar.title
    || meta.draft_handoff_only !== true || !dated(meta.authorized_at, now) || !dated(handoff?.created_at, now)
    || !dated(context.authorized_at, now) || !dated(wm.authorized_at, now) || !text(meta.authorized_by)
    || meta.authorized_by !== context.authorized_by || meta.authorized_by !== wm.authorized_by
    || handoff?.kind !== 'instagram_social_content_draft' || handoff.status !== 'queued' || handoff.social_content_id !== item.id
    || work.source_id !== calendar.id || work.status !== 'queued' || !dated(work.updated_at, now)
    || !dated(item.updated_at, now) || !dated(calendar.updated_at, now) || calendar.due_status !== 'planned'
    || !slot || Date.parse(slot) <= now.getTime() || instagramInstant(context.scheduled_for) !== slot || instagramInstant(wm.scheduled_for) !== slot
    || ['cta_text', 'cta_url', 'voiceover_text', 'image_url', 'video_url', 'companion_post_text', 'carousel_pdf_url',
      'image_prompt', 'framework_visual_type', 'youtube_title', 'youtube_description'].some(key => item[key] != null)) {
    return fail('Use an untouched authorized carousel seed with matching work, queue and future calendar versions. Preserve edits in the existing draft.')
  }
  if (!history || history.ambiguousOwner || !evidence || !isDeepStrictEqual(evidence.calendarIds, [calendar.id]) || history.duplicate) {
    return fail('Verify one calendar and work owner. Replace any carousel assets or source key already used by another item, including cancellations.')
  }
  if (item.id === ACCELERATED_INSTAGRAM_ID || calendar.id === ACCELERATED_ACTIVATION_ITEMS[ACCELERATED_INSTAGRAM_ID].calendarId
    || history.prior || evidence.receipts.length || evidence.publicationIds.length
    || item.scheduled_for !== null || item.published_at != null || item.platform_post_id != null || item.platform_post_url != null
    || (gate != null && (gate.status !== 'pending' || hasPriorInstagramAttempt(gate) || Object.keys(gate).some(k => k !== 'status')))
    || [meta, wm, context, context.calendar_metadata, handoff].some(record => !record || hasPriorInstagramAttempt(record)
      || (record !== context && record.platform_submission_gate != null)
      || ['prior_gate', 'platform_submission_reconciliation', 'platform_submission_review', 'schedule_recovery_resolution',
        'schedule_cancelled_at', 'publication_cancelled_at', 'accelerated_campaign_activation', 'latest_internal_decision'].some(k => record[k] != null)
      || Object.values(record.platform_submission_orchestration?.sideEffectsUntilFinalGate ?? {}).some(v => v !== false))
    || wm.rolling_review?.instagram || wm.rolling_review_claims?.instagram || wm.channel_lanes?.instagram?.draft_packet
    || (wm.channel_lanes?.instagram && wm.channel_lanes.instagram.status !== 'not_started')
    || preservesPriorPreparation(meta.publish_preparation)
    || context.external_execution_enabled !== false || wm.external_execution_enabled !== false
    || wm.side_effects?.social_content_draft_created !== true || Object.keys(CALENDAR_SIDE_EFFECTS).some(k => wm.side_effects?.[k] !== false)
    || Object.entries(wm.side_effects ?? {}).some(([key, value]) => key !== 'social_content_draft_created' && value !== false)
    || locked.some(k => meta[k] !== false || context.calendar_metadata?.[k] !== false
      || (context[k] != null && context[k] !== false) || (wm[k] != null && wm[k] !== false))) {
    return fail('Require a fresh unattempted slot with all execution locks closed. Preserve prior submissions, reviews and cancellations.')
  }
  const source = sources[0], proof = history.proof
  const linked = wm.insight?.approved_research_patterns
  if (sources.length !== 1 || !source || !isDeepStrictEqual(wm.research_packet_ids, [source.id]) || !Array.isArray(linked) || linked.length !== 1
    || linked[0]?.packet_id !== source.id || linked[0].source_url !== source.source_url || linked[0].platform !== source.platform
    || linked[0].pattern_status !== source.pattern_status || linked[0].privacy_notes !== source.privacy_notes
    || !isDeepStrictEqual(linked[0].pattern_packet, source.pattern_packet) || linked[0].outlier_score !== source.outlier_score) {
    return fail('Link exactly one current approved first-party research packet in Social Insights. Refresh any changed pattern or outlier evidence.')
  }
  const identities = [campaign.metadata?.product_identity, campaign.product_identity, campaign.product_id, campaign.metadata?.product_id,
    meta.product_identity, context.product_identity, meta.instagram_carousel_preflight?.product_identity, source.product_identity,
    wm.product_identity, wm.insight?.product_identity, source.pattern_packet?.product_identity, source.actor_metadata?.product_identity,
    meta.visual_asset_binding?.product_identity, context.calendar_metadata?.product_identity].filter(v => v != null)
  if (new Set(identities).size !== 1 || !text(identities[0]) || !/^[a-z0-9_]+$/.test(identities[0])) {
    return fail('Reconcile the campaign, handoff, proof and visual product identity before preparing this carousel.')
  }
  const product = identities[0]
  const issue = approvedSource(source, proof, product, Date.parse(slot), now)
  if (issue || !proof) return fail(issue)
  const binding = meta.visual_asset_binding
  const visual = meta.instagram_carousel_preflight ?? context.instagram_carousel_preflight
  const assets = list(visual?.bindings), urls = list(binding?.carousel_slide_urls), hashes = list(binding?.asset_sha256s)
  const claims = list(source.pattern_packet.practitioner_evidence.supported_claims)
  const snapshot = context.calendar_metadata
  if (binding?.kind !== 'carousel' || !isDeepStrictEqual(binding, snapshot?.visual_asset_binding)
    || !text(visual?.capture_version) || !text(visual?.source_commit)
    || !validHash(binding.source_manifest_sha256) || binding.source_manifest_sha256 !== meta.visual_source_manifest_sha256
    || snapshot.visual_source_manifest_sha256 !== meta.visual_source_manifest_sha256
    || snapshot.visual_human_qa_approved_at !== meta.visual_human_qa_approved_at
    || !isDeepStrictEqual(snapshot?.instagram_carousel_preflight ?? context.instagram_carousel_preflight, visual)
    || (context.instagram_carousel_preflight != null && !isDeepStrictEqual(context.instagram_carousel_preflight, visual))
    || !dated(meta.visual_human_qa_approved_at, now) || assets.length !== 8 || hashes.length !== 8 || urls.length !== 8
    || new Set(hashes).size !== 8 || new Set(urls).size !== 8 || !urls.every(ownedRaster) || !hashes.every(validHash)
    || assets.some((a, i) => !text(a?.route) || !text(a.editable_source) || !text(a.logo_source)
      || !text(a.editable_source_sha256) || !text(a.logo_source_sha256)
      || !/^sha256:[a-f0-9]{64}$/.test(a.editable_source_sha256) || !/^sha256:[a-f0-9]{64}$/.test(a.logo_source_sha256)
      || a.asset_sha256 !== 'sha256:' + hashes[i] || a.asset_url !== urls[i]
      || !dated(a.captured_at, now) || Date.parse(a.captured_at) > Date.parse(meta.visual_human_qa_approved_at)
      || a.product_identity !== product || !timestamp.safeParse(a.expires_at).success)) {
    return fail('Bind eight distinct approved carousel URLs and ordered asset hashes to the authorized visual manifest, product and capture dates.')
  }
  if (claims.length !== 8 || new Set(claims).size !== 8 || !claims.every(text)
    || !isDeepStrictEqual(claims, assets.map(asset => asset.public_claim))
    || (source.pattern_packet.supported_claims != null && !isDeepStrictEqual(source.pattern_packet.supported_claims, claims))
    || claims.join(' ') !== proof.approved_summary || sanitizeApprovedSourceSummary(proof.approved_summary) !== proof.approved_summary
    || claims.some(claim => /\[.*redacted\]|https?:|\b[a-f0-9]{40,64}\b/i.test(claim))) {
    return fail('Match each slide claim in order to the approved public-safe summary. Remove private, unsupported or altered wording.')
  }
  const fields = {
    content_format: 'carousel', post_text: claims.join('\n\n'), carousel_slide_urls: urls,
    carousel_slides: claims.map((headline, i) => ({
      type: i === 0 ? 'cover' as const : i === 7 && headline.endsWith('?') ? 'cta' as const : 'principle' as const, headline,
    })),
  }
  const check = projectInstagramCarouselPreflight({
    routes: assets.map(a => ({ route: a.route, label: a.alt_text })), bindings: assets, postText: fields.post_text,
    sourceCommit: visual.source_commit, captureVersion: visual.capture_version, now: slot,
  })
  if (check.status !== 'ready_for_review' || assets.some(a => sanitizeApprovedSourceSummary(a.alt_text) !== a.alt_text)
    || validateSocialContentFinalCopyQuality({ ...fields, carousel_slides: fields.carousel_slides.map((slide, i) => ({ ...slide, caption: assets[i].alt_text })) }).status !== 'passed') {
    return fail('Resolve the visual preflight, rights, expiry, privacy or public-copy findings for every slide before review.')
  }
  return { blocker: '', packet: {
    channel: 'instagram', approval_status: 'draft_review', fields, side_effects: REVIEW_SIDE_EFFECTS,
    shared_source: {
      campaign_id: campaign.id, calendar_item_id: calendar.id, scheduled_for: calendar.scheduled_for, work_item_id: work.id,
      social_content_id: item.id, content_updated_at: item.updated_at, product_identity: product,
      packet_id: source.id, evidence_version: source.updated_at, source_url: source.source_url,
      source_sha256: source.actor_metadata.source_freshness_receipt.source_sha256,
      source_expires_at: source.actor_metadata.source_freshness_receipt.expires_at, outlier_score: source.outlier_score,
      receipt_id: proof.receipt_id, summary_sha256: proof.summary_sha256,
      redaction_receipt_sha256: digest(source.pattern_packet.practitioner_evidence.redaction_receipt.receipt_id),
      source_manifest_sha256: binding.source_manifest_sha256, asset_sha256s: hashes,
      source_commit: visual.source_commit, capture_version_sha256: digest(visual.capture_version),
      visual_evidence: assets.map(a => ({ route_sha256: digest(a.route), captured_at: a.captured_at, privacy_receipt_sha256: digest(a.privacy_receipt),
        rights_status: a.rights_status, expires_at: a.expires_at })),
    },
  } }
}
