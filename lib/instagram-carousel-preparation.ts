import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import { agentifiedCarouselCheck, matchesCarouselMedia, pristineInstagramPublish, verifiedCarouselPackage } from '@/lib/agentified-instagram-carousel'
import { SOCIAL_CONTENT_DECISION_RECEIPT_KEYS as kinds } from '@/lib/social-content-decision-receipts'
import { ACCELERATED_INSTAGRAM_ID, hasPriorInstagramAttempt, instagramInstant } from '@/lib/accelerated-instagram-calendar'
import {
  ACCELERATED_ACTIVATION_ITEMS, ACCELERATED_CAMPAIGN_ID, acceleratedCopyHash,
  approvedRasterHashes, hasExactAcceleratedRasterBinding,
} from '@/lib/accelerated-campaign-activation'

type Row = Record<string, any>
type Evidence = { receipts: Row[]; publicationIds: string[]; calendarIds: string[]; verifiedPending?: boolean }
const timestamp = z.iso.datetime({ offset: true })
// These two pins are private to accelerated-campaign-activation. Keep review
// independent of its account/dispatch checks and never fabricate an activation.
const acceleratedManifest = '6cc68cc04befaeee4e946db98c3610d3152e5cec56dc63fa6f1b00047ba34297'
const acceleratedJit = '039488c2ef7fa22f6872617f70060893c49d03ee0936170379a44a2e1f9a18b8'
const locks = ['external_execution_enabled', 'provider_generation_enabled', 'upload_enabled',
  'schedule_enabled', 'publish_enabled', 'outreach_send_enabled']
const validTime = (v: unknown): v is string => timestamp.safeParse(v).success && Number.isFinite(Date.parse(String(v)))
const nonempty = (v: unknown): v is string => typeof v === 'string' && Boolean(v.trim())
const digest = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v)
const https = (v: unknown) => {
  if (!nonempty(v) || !/^https:\/\/\S+$/.test(v) || !URL.canParse(v)) return false
  const url = new URL(v)
  return url.protocol === 'https:' && !url.username && !url.password
}

// The review path needs neither account credentials nor an activation lookup.
// Bound the reads and fail closed on truncated or unavailable evidence.
export async function loadCarouselEvidence(calendar: Row[], drafts: Row[], supabaseAdmin: typeof import('@/lib/supabase').supabaseAdmin) {
  const ids = new Set(calendar.filter(c => c.channel === 'instagram').map(c => c.social_content_id))
  const items = drafts.filter(d => ids.has(d.id) && d.content_format === 'carousel' && validTime(d.updated_at))
  const result = new Map<string, Evidence>()
  for (let offset = 0; offset < items.length; offset += 40) {
    const batch = items.slice(offset, offset + 40)
    const keys = batch.map(d => d.id)
    const [receipts, publications, links] = await Promise.all([
      supabaseAdmin.from('social_content_platform_submission_receipts').select('*')
        .in('social_content_id', keys).in('content_updated_at', batch.map(d => d.updated_at)).limit(1000),
      supabaseAdmin.from('social_content_publishes').select('id, content_id, platform, status, created_at, updated_at, error_message, platform_post_id, platform_post_url, published_at').in('content_id', keys).limit(1000),
      supabaseAdmin.from('social_content_calendar_items').select('id, social_content_id').in('social_content_id', keys).limit(1000),
    ])
    if ([receipts, publications, links].some(r => r.error || !Array.isArray(r.data) || r.data.length >= 1000)) continue
    for (const item of batch) {
      const pending = publications.data.filter((r: Row) => r.content_id === item.id)
      const pack = verifiedCarouselPackage(item.rag_context?.calendar_metadata?.instagram_carousel)
      result.set(item.id, {
        ...(pack && { verifiedPending: pristineInstagramPublish(pending, item.id)
          && await agentifiedCarouselCheck(supabaseAdmin, item, pack) }),
        receipts: receipts.data.filter((r: Row) => r.social_content_id === item.id && r.content_updated_at === item.updated_at)
          .sort((a: Row, b: Row) => String(a.receipt_kind).localeCompare(String(b.receipt_kind))),
        publicationIds: publications.data.filter((r: Row) => r.content_id === item.id).map((r: Row) => r.id).sort(),
        calendarIds: links.data.filter((r: Row) => r.social_content_id === item.id).map((r: Row) => r.id).sort(),
      })
    }
  }
  return result
}

