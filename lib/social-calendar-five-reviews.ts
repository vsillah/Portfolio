import { isSocialReleaseLocked, socialReleaseGate } from './social-release-safety'
import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import { SOCIAL_CONTENT_CALENDAR_CHANNELS } from './social-content-calendar'

export const REVIEW_SEQUENCE = [
  'chief-of-staff', 'research-source-register', 'voice-content-architect',
  'strategic-narrative', 'decision-journal',
] as const
export const REVIEW_VERSION = 'social-calendar-five-reviews/v1'
export const REVIEW_REQUIRED = 'Bind the approved Open Brain source and Agent Ops production chain, then complete five independent calendar reviews of the saved version.'
export const digest = z.string().regex(/^[0-9a-f]{64}$/)
export const timestamp = z.iso.datetime({ offset: true })
export const sha256 = (value: string | Buffer) => createHash('sha256').update(value).digest('hex')

export type ReviewRow = Record<string, unknown>
export function object(value: unknown): ReviewRow {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as ReviewRow : {}
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
      .map(([key, item]) => [key, canonical(item)]))
  }
  return value
}
export const fingerprint = (value: unknown) => sha256(JSON.stringify(canonical(value)))

export const productionReference = z.strictObject({
  coordination_id: z.uuid().optional(),
  receipt_id: z.string().regex(/^coverage:[a-f0-9]{32}$/),
  seed_updated_at: timestamp, seed_sha256: digest,
  run_ids: z.array(z.uuid()).length(REVIEW_SEQUENCE.length), chain_sha256: digest,
})
const assets = z.object({
  production: productionReference.optional(),
  media_sha256s: z.array(digest),
  alt_texts: z.array(z.string().refine(s => Boolean(s.trim()))),
  review_mp4_sha256: digest,
  source_manifest_sha256: digest,
  source_commit: z.string().regex(/^[0-9a-f]{40}$/),
})
const binding = assets.extend({
  calendar_item_id: z.guid(), social_content_id: z.guid(), channel: z.enum(SOCIAL_CONTENT_CALENDAR_CHANNELS),
  content_updated_at: timestamp, creative_sha256: digest,
}).strict()
export const reviewResult = z.strictObject({
  agent_key: z.enum(REVIEW_SEQUENCE), run_id: z.uuid(), decision: z.literal('passed'),
  completed_at: timestamp, creative_sha256: digest, predecessor_sha256: digest.nullable(), result_sha256: digest,
})
const packet = z.strictObject({
  version: z.literal(REVIEW_VERSION), binding, reviews: z.array(reviewResult).length(REVIEW_SEQUENCE.length),
})
export type CalendarReviewPacket = z.infer<typeof packet>

export function calendarQueueIds(calendar: ReviewRow): unknown[] {
  const metadata = object(calendar.metadata)
  return [...new Set([calendar.social_content_id, metadata.social_content_id, object(metadata.platform_draft_handoff).social_content_id]
    .filter(id => id != null))]
}

export function orderedMedia(queue: ReviewRow): string[] {
  const urls = queue.content_format === 'carousel'
    ? z.array(z.string().min(1)).min(2).parse(queue.carousel_slide_urls)
    : [queue.video_url, queue.image_url].filter(url => url != null)
  if (!urls.length && queue.content_format !== 'text_only') throw Error('Missing review media')
  if (new Set(urls).size !== urls.length) throw Error('Repeated media')
  return z.array(z.string().refine(s => Boolean(s.trim()))).parse(urls)
}

const creativeFields = [
  'post_text', 'cta_text', 'cta_url', 'hashtags', 'image_prompt', 'platform', 'target_platforms',
  'content_format', 'image_url', 'video_url', 'voiceover_url', 'voiceover_text', 'youtube_title',
  'youtube_description', 'companion_post_text', 'carousel_slides', 'carousel_pdf_url', 'carousel_slide_urls',
  'alt_text', 'framework_visual_type', 'video_generation_method', 'thumbnail_url', 'hormozi_framework', 'topic_extracted', 'rag_context',
]
const select = (row: ReviewRow, keys: string[]) => Object.fromEntries(keys.map(key => [key, row[key] ?? null]))

// Do not include joins, Slack reminders, publish_preparation or other calendar bookkeeping.
export function calendarCreative(calendar: ReviewRow, queue: ReviewRow) {
  const context = { ...object(queue.rag_context) }
  // RPC preparation replaces this envelope. Only a server-proven transition
  // can consume the original version (see preparedVersion in the gate).
  delete context.mobile_decision_review
  if (context.copy_revision != null && !Object.keys(object(context.copy_revision)).length) delete context.copy_revision
  return {
    calendar: select(calendar, ['id', 'campaign_id', 'campaign_phase', 'channel', 'scheduled_for', 'title', 'planned_angle']),
    sources: select(object(calendar.metadata), ['source_commit', 'source_manifest_sha256', 'research_packet_ids',
      'visual_asset_binding', 'visual_source_manifest_sha256', 'jit_refresh_packet_sha256', 'instagram_carousel', 'source_packet_id', 'manifest_sha256']),
    queue: select({ ...queue, rag_context: context }, creativeFields),
  }
}

