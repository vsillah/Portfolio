import { z } from 'zod'
import { projectSocialCalendarPreparation } from './social-calendar-preparation'
import { socialReleaseFingerprint } from './social-release-evidence'

export const ACCELERATED_INSTAGRAM_ID = '34471e82-2cb4-4e06-b3ec-d48f9739bb0f'
export const INSTAGRAM_CALENDAR_SCOPE = 'accelerated-instagram-calendar-zero-fee-v1'
const kinds = ['source', 'voice', 'framework', 'privacy', 'visual', 'challenger']
const timestamp = z.iso.datetime({ offset: true })
const sha256 = /^[a-f0-9]{64}$/
const reviewLocks = ['external_execution_enabled', 'provider_generation_enabled', 'upload_enabled',
  'schedule_enabled', 'publish_enabled', 'outreach_send_enabled']
type Row = Record<string, any>
export type InstagramEvidence = { calendar: Row | null; receipts: Row[]; publishes: Row[]; config: Row | null }
export type InstagramClaim = { releaseId: string; queueVersion: string }

function nonempty(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim()
}

function validVersion(value: unknown): value is string {
  return timestamp.safeParse(value).success && Number.isFinite(Date.parse(String(value)))
}

// Postgres versions retain microseconds. A dispatch instant must round-trip through the JS clock.
export function instagramInstant(value: unknown) {
  if (!validVersion(value) || /\.\d{3}\d*[1-9]/.test(value)) return null
  return new Date(value).toISOString()
}

export async function readInstagramEvidence(admin: { from(table: string): any }, item: Row): Promise<InstagramEvidence | null> {
  const version = item.status === 'scheduled' ? item.rag_context?.accelerated_campaign_activation?.content_updated_at : item.updated_at
  if (item.id !== ACCELERATED_INSTAGRAM_ID || !validVersion(version)) return null
  const [calendars, receipts, publishes, config] = await Promise.all([
    admin.from('social_content_calendar_items').select('*').eq('social_content_id', item.id),
    admin.from('social_content_platform_submission_receipts').select('*').eq('social_content_id', item.id).eq('content_updated_at', version),
    admin.from('social_content_publishes').select('*').eq('content_id', item.id),
    admin.from('social_content_config').select('*').eq('platform', 'instagram'),
  ])
  if (calendars.error || receipts.error || publishes.error || config.error
    || !Array.isArray(config.data) || !Array.isArray(calendars.data) || !Array.isArray(receipts.data) || !Array.isArray(publishes.data)) return null
  return { calendar: calendars.data.length === 1 ? calendars.data[0] : null,
    receipts: receipts.data, publishes: publishes.data, config: config.data.length === 1 ? config.data[0] : null }
}