function micros(value: string) {
  return Date.parse(value) * 1000 + Number((value.match(/\.(\d+)/)?.[1] ?? '').padEnd(6, '0').slice(3, 6))
}

export function matchingReceipts(item: Row, calendar: Row, receipts: Row[], now: Date) {
  const packet = item.rag_context.mobile_decision_review
  const version = item.updated_at
  const manifest = calendar.metadata.visual_source_manifest_sha256
  const hashes = packet?.asset_sha256s
  const urls = item.carousel_slide_urls
  const pack = verifiedCarouselPackage(calendar.metadata.instagram_carousel, now)
  if (calendar.metadata.instagram_carousel != null || item.rag_context.calendar_metadata?.instagram_carousel != null) {
    if (!pack || !isDeepStrictEqual(pack, item.rag_context.calendar_metadata?.instagram_carousel) || !matchesCarouselMedia(item, pack)
      || pack.binding.campaign_id !== calendar.campaign_id || instagramInstant(pack.binding.scheduled_for) !== instagramInstant(calendar.scheduled_for)
      || packet?.source_packet_id !== pack.binding.source_packet_id || manifest !== pack.binding.source_manifest_sha256
      || !isDeepStrictEqual(hashes, pack.binding.asset_sha256s) || packet.calendar_item_id !== calendar.id
      || packet.campaign_id !== calendar.campaign_id || packet.platform !== 'instagram'
      || calendar.metadata.platform_submission_review?.content_updated_at !== version
      || calendar.metadata.platform_submission_review?.work_item_id !== packet.work_item_id
      || calendar.metadata.platform_submission_review?.approval_id !== packet.approval_id) return false
  }
  if (packet?.content_id !== item.id || packet.content_updated_at !== version || packet.external_execution !== false
    || packet.current_gate !== 'platform_submission' || packet.next_gate !== 'final_platform_submission_readiness'
    || !nonempty(packet.packet_id) || !nonempty(packet.source_packet_id) || packet.packet_id === packet.source_packet_id
    || (packet.platform != null && packet.platform !== 'instagram')
    || (packet.calendar_item_id != null && packet.calendar_item_id !== calendar.id)
    || (packet.campaign_id != null && packet.campaign_id !== calendar.campaign_id)
    || !digest(manifest) || packet.source_manifest_sha256 !== manifest
    || calendar.metadata.visual_asset_binding?.kind !== 'carousel'
    || calendar.metadata.visual_asset_binding.source_manifest_sha256 !== manifest
    || !Array.isArray(hashes) || hashes.length !== 8 || !hashes.every(digest) || new Set(hashes).size !== hashes.length
    || !Array.isArray(urls) || urls.length !== hashes.length || !urls.every(https) || new Set(urls).size !== urls.length
    || !Array.isArray(item.carousel_slides) || item.carousel_slides.length !== hashes.length
    || !item.carousel_slides.every((slide: Row) => nonempty(slide?.headline))
    || !packet.receipts || Object.keys(packet.receipts).length !== kinds.length
    || receipts.length !== kinds.length || new Set(receipts.map(r => String(r.receipt_id).trim())).size !== kinds.length) return false

  // The original Accelerated set has a pinned public URL and digest for each
  // position. Other sets must bind their URL order in the immutable visual row.
  const expected = ACCELERATED_ACTIVATION_ITEMS[ACCELERATED_INSTAGRAM_ID]
  const accelerated = item.id === ACCELERATED_INSTAGRAM_ID || calendar.id === expected.calendarId
  const pinnedAssets = manifest === acceleratedManifest && hasExactAcceleratedRasterBinding(item, expected.assetCount)
    && isDeepStrictEqual(hashes, approvedRasterHashes(expected.assetCount))
  if (accelerated && (item.id !== ACCELERATED_INSTAGRAM_ID || calendar.id !== expected.calendarId
    || calendar.campaign_id !== ACCELERATED_CAMPAIGN_ID || acceleratedCopyHash(item) !== expected.copyHash
    || !pinnedAssets || calendar.metadata.jit_refresh_packet_sha256 !== acceleratedJit)) return false

  return kinds.every(kind => {
    const row = receipts.find(r => r.receipt_kind === kind)
    const review = packet.receipts[kind]
    if (!row || !review || row.calendar_item_id !== calendar.id || row.campaign_id !== calendar.campaign_id
      || row.status !== 'approved' || review.status !== row.status || review.content_updated_at !== version
      || !nonempty(row.receipt_id) || review.receipt_id !== row.receipt_id || !nonempty(row.evidence_ref)
      || !digest(row.evidence_sha256) || !validTime(row.source_content_updated_at)
      || micros(row.source_content_updated_at) >= micros(version)
      || row.source_content_updated_at !== receipts[0].source_content_updated_at
      || (packet.source_content_updated_at != null && packet.source_content_updated_at !== row.source_content_updated_at)
      || ['social_content_id', 'campaign_id', 'calendar_item_id', 'receipt_kind', 'source_content_updated_at',
        'evidence_sha256', 'evidence_ref'].some(key => review[key] != null && review[key] !== row[key])) return false
    const payload = row.receipt_payload
    if (pack && (row.social_content_id !== item.id || row.content_updated_at !== version
      || payload?.social_content_id !== item.id || payload.calendar_item_id !== calendar.id || payload.campaign_id !== calendar.campaign_id
      || payload.receipt_kind !== kind || payload.status !== 'approved' || payload.receipt_id !== row.receipt_id
      || payload.evidence_sha256 !== row.evidence_sha256 || payload.evidence_ref !== row.evidence_ref
      || payload.source_content_updated_at !== packet.source_content_updated_at
      || payload.source_version !== pack.binding.source_version || payload.manifest_sha256 !== pack.binding.manifest_sha256
      || payload.package_fingerprint !== pack.binding.package_fingerprint || !nonempty(payload.reviewed_by)
      || !validTime(payload.expires_at) || Date.parse(payload.expires_at) <= Math.max(+now, Date.parse(calendar.scheduled_for))
      || (kind === 'visual' && (!isDeepStrictEqual(payload.alt_texts, pack.ordered_slides.map(s => s.alt_text))
        || payload.human_qa_sha256 !== pack.binding.human_qa_sha256)))) return false
    if (!payload || !isDeepStrictEqual(payload, review.receipt_payload)
      || payload.content_updated_at !== version || payload.external_execution !== false
      || payload.source_manifest_sha256 !== manifest || payload.packet_id !== packet.source_packet_id
      || payload.readiness_packet_id !== packet.packet_id) return false
    return kind !== 'visual' || (payload.asset_count === hashes.length && payload.carousel_asset_count === hashes.length
      && isDeepStrictEqual(payload.asset_sha256s, hashes)
      && (payload.carousel_slide_urls == null ? pinnedAssets : isDeepStrictEqual(payload.carousel_slide_urls, urls)))
  })
}

