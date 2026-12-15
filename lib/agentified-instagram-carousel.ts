import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import { validateSocialContentFinalCopyQuality } from '@/lib/social-content-lifecycle'
import { sanitizeApprovedSourceSummary } from '@/lib/social-topic-source-receipts'
import { instagramCarouselReviews, matchesInstagramReviewEvidence, matchesReviewedInstagramContent } from '@/lib/agentified-instagram-review'

type Row = Record<string, any>
const hash = z.string().regex(/^[0-9a-f]{64}$/)
const timestamp = z.iso.datetime({ offset: true, precision: null }).refine(s => !/\.\d{7}/.test(s))
const line = z.string().min(1).max(1000).refine(s => s === sanitizeApprovedSourceSummary(s)
  && !/\[.*redacted\]|https?:|\b[a-f0-9]{40,64}\b/i.test(s))
const digest = (s: string) => createHash('sha256').update(s).digest('hex')
const uniqueHashes = z.array(hash).length(8).refine(a => new Set(a).size === 8)
const identity = z.strictObject({
  product: z.string().regex(/^[a-z0-9_]+$/), channel: z.literal('instagram'), destination: z.literal('@amadutown'),
  reference: z.string().regex(/^[A-Z0-9-]{3,64}$/), title: line,
  campaign_id: z.uuid(), campaign_version: timestamp, scheduled_for: timestamp,
  source_packet_id: z.uuid(), source_version: timestamp, source_receipt_id: z.string().regex(/^coverage:[a-f0-9]{32}$/),
  source_commit: z.string().regex(/^[0-9a-f]{40}$/), manifest_sha256: hash, source_manifest_sha256: hash,
  human_qa_sha256: hash, package_fingerprint: hash, asset_sha256s: uniqueHashes, expires_at: timestamp,
})
export const intakeRequest = z.strictObject({
  mode: z.literal('instagram_carousel'), action: z.enum(['preview', 'prepare']), binding: identity,
})

// This authorization is read from the approved first-party receipt, never
// constructed from an import request or from a local-only Human QA decision.
const approvedPackage = z.strictObject({
  binding: identity, scope: z.literal('internal_calendar_intake'), external_execution: z.literal(false),
  authorized_at: timestamp, visual_human_qa_approved_at: timestamp,
  caption: z.string().max(2200),
  ordered_slides: z.array(z.strictObject({
    order: z.number().int(), claim: line, alt_text: line, source_sha256: hash,
    source_url: z.string().regex(/^https:\/\/amadutown\.com\/[\w-]+(?:\/[\w-]+)*$/),
    asset_url: z.string().regex(/^https:\/\/amadutown\.com\/(?:campaigns|review-assets)\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.(?:png|jpg|jpeg)$/),
    asset_sha256: hash,
  })).length(8),
})
export type InstagramPackage = z.infer<typeof approvedPackage>

// A hold carries only the original first-party source citations. Strict objects
// reject asset URLs (even null), execution switches and additional payloads.
const reservation = approvedPackage.extend({
  scope: z.literal('internal_calendar_reservation'),
  ordered_slides: z.array(approvedPackage.shape.ordered_slides.element.omit({ asset_url: true })).length(8),
})
const authority = identity.pick({
  campaign_id: true, campaign_version: true, source_packet_id: true, source_version: true, source_receipt_id: true,
}).extend({ authorized_at: timestamp })
export type ReservationAuthority = z.infer<typeof authority>

// A Postgres version one microsecond ahead of the JS clock is still in the future.
function observedBy(value: string, now: Date) {
  const milliseconds = Date.parse(value)
  return milliseconds < +now || (milliseconds === +now && !/\.\d{3}\d*[1-9]/.test(value))
}

/** Supply current identifiers and versions from a trusted record independent of the proposed hold. */
export function verifiedCarouselReservation(value: unknown, trustedBinding: ReservationAuthority, now = new Date()) {
  const parsed = reservation.safeParse(value)
  const expected = authority.safeParse(trustedBinding)
  if (!parsed.success || !expected.success || !Number.isFinite(+now)) return null
  const pack = parsed.data
  const { binding, authorized_at, visual_human_qa_approved_at } = pack
  const { campaign_id, campaign_version, source_packet_id, source_version, source_receipt_id } = binding
  if (!isDeepStrictEqual(expected.data, { campaign_id, campaign_version, source_packet_id, source_version, source_receipt_id, authorized_at })) return null
  const reviews = instagramCarouselReviews.filter(r => r.package_fingerprint === binding.package_fingerprint)
  const review = reviews[0]
  if (reviews.length !== 1 || review.version !== 2 || pack.scope !== review.scope
    || binding.scheduled_for !== review.scheduled_for || Date.parse(binding.scheduled_for) <= +now
    || binding.expires_at !== review.expires_at || visual_human_qa_approved_at !== review.visual_human_qa_approved_at
    || Date.parse(authorized_at) < Date.parse(visual_human_qa_approved_at)
    || ![campaign_version, source_version, authorized_at].every(v => observedBy(v, now))
    || digest([review.source_commit, review.source_manifest_sha256, review.caption_sha256, review.mp4_sha256, review.expires_at].join('|')) !== review.package_fingerprint
    || !matchesInstagramReviewEvidence(pack, review, now)) return null
  return pack
}