function matchesReceipts(item: Row, calendar: Row, receipts: Row[], version: string, hashes: string[], manifest: string) {
  const packet = item.rag_context.mobile_decision_review
  if (packet?.content_id !== item.id || packet.content_updated_at !== version || packet.external_execution !== false
    || packet.current_gate !== 'platform_submission' || packet.next_gate !== 'final_platform_submission_readiness'
    || !nonempty(packet.packet_id) || !nonempty(packet.source_packet_id) || packet.source_packet_id === packet.packet_id
    || !packet.receipts || Object.keys(packet.receipts).length !== kinds.length
    || receipts.length !== kinds.length || new Set(receipts.map(row => row.receipt_id)).size !== kinds.length
    || (packet.campaign_id != null && packet.campaign_id !== calendar.campaign_id)
    || (packet.calendar_item_id != null && packet.calendar_item_id !== calendar.id)
    || (packet.platform != null && packet.platform !== 'instagram')
    || packet.source_manifest_sha256 !== manifest || JSON.stringify(packet.asset_sha256s) !== JSON.stringify(hashes)) return false
  return kinds.every(kind => {
    const row = receipts.find(receipt => receipt.receipt_kind === kind)
    const review = packet.receipts[kind]
    if (!row || !review || row.social_content_id !== item.id || row.calendar_item_id !== calendar.id
      || row.campaign_id !== calendar.campaign_id || row.content_updated_at !== version || review.content_updated_at !== version
      || !nonempty(row.receipt_id) || row.receipt_id !== review.receipt_id
      || row.status !== 'approved' || review.status !== row.status
      || !nonempty(row.evidence_ref) || !sha256.test(row.evidence_sha256)
      || !validVersion(row.source_content_updated_at) || Date.parse(row.source_content_updated_at) >= Date.parse(version)
      || row.source_content_updated_at !== receipts[0].source_content_updated_at
      || (packet.source_content_updated_at != null && packet.source_content_updated_at !== row.source_content_updated_at)
      || (review.evidence_sha256 != null && review.evidence_sha256 !== row.evidence_sha256)
      || (review.evidence_ref != null && review.evidence_ref !== row.evidence_ref)) return false
    const payload = row.receipt_payload
    if (!payload || !review.receipt_payload
      || socialReleaseFingerprint({ payload }) !== socialReleaseFingerprint({ payload: review.receipt_payload })
      || payload.content_updated_at !== version || payload.external_execution !== false
      || payload.source_manifest_sha256 !== manifest || payload.packet_id !== packet.source_packet_id
      || payload.readiness_packet_id !== packet.packet_id) return false
    return kind !== 'visual' || (payload.asset_count === hashes.length && payload.carousel_asset_count === hashes.length
      && JSON.stringify(payload.asset_sha256s) === JSON.stringify(hashes))
  })
}

export function instagramCalendarBinding(item: Row, evidence: InstagramEvidence, expected: {
  calendarId: string; campaignId: string; hashes: string[]; manifest: string
}, now: number) {
  const { calendar, receipts, config } = evidence
  const context = item.rag_context
  const version = item.status === 'scheduled' ? context?.accelerated_campaign_activation?.content_updated_at : item.updated_at
  const scheduledFor = instagramInstant(calendar?.scheduled_for)
  if (!calendar || !scheduledFor || !Number.isFinite(now) || !validVersion(calendar.updated_at) || Date.parse(calendar.updated_at) > now
    || !validVersion(version) || Date.parse(version) > now || calendar.id !== expected.calendarId
    || item.id !== ACCELERATED_INSTAGRAM_ID || calendar.social_content_id !== item.id || calendar.campaign_id !== expected.campaignId
    || calendar.channel !== 'instagram' || calendar.authorization_status !== 'authorized' || calendar.due_status !== 'planned'
    || context?.campaign_id !== calendar.campaign_id || context.calendar_item_id !== calendar.id
    || context.channel !== calendar.channel || context.source !== 'social_content_calendar_authorization'
    || context.publish_gate !== 'platform_review_gated' || instagramInstant(context.scheduled_for) !== scheduledFor
    || item.content_format !== 'carousel' || !Array.isArray(item.carousel_slides) || item.carousel_slides.length !== 8
    || item.video_url != null || item.image_url != null || item.published_at != null || item.platform_post_id != null || item.platform_post_url != null
    || context.external_execution_enabled !== false || reviewLocks.some(key => calendar.metadata?.[key] !== false)
    || context.schedule_recovery_resolution || context.schedule_cancelled_at || context.publication_cancelled_at
    || !matchesReceipts(item, calendar, receipts, version, expected.hashes, expected.manifest)) return null

  const preparation = projectSocialCalendarPreparation(calendar, item.id, new Date(now))
  const source = calendar.metadata.publish_preparation
  if (preparation?.state !== 'ready' || !sha256.test(preparation.content_version ?? '')
    || !sha256.test(source.source_lineage) || source.source_lineage !== source.evidence_version
    || !validVersion(preparation.prepared_at) || !validVersion(preparation.source_expires_at)
    || Date.parse(preparation.source_expires_at) <= Date.parse(scheduledFor)
    || Date.parse(source.trigger_at) > now || (calendar.agent_work_item_id && source.work_item_id !== calendar.agent_work_item_id)) return null
  const jit = calendar.metadata.jit_refreshed_at
  if (!validVersion(jit) || Date.parse(jit) > now || Math.max(now, Date.parse(scheduledFor)) - Date.parse(jit) > 48 * 60 * 60 * 1000) return null
  const credentials = config?.credentials
  const account = credentials?.ig_user_id || credentials?.instagram_user_id
  if (!nonempty(account) || (credentials.instagram_user_id != null && credentials.instagram_user_id !== account)) return null
  // Bind the verified account identity without exposing credentials in the approval response.
  const evidenceSha256 = socialReleaseFingerprint({ calendar, version, packet: context.mobile_decision_review,
    account,
    receipts: kinds.map(kind => receipts.find(row => row.receipt_kind === kind)) })
  return { scheduledFor, preparationVersion: preparation.content_version, calendarUpdatedAt: calendar.updated_at, contentUpdatedAt: version, evidenceSha256 }
}

