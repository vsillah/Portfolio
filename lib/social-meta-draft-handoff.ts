import { deterministicSha256Hex } from './deterministic-sha256.mjs'
import type { SocialContentItem, SocialPlatform } from './social-content'
import { socialReleaseGate } from './social-release-safety'
import { socialReleaseReview } from './social-release-review-ui'

type Detail = SocialContentItem & {
  copy_revision?: { release_locked?: boolean }
  calendar_preparation?: { state: string; social_content_id: string } | null
}

export function isMetaTarget(platform: SocialPlatform) {
  return platform === 'instagram' || platform === 'facebook'
}

function text(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function timestamp(value: unknown) {
  return text(value) && /^\d{4}-\d\d-\d\dT.*(?:Z|[+-]\d\d:\d\d)$/.test(value) ? Date.parse(value) : NaN
}

// GET adds these projections to the raw queue row. Match socialReleaseFingerprint
// on the remaining persisted fields, including any new content columns.
function reviewedFingerprint(item: Detail) {
  const {
    publishes, meeting_record, copy_revision, calendar_preparation, deterministic_visual_render,
    social_video_production, video_playback_url, video_media_blocker, schedule_recovery, release_retry,
    linkedin_failure_recovery, recorded_internal_decision_receipt, updated_at, rag_context, ...queue
  } = item
  const { platform_submission_gate, ...context } = rag_context ?? {}
  return deterministicSha256Hex(JSON.stringify({ ...queue, rag_context: context }, (_, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)))
      : value))
}

const history = [
  'prior_gate', 'release_id', 'release_platforms', 'claimed_at', 'submitted_at', 'attempted_at',
  'deterministic_failure', 'cancelled_at', 'canceled_at', 'publication_cancelled_at', 'schedule_cancelled_at',
  'schedule_recovery_resolution', 'platform_submission_reconciliation', 'platform_post_url',
]

function hasHistory(record: object) {
  return Object.entries(record).some(([key, value]) => value != null && history.includes(key))
    || ('reconciliation_required' in record && record.reconciliation_required !== false)
}

/** Display only. A pending row is an internal handoff, never a submission receipt. */
export function verifiedMetaDraftHandoff(item: Detail, contentId: string, targets: SocialPlatform[]) {
  const context = item.rag_context
  const gate = socialReleaseGate(context)
  const row = item.publishes?.[0]
  const platform = item.platform
  if (!isMetaTarget(platform) || !text(contentId) || item.id !== contentId
    || targets.length !== 1 || targets[0] !== platform
    || item.target_platforms?.length !== 1 || item.target_platforms[0] !== platform
    || item.status !== 'approved' || !text(item.reviewed_by) || !text(item.post_text)
    || item.content_format !== 'single_image' || !text(item.image_url) || item.video_url
    || item.carousel_slide_urls?.length || item.carousel_slides?.length
    || item.scheduled_for !== null || item.published_at !== null || item.platform_post_id !== null
    || item.schedule_recovery || item.copy_revision?.release_locked || item.release_retry?.length
    || (item.calendar_preparation && (item.calendar_preparation.state === 'blocked' || item.calendar_preparation.social_content_id !== contentId))
    || !context || context.source === 'agentic_sales_outreach_launch_draft'
    || (context.channel != null && context.channel !== platform) || (context.platform != null && context.platform !== platform)
    || (context.publish_gate != null && context.publish_gate !== 'platform_review_gated')
    || (context.latest_internal_decision != null && context.latest_internal_decision !== 'approve')
    || ['blocked', 'held', 'hold', 'rejected', 'cancelled'].includes(String(context.gate_status))
    || item.publishes?.length !== 1 || !row || !text(row.id) || row.content_id !== contentId
    || row.platform !== platform || row.status !== 'pending' || row.error_message !== null
    || row.platform_post_id !== null || row.platform_post_url !== null || row.published_at !== null
    || row.created_at !== row.updated_at || !(timestamp(row.created_at) >= timestamp(item.created_at))
    || !(timestamp(item.updated_at) >= timestamp(item.created_at))
    || [item, context, gate, row].some(hasHistory) || socialReleaseReview(item).phase
    || gate.submit_after_approval === true) return null

  if (context.platform_submission_gate != null) {
    if ('platforms' in gate && (!Array.isArray(gate.platforms)
      || gate.platforms.length !== 1 || gate.platforms[0] !== platform)) return null
    if (gate.status === 'pending') {
      if (gate.approved_at != null || gate.approved_by != null || gate.approved_version != null || gate.approved_fingerprint != null) return null
    } else if (gate.status !== 'approved' || !gate.platforms || !text(gate.approved_by)
      // The approval CAS writes a new updated_at, possibly replaced by a DB trigger.
      || !(timestamp(gate.approved_version) >= timestamp(item.created_at)
        && timestamp(gate.approved_version) < timestamp(gate.approved_at)
        && timestamp(row.created_at) <= timestamp(gate.approved_at)
        && timestamp(gate.approved_at) <= timestamp(item.updated_at))
      || gate.approved_fingerprint !== reviewedFingerprint(item)) return null
  }
  return row
}