export function reviewedCalendarFields(value: unknown, pack: InstagramPackage) {
  const result = z.object({
    package_fingerprint: z.literal(pack.binding.package_fingerprint),
    source_manifest_sha256: z.literal(pack.binding.source_manifest_sha256),
    evidence_version: z.literal(pack.binding.source_version), scheduled_for: z.literal(pack.binding.scheduled_for),
    external_execution: z.literal(false), jit_refresh_packet_sha256: hash,
    review_checks: z.strictObject({ source: z.literal('pass_with_jit_refresh'), privacy: z.literal('pass'), originality: z.literal('pass') }),
    jit_refresh_status: z.literal('passed_internal_review'), content_packet_status: z.literal('human_review_ready'),
    jit_refreshed_at: timestamp,
  }).safeParse(value)
  if (!result.success) return null
  const { review_checks, jit_refresh_status, content_packet_status, jit_refreshed_at, jit_refresh_packet_sha256 } = result.data
  const refresh = Date.parse(jit_refreshed_at)
  if (refresh > Date.now() || refresh > Date.parse(pack.binding.source_version)
    || Date.parse(pack.binding.scheduled_for) - refresh > 48 * 3600000) return null
  return { review_checks, jit_refresh_status, content_packet_status, jit_refreshed_at, jit_refresh_packet_sha256 }
}

export function carouselFields(pack: InstagramPackage) {
  return {
    post_text: pack.caption,
    carousel_slide_urls: pack.ordered_slides.map(s => s.asset_url),
    carousel_slides: pack.ordered_slides.map((s, i) => ({
      type: i === 0 ? 'cover' : 'principle', headline: s.claim, alt_text: s.alt_text, asset_sha256: s.asset_sha256,
    })),
  }
}

export function verifiedCarouselPackage(value: unknown, now = new Date()): InstagramPackage | null {
  const result = approvedPackage.safeParse(value)
  if (!result.success) return null
  const pack = result.data, { binding, ordered_slides: slides } = pack
  const copy = validateSocialContentFinalCopyQuality({
    post_text: pack.caption, carousel_slides: slides.map(s => ({ type: 'principle', headline: s.claim, caption: s.alt_text })),
  })
  if (!matchesReviewedInstagramContent(pack, now) || copy.status !== 'passed'
    || [binding.campaign_version, binding.source_version, pack.authorized_at, pack.visual_human_qa_approved_at].some(v => Date.parse(v) > +now)
    || Date.parse(pack.authorized_at) < Date.parse(pack.visual_human_qa_approved_at)
    || new Set(slides.map(s => s.asset_url)).size !== 8 || new Set(slides.map(s => s.alt_text)).size !== 8) return null
  return pack
}

export function matchesCarouselMedia(item: Row, pack: InstagramPackage) {
  const fields = carouselFields(pack)
  return item.content_format === 'carousel' && item.platform === 'instagram'
    && isDeepStrictEqual(item.target_platforms, ['instagram'])
    && item.post_text === fields.post_text && item.cta_text == null && item.cta_url == null
    && item.image_url == null && item.video_url == null && item.companion_post_text == null
    && (item.hashtags == null || isDeepStrictEqual(item.hashtags, []))
    && isDeepStrictEqual(item.carousel_slide_urls, fields.carousel_slide_urls)
    && isDeepStrictEqual(item.carousel_slides, fields.carousel_slides)
}

export function pristineInstagramPublish(rows: Row[], id: string) {
  const row = rows[0]
  return rows.length === 1 && row?.content_id === id && row.platform === 'instagram' && row.status === 'pending'
    && row.platform_post_id == null && row.platform_post_url == null && row.published_at == null && row.error_message == null
    && timestamp.safeParse(row.created_at).success && row.created_at === row.updated_at
}

type Reader = { from: (table: string) => any }
export async function agentifiedCarouselCheck(admin: { rpc?: (...args: any[]) => any }, item: Row, pack: InstagramPackage) {
  if (!admin.rpc || !matchesCarouselMedia(item, pack)) return false
  const { data, error } = await admin.rpc('check_agentified_instagram_carousel', {
    p_package: pack, p_calendar_id: item.rag_context.calendar_item_id, p_content_id: item.id,
  })
  return !error && data === true
}

export async function readApprovedCarousel(admin: Reader, binding: z.infer<typeof identity>) {
  const { data: proof, error } = await admin.from('social_topic_source_receipts')
    .select('receipt_id, source_id, source_kind, product_identity, lifecycle_stage, approved_summary, summary_sha256, approval_status, privacy_classification, raw_content_included, metadata->instagram_carousel')
    .eq('receipt_id', binding.source_receipt_id).maybeSingle()
  const pack = verifiedCarouselPackage(proof?.instagram_carousel)
  if (error || !pack || !isDeepStrictEqual(pack.binding, binding)
    || proof.approval_status !== 'approved' || proof.product_identity !== binding.product
    || proof.privacy_classification !== 'public_safe' || proof.raw_content_included !== false
    || proof.approved_summary !== pack.ordered_slides.map(s => s.claim).join(' ')
    || proof.summary_sha256 !== digest(proof.approved_summary)
    || proof.receipt_id !== 'coverage:' + digest([proof.source_kind, proof.source_id, binding.product, proof.lifecycle_stage, proof.summary_sha256].join('|')).slice(0, 32)) return null
  return pack
}