export function hasPriorInstagramAttempt(gate: Row) {
  return gate.release_id != null || gate.claimed_at != null || gate.release_platforms != null
    || gate.reconciliation_required === true || gate.deterministic_failure != null
    || gate.cancelled_at != null || gate.canceled_at != null || Object.keys(gate.confirmed_platforms ?? {}).length > 0
}

export function matchesInstagramApproval(item: Row, evidence: InstagramEvidence, binding: ReturnType<typeof instagramCalendarBinding>,
  now: number, claim?: InstagramClaim) {
  const context = item.rag_context, activation = context?.accelerated_campaign_activation, gate = context?.platform_submission_gate
  const row = evidence.publishes[0]
  // Review locks stay closed. Dispatch authority comes only from the separate,
  // exact admin approval and the deployment's execution switch.
  if (!binding || !activation || !gate || process.env.ACCELERATED_THREE_RECORD_ACTIVATION_ENABLED !== 'true'
    || !validVersion(item.updated_at) || Date.parse(item.updated_at) < Date.parse(activation.activated_at)
    || activation.scope !== INSTAGRAM_CALENDAR_SCOPE || activation.approve_scheduled_publication !== true
    || activation.content_updated_at !== binding.contentUpdatedAt || gate.approved_version !== binding.contentUpdatedAt
    || activation.preparation_version !== binding.preparationVersion
    || activation.calendar_updated_at !== binding.calendarUpdatedAt || activation.evidence_sha256 !== binding.evidenceSha256
    || instagramInstant(item.scheduled_for) !== binding.scheduledFor || activation.scheduled_for !== binding.scheduledFor
    || gate.approved_at !== activation.activated_at || gate.approved_by !== activation.activated_by || item.reviewed_by !== gate.approved_by
    || !validVersion(gate.approved_at) || Date.parse(gate.approved_at) > now
    || Date.parse(gate.approved_at) < Math.max(Date.parse(binding.contentUpdatedAt), Date.parse(binding.calendarUpdatedAt))
    || Date.parse(gate.approved_at) >= Date.parse(binding.scheduledFor)
    || evidence.publishes.length !== 1 || !row?.id || row.id !== activation.publish_id
    || row.content_id !== item.id || row.platform !== 'instagram' || row.platform_post_id != null || row.platform_post_url != null
    || row.error_message != null || row.published_at != null || !validVersion(row.updated_at)
    || row.status !== 'pending' || row.updated_at !== activation.publish_updated_at) return false
  if (!claim) return gate.status === 'approved' && !hasPriorInstagramAttempt(gate)
  return now >= Date.parse(binding.scheduledFor) && gate.status === 'submitting'
    && !!claim.releaseId && gate.release_id === claim.releaseId && item.updated_at === claim.queueVersion
    && JSON.stringify(gate.release_platforms) === '["instagram"]' && validVersion(gate.claimed_at)
    && !gate.reconciliation_required && !gate.deterministic_failure && !gate.cancelled_at && !gate.canceled_at
    && Object.keys(gate.confirmed_platforms ?? {}).length === 0
}