export function carouselPreparationBlocker(calendar: Row, work: Row, item: Row, evidence: Evidence | undefined,
  sources: Array<Row | undefined>, now: Date): string {
  const metadata = calendar.metadata
  const context = item.rag_context
  const gate = context?.platform_submission_gate
  const slot = instagramInstant(calendar.scheduled_for)
  const pack = verifiedCarouselPackage(metadata.instagram_carousel, now)
  if (!evidence || evidence.calendarIds.length !== 1 || evidence.calendarIds[0] !== calendar.id
    || item.platform !== 'instagram' || !isDeepStrictEqual(item.target_platforms, ['instagram'])
    || context?.channel !== 'instagram' || context.source !== 'social_content_calendar_authorization'
    || context.calendar_item_id !== calendar.id || context.campaign_id !== calendar.campaign_id
    || context.publish_gate !== 'platform_review_gated' || calendar.due_status !== 'planned'
    || !validTime(calendar.updated_at) || Date.parse(calendar.updated_at) > now.getTime()
    || !validTime(item.updated_at) || Date.parse(item.updated_at) > now.getTime()
    || (work.source_id != null && work.source_id !== calendar.id)
    || (metadata.platform_draft_handoff?.social_content_id != null && metadata.platform_draft_handoff.social_content_id !== item.id)) {
    return 'Verify one authorized Instagram carousel, its exact calendar handoff and current evidence version.'
  }
  if (!['draft', 'approved'].includes(item.status) || item.scheduled_for !== null || item.published_at != null
    || item.platform_post_id != null || item.platform_post_url != null
    || (pack ? evidence.verifiedPending !== true || evidence.publicationIds.length !== 1 || item.status !== 'approved' : evidence.publicationIds.length)
    || context.accelerated_campaign_activation != null || context.platform_submission_reconciliation != null
    || context.schedule_recovery_resolution != null || context.schedule_cancelled_at != null || context.publication_cancelled_at != null
    || gate?.status !== 'pending' || gate.prior_gate != null || context.prior_gate != null
    || hasPriorInstagramAttempt(gate) || gate.approved_at != null || gate.approved_by != null
    || gate.approved_fingerprint != null || gate.approved_version != null) {
    return 'Reconcile prior Instagram submission, cancellation or uncertain release evidence. Preparation requires an unattempted carousel.'
  }
  if (!slot || Date.parse(slot) <= now.getTime() || instagramInstant(context.scheduled_for) !== slot
    || (work.metadata.scheduled_for != null && instagramInstant(work.metadata.scheduled_for) !== slot)) {
    return 'Verify the future Instagram calendar time against the exact authorized queue and handoff versions. Dates differ or have elapsed.'
  }
  if (item.video_url != null || item.image_url != null || context.external_execution_enabled !== false
    || work.metadata.external_execution_enabled !== false || locks.some(key => metadata[key] !== false || context[key] === true || work.metadata[key] === true)
    || metadata.review_checks?.privacy !== 'pass' || metadata.review_checks?.originality !== 'pass'
    || metadata.review_checks?.source !== 'pass_with_jit_refresh' || metadata.jit_refresh_status !== 'passed_internal_review'
    || !digest(metadata.jit_refresh_packet_sha256) || !validTime(metadata.visual_human_qa_approved_at)
    || Date.parse(metadata.visual_human_qa_approved_at) > now.getTime()
    || metadata.content_packet_status !== 'human_review_ready'
    || (pack ? item.cta_url != null || metadata.primary_cta_url != null : !https(item.cta_url) || item.cta_url !== metadata.primary_cta_url)) {
    return 'Restore the reviewed Instagram source, privacy, originality, visual and CTA checks with all execution controls locked.'
  }
  if (!validTime(metadata.jit_refreshed_at) || Date.parse(metadata.jit_refreshed_at) > now.getTime()
    || Date.parse(slot) - Date.parse(metadata.jit_refreshed_at) > 48 * 60 * 60 * 1000) {
    return 'Refresh Instagram evidence within 48 hours of the authorized calendar time.'
  }
  if (!matchingReceipts(item, calendar, evidence.receipts, now)) {
    return 'Verify six distinct approved immutable receipts, the source manifest and eight ordered Instagram assets for this exact version.'
  }
  const sourcePacket = context.mobile_decision_review.source_packet_id
  if (!sources.some(s => s?.id === sourcePacket) || new Set(sources.map(s => s?.id)).size !== sources.length || sources.some(source => {
    const freshness = source?.actor_metadata?.source_freshness_receipt
    return !source || !https(source.source_url) || !nonempty(source.privacy_notes) || !validTime(source.updated_at)
      || Date.parse(source.updated_at) > now.getTime() || freshness?.status !== 'passed'
      || (freshness.source_url != null && freshness.source_url !== source.source_url)
      || freshness.evidence_version !== source.updated_at || !validTime(freshness.expires_at)
      || Date.parse(freshness.expires_at) <= Date.parse(slot)
  })) return 'Refresh the approved sources with privacy notes and verified version-bound expiry beyond the Instagram calendar time.'
  const redaction = context.practitioner_content_quality?.evidence_packet?.redaction_receipt
  if (context.content_calibration?.experiment_tags?.channel !== 'instagram'
    || redaction?.status !== 'passed' || !validTime(redaction.reviewed_at) || Date.parse(redaction.reviewed_at) > now.getTime()
    || !Array.isArray(redaction.unresolved_identifier_types) || redaction.unresolved_identifier_types.length) {
    return 'Verify the current practitioner redaction receipt and resolve identifying details before Instagram review.'
  }
  return ''
}
