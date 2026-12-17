import { isDeepStrictEqual } from 'node:util'
import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { calendarCreative, digest, fingerprint, object, reviewTime, sha256, timestamp, type ReviewRow } from './social-calendar-five-reviews'
import { type brainProjection, publicText } from './social-open-brain'
import { prepareSocialImageAttachment, socialCopyVersion } from './social-copy-revision'

export const FACEBOOK_MEDIA = 'social-calendar-facebook-media/v1'
export const MEDIA_REQUIRED = 'Verify the approved Facebook image, accessibility, ownership and exact saved copy before Amina.'
const fail = () => Error(MEDIA_REQUIRED)
const commit = z.string().regex(/^[a-f0-9]{40}$/)
const approval = z.strictObject({
  version: z.literal(FACEBOOK_MEDIA), binding_sha256: digest, asset_sha256: digest,
  capture_source_sha256: digest, source_commit: commit, captured_at: timestamp,
  saved_copy_at: timestamp, expires_at: timestamp,
  first_party: z.literal(true), rights_cleared: z.literal(true), privacy_cleared: z.literal(true),
  claim_verified: z.literal(true), accessible: z.literal(true), desktop_mobile_verified: z.literal(true),
  external_execution: z.literal(false),
})

export function savedDraftPin(calendar: ReviewRow, queue: ReviewRow) {
  return fingerprint({ creative: calendarCreative(calendar, queue), id: queue.id, updated_at: queue.updated_at })
}

// Reconstruct exactly what the existing attachment editor is permitted to
// change. Compare its entire patch, including normal approval invalidations.
function beforeAttachment(calendar: ReviewRow, queue: ReviewRow, savedAt: string) {
  const rag = { ...object(queue.rag_context) }
  const image = object(rag.attached_image)
  if (image.attached_by !== object(calendar.metadata).authorized_by
    || reviewTime(timestamp.parse(image.attached_at)) <= reviewTime(savedAt)
    || reviewTime(timestamp.parse(queue.updated_at)) < reviewTime(String(image.attached_at))) throw fail()
  for (const key of ['attached_image', 'previous_image_handoffs', 'linkedin_draft_handoff', 'platform_draft_handoff',
    'production_assets', 'agentified_visual_qa', 'platform_submission_gate', 'alt_text']) delete rag[key]
  rag.section_gate_reviews = {}
  const prior = { ...queue, id: String(queue.id), updated_at: savedAt, image_url: null, rag_context: rag }
  const patch = prepareSocialImageAttachment({ current: prior, url: queue.image_url, sourceNote: image.source_note,
    expectedVersion: socialCopyVersion(prior), actor: String(image.attached_by), now: String(image.attached_at),
    storageOrigin: process.env.NEXT_PUBLIC_SUPABASE_URL || '' })
  if (patch.image_url !== queue.image_url
    || fingerprint({ ...patch.rag_context, alt_text: object(queue.rag_context).alt_text,
      attached_image: { ...patch.rag_context.attached_image, privacy_status: 'approved' } })
      !== fingerprint(object(queue.rag_context))) throw fail()
  return prior
}

// This hash is part of every signed stage, including Shaka. Only the generated
// post, its invalidations and the independently verified media may transition.
export function facebookSeedShape(calendar: ReviewRow, queue: ReviewRow) {
  const rag = { ...object(queue.rag_context) }
  if (rag.source !== 'social_content_calendar_authorization' || rag.calendar_item_id !== calendar.id
    || rag.authorized_by !== object(calendar.metadata).authorized_by || queue.content_format !== 'single_image' || queue.image_url != null || queue.video_url != null
    || queue.voiceover_url != null || queue.thumbnail_url != null || queue.carousel_slide_urls != null
    || queue.carousel_slides != null || queue.carousel_pdf_url != null || queue.alt_text != null
    || ['attached_image','previous_image_handoffs','production_assets','agentified_visual_qa','platform_submission_gate',
      'linkedin_draft_handoff','platform_draft_handoff','alt_text','deterministic_visual_asset','media_review']
      .some(key => key in rag)
    || fingerprint(rag.section_gate_reviews ?? {}) !== fingerprint({})
    || fingerprint(rag.copy_revision ?? {}) !== fingerprint({})) throw fail()
  for (const key of ['generated_copy_provenance','copy_approval_invalidated_at','section_gate_reviews','copy_revision']) delete rag[key]
  return fingerprint(calendarCreative(calendar, { ...queue, post_text: null, rag_context: rag }))
}

export function facebookMediaBinding(calendar: ReviewRow, queue: ReviewRow, saved: ReviewRow,
  workId: string, generationId: string, receiptId: string, research: string) {
  return fingerprint({ calendar_id: calendar.id, work_id: workId, generation_id: generationId,
    receipt_id: receiptId, research_sha256: research, copy_sha256: savedDraftPin(calendar, saved),
    final_sha256: savedDraftPin(calendar, queue) })
}