export function assertCalendarDraftIdentity(calendar: ReviewRow, queue: ReviewRow) {
  const context = object(queue.rag_context)
  const metadata = object(calendar.metadata)
  const channel = z.enum(SOCIAL_CONTENT_CALENDAR_CHANNELS).parse(calendar.channel)
  const platform = channel === 'instagram_reels' ? 'instagram'
    : ['youtube_shorts', 'thumbnail'].includes(channel) ? 'youtube' : channel
  const gate = socialReleaseGate(context)
  if ([context, metadata].some(row => ['external_execution_enabled', 'publish_enabled', 'schedule_enabled',
    'upload_enabled', 'provider_generation_enabled', 'outreach_send_enabled'].some(key => row[key] === true))
    || isSocialReleaseLocked(context) || isSocialReleaseLocked({ platform_submission_gate: gate.prior_gate })
    || context.platform_submission_reconciliation || context.reconciliation_required === true
    || queue.published_at || queue.platform_post_id || queue.platform_post_url
    || gate.reconciliation_required === true || gate.claim_token || gate.attempted_at
    || ['failed', 'skipped', 'cancelled', 'reconciliation_required'].includes(String(gate.status))
    || calendar.superseded_at || metadata.superseded_at || metadata.superseded_by_agentified_packet || context.superseded_at) throw Error('Reconcile prior history first')
  if (!isDeepStrictEqual(calendarQueueIds(calendar), [queue.id])
    || calendar.authorization_status !== 'authorized' || !['planned', 'due_soon', 'due_now', 'past_due'].includes(String(calendar.due_status))
    || !timestamp.safeParse(calendar.scheduled_for).success || metadata.superseded_by || metadata.cancelled_at
    || !['draft', 'approved', 'scheduled'].includes(String(queue.status))
    || queue.platform !== platform || !isDeepStrictEqual(queue.target_platforms, [platform])
    || typeof queue.post_text !== 'string' || !queue.post_text.trim()
    || (context.calendar_item_id != null && context.calendar_item_id !== calendar.id)
    || (context.campaign_id != null && context.campaign_id !== calendar.campaign_id)
    || (context.channel != null && context.channel !== channel)
    || (context.scheduled_for != null && context.scheduled_for !== calendar.scheduled_for)) throw Error('Calendar binding mismatch')
  return { context, metadata, channel }
}

export function buildCalendarCreativeBinding(calendar: ReviewRow, queue: ReviewRow, proof: unknown) {
  const pins = assets.parse(proof)
  const { context, metadata, channel } = assertCalendarDraftIdentity(calendar, queue)
  const media = orderedMedia(queue)
  const hashes = pins.media_sha256s
  if (media.length !== hashes.length || media.length !== pins.alt_texts.length || new Set(hashes).size !== hashes.length)
    throw Error('Missing ordered media evidence')
  const slides = queue.carousel_slides
  if (queue.content_format === 'carousel' && (!Array.isArray(slides) || slides.length !== media.length)) throw Error('Missing slides')
  for (const record of [queue, context, metadata, object(metadata.visual_asset_binding), object(context.mobile_decision_review)]) {
    for (const [key, expected] of Object.entries({
      asset_sha256s: hashes, media_sha256s: hashes, alt_texts: pins.alt_texts, alt_text: pins.alt_texts[0],
      approved_visual_sha256: hashes[0], review_mp4_sha256: pins.review_mp4_sha256,
      source_manifest_sha256: pins.source_manifest_sha256, source_commit: pins.source_commit,
    })) {
      if (record[key] != null && !isDeepStrictEqual(record[key], expected)) throw Error('Conflicting creative evidence')
    }
  }
  if (Array.isArray(slides)) slides.forEach((slide, i) => {
    const { alt_text, asset_sha256, asset_url } = object(slide)
    if ((alt_text != null && alt_text !== pins.alt_texts[i]) || (asset_sha256 != null && asset_sha256 !== hashes[i])
      || (asset_url != null && asset_url !== media[i])) throw Error('Changed slide evidence')
  })
  const identity = { ...pins, calendar_item_id: calendar.id, social_content_id: queue.id, channel, content_updated_at: queue.updated_at }
  return binding.parse({ ...identity, creative_sha256: fingerprint({ identity, creative: calendarCreative(calendar, queue) }) })
}

// Compare database timestamps at microsecond precision. Do not round the version to milliseconds.
export function reviewTime(value: string) {
  const micros = (value.match(/\.(\d+)/)?.[1] ?? '').padEnd(6, '0')
  if (micros.length > 6) throw Error('Unsupported timestamp precision')
  return Date.parse(value) * 1000 + Number(micros.slice(3))
}

export function validateCalendarReviews(calendar: ReviewRow, queue: ReviewRow, registered: unknown, now: Date) {
  const parsed = packet.safeParse(registered)
  if (!parsed.success) return REVIEW_REQUIRED
  const { binding, reviews } = parsed.data
  try {
    if (!isDeepStrictEqual(buildCalendarCreativeBinding(calendar, queue, binding), binding)) throw Error()
    let completed = reviewTime(binding.content_updated_at)
    const runs = new Set<string>(), results = new Set<string>()
    for (const [index, review] of reviews.entries()) {
      const at = reviewTime(review.completed_at)
      if (review.agent_key !== REVIEW_SEQUENCE[index] || review.creative_sha256 !== binding.creative_sha256
        || review.predecessor_sha256 !== (reviews[index - 1]?.result_sha256 ?? null)
        || runs.has(review.run_id.toLowerCase()) || results.has(review.result_sha256)
        || !(at > completed && at <= now.getTime() * 1000)) return 'Verify the ordered five-review chain and timestamps before Human QA.'
      runs.add(review.run_id.toLowerCase())
      results.add(review.result_sha256)
      completed = at
    }
    return null
  } catch {
    return 'Calendar, copy, media or source changed. Rebind and repeat the five reviews before Human QA.'
  }
}