async function verifyImage(admin: SupabaseClient, url: unknown, expected: string) {
  const origin = process.env.NEXT_PUBLIC_SUPABASE_URL
  const prefix = origin + '/storage/v1/object/public/social-content/'
  if (!origin || !/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(origin)
    || typeof url !== 'string' || !url.startsWith(prefix)) throw fail()
  const key = url.slice(prefix.length)
  if (!/^(?:[\w-]+\/)*[\w-]+\.(?:png|jpe?g|webp)$/i.test(key)) throw fail()
  // No arbitrary URL fetch. Verify the current object in this project's
  // existing bucket each time. A replacement at the same URL must fail.
  const { data, error } = await admin.storage.from('social-content').download(key)
  if (error || !data?.size || data.size > 10 * 1024 * 1024) throw fail()
  const bytes = Buffer.from(await data.arrayBuffer())
  if (bytes.length !== data.size || sha256(bytes) !== expected) throw fail()
  const { default: sharp } = await import('sharp')
  const image = sharp(bytes, { failOn: 'warning', limitInputPixels: 16_777_216 })
  const meta = await image.metadata()
  if (!meta.width || meta.width !== meta.height || (meta.pages ?? 1) !== 1
    || meta.format !== key.split('.').pop()?.toLowerCase().replace(/^jpg$/, 'jpeg')
    || meta.exif || meta.xmp || meta.iptc || meta.icc || meta.comments?.length) throw fail()
  await image.stats()
}

// The private manifest on the generation run must match a distinct, current
// owner-pinned artifact. Neither writable queue nor artifact metadata grants
// approval. No new signer, key distribution or client approval endpoint.
export async function facebookMedia(admin: SupabaseClient, calendar: ReviewRow, queue: ReviewRow,
  workId: string, source: ReturnType<typeof brainProjection>, research: string,
  receipts: ReturnType<typeof brainProjection>[], now: Date) {
  if (queue.image_url == null) return null
  const context = object(queue.rag_context)
  const alt = publicText(700).parse(context.alt_text)
  if (/\b(?:placeholder|coverage:|sha256|source[_ -]?id|receipt[_ -]?id|internal (?:note|draft)|(?:test|sample|synthetic|mock) (?:data|fixture)|[a-f\d]{32,}|[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})\b/i.test(alt)) throw fail()
  const { data, error } = await admin.from('agent_run_artifacts').select('*')
    .eq('ref_type', 'social_content_queue').eq('ref_id', queue.id).eq('artifact_type', FACEBOOK_MEDIA).limit(2)
  const row = data?.[0]
  if (error || data?.length !== 1 || !row || !z.uuid().safeParse(row.id).success || row.url != null || row.idempotency_key !== FACEBOOK_MEDIA + ':' + queue.id) throw fail()
  const generation = z.uuid().parse(row.run_id)
  const proof = approval.parse(row.metadata)
  const manifest = fingerprint(proof)
  const matches = receipts.filter(item => item.metadata.artifact_sha256 === manifest)
  const owner = matches[0]
  if (matches.length !== 1 || owner.receipt_id === source.receipt_id || owner.approved_by !== source.approved_by
    || owner.product_identity !== source.product_identity) throw fail()
  const approved = reviewTime(owner.approved_at)
  const saved = beforeAttachment(calendar, queue, proof.saved_copy_at)
  const metadata = object(calendar.metadata)
  const visual = object(metadata.visual_asset_binding)
  if ((visual.kind != null && visual.kind !== 'single_image')
    || (visual.primary_asset != null && visual.primary_asset !== queue.image_url)) throw fail()
  for (const record of [queue, context, metadata, visual, object(context.attached_image)]) {
    for (const [key, expected] of Object.entries({
      source_commit: proof.source_commit, asset_sha256: proof.asset_sha256, approved_visual_sha256: proof.asset_sha256,
      asset_sha256s: [proof.asset_sha256], media_sha256s: [proof.asset_sha256], alt_text: alt, alt_texts: [alt],
    })) {
      if (record[key] != null && !isDeepStrictEqual(record[key], expected)) throw fail()
    }
  }
  const observed = reviewTime(owner.observed_at)
  const captured = reviewTime(proof.captured_at)
  if (!(captured > (now.getTime() - 7 * 86_400_000) * 1000 && captured <= observed
      && reviewTime(timestamp.parse(queue.updated_at)) <= observed && observed <= approved
      && reviewTime(String(queue.updated_at)) < approved && approved <= now.getTime() * 1000
      && now.getTime() * 1000 < reviewTime(proof.expires_at))
    || proof.binding_sha256 !== facebookMediaBinding(calendar, queue, saved, workId, generation, source.receipt_id, research)) throw fail()
  await verifyImage(admin, queue.image_url, proof.asset_sha256)
  return { generation, saved, digest: fingerprint([manifest, owner]), approved, alt, asset: proof.asset_sha256, commit: proof.source_commit }
}
