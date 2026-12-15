import { configuredAmaduTownAccount, isAcceleratedCampaignRecordId } from './accelerated-campaign-activation'
import { socialReleaseFingerprint } from './social-release-evidence'

type Row = Record<string, any>
export const instagramDestination = 'amadutown'
export const numericId = (id: unknown): id is string => typeof id === 'string' && /^[1-9]\d*$/.test(id)
const version = (v: unknown) => typeof v === 'string' && Number.isFinite(Date.parse(v))
const onlyInstagram = (v: unknown) => Array.isArray(v) && v.length === 1 && v[0] === 'instagram'
export const sameEvidence = (a: unknown, b: unknown) =>
  socialReleaseFingerprint({ value: a }) === socialReleaseFingerprint({ value: b })

export function instagramImageAccount(configs: Row[] | null) {
  const accounts = configs?.filter(c => c.platform === 'instagram')
  if (accounts?.length !== 1 || !configuredAmaduTownAccount(accounts[0], 'instagram')) return null
  const { credentials, settings } = accounts[0]
  const ids = [credentials.ig_user_id, credentials.instagram_user_id, credentials.business_account_id].filter(id => id != null)
  const apiVersion = settings.graph_api_version ?? 'v20.0'
  if (!numericId(ids[0]) || new Set(ids).size !== 1 || typeof credentials.access_token !== 'string'
    || typeof apiVersion !== 'string' || !/^v\d+\.\d+$/.test(apiVersion)) return null
  return { id: ids[0], apiVersion, token: credentials.access_token }
}

export function instagramCaption(payload: {
  postText: string; ctaText?: string | null; ctaUrl?: string | null; hashtags?: string[] | null
}) {
  const parts = [payload.postText]
  if (payload.ctaText) parts.push(payload.ctaText)
  if (payload.ctaUrl) parts.push(payload.ctaUrl)
  if (payload.hashtags?.length) {
    parts.push(payload.hashtags.map((tag) => tag.startsWith('#') ? tag : `#${tag}`).join(' '))
  }
  return parts.filter(Boolean).join('\n\n')
}

export function singleInstagramImage(item: Row, targets: string[]) {
  return Array.isArray(targets) && targets.includes('instagram') && Boolean(item.image_url) && !item.video_url
    && !item.carousel_slide_urls?.length && !item.carousel_slides?.length
    && !item.rag_context?.calendar_metadata?.instagram_carousel && item.content_format !== 'carousel'
    && !isAcceleratedCampaignRecordId(item.id)
}

export function noPost(row: Row) {
  return row.platform_post_id == null && row.platform_post_url == null && row.published_at == null
}

export type ImageAttempt = {
  claimed: Row
  receipt: Row
  checkpoint?: { version?: string; image: ReturnType<typeof imageBinding> }
  outcome?: Row
  postId?: string
  readiness?: keyof typeof readinessErrors | 'FINISHED' | 'PUBLISHED' | 'UNVERIFIED'
}

export function imageBinding(item: Row, row: Row, creationId: string) {
  const gate = item.rag_context.platform_submission_gate
  return {
    creation_id: creationId, content_id: item.id, release_id: gate.release_id,
    claimed_at: gate.claimed_at, claim_version: item.updated_at,
    approved_fingerprint: gate.approved_fingerprint, approved_version: gate.approved_version,
    approved_at: gate.approved_at, approved_by: gate.approved_by,
    account_id: gate.instagram_account_id, destination: gate.instagram_destination,
    publish_row_id: row.id, publishing_version: row.updated_at,
  }
}

export const readinessErrors = {
  ERROR: 'Instagram image container error',
  EXPIRED: 'Instagram image container expired',
  IN_PROGRESS: 'Instagram image container was not ready for publish',
}

export const missingMediaError = 'Media ID is not available'

// A history checksum detects drift, but cannot establish which kind of
// evidence the unchanged database receipt requires.
export function matchesImageFailureKind(resolution: Row, receipt: Row) {
  if (receipt.status !== 'failed' || !resolution.image) return false
  if (receipt.error_message === missingMediaError) {
    return resolution.status === 'TERMINAL_NON_DELIVERY' && !('creation_id' in resolution.image)
  }
  return ['ERROR', 'EXPIRED'].includes(resolution.status) && numericId(resolution.image.creation_id)
    && (resolution.readiness === resolution.status || resolution.readiness === 'IN_PROGRESS')
    && receipt.error_message === readinessErrors[resolution.readiness as keyof typeof readinessErrors]
}

// Cover the full gate as well as the failed row. Late additions to either
// (including new provider evidence) invalidate the original observation.
export function failureDigest(gate: Row, row: Row) {
  const { instagram_image_failure: _failure, ...evidence } = gate
  return socialReleaseFingerprint({ evidence, row })
}

export function isolatedImage(item: Row, rows: Row[]) {
  const gate = item.rag_context?.platform_submission_gate
  const row = rows[0]
  return gate && ['approved', 'scheduled'].includes(item.status) && item.platform === 'instagram'
    && onlyInstagram(item.target_platforms) && singleInstagramImage(item, item.target_platforms)
    && (!item.content_format || item.content_format === 'single_image')
    && (item.status === 'scheduled' || item.scheduled_for == null)
    && rows.length === 1 && row.platform === 'instagram' && row.content_id === item.id
    && typeof row.id === 'string' && row.id && row.status === 'failed' && version(row.updated_at)
    && noPost(row) && noPost(item) && noPost(gate) && noPost(item.rag_context) && gate.instagram_image_post_id == null
    && sameEvidence(gate.confirmed_platforms, {}) && gate.submit_after_approval === false
    && !gate.prior_gate && !gate.deterministic_failure && !gate.submitted_at && !gate.cancelled_at
    && !gate.canceled_at && !gate.schedule_recovery_resolution && !gate.platform_submission_reconciliation
}

// The failed receipt must be the exact one written before any media_publish.
// A readiness observation of FINISHED, PUBLISHED or an ambiguous response never qualifies.
export function recoverableImage(item: Row, rows: Row[]) {
  if (!isolatedImage(item, rows)) return null
  const gate = item.rag_context.platform_submission_gate
  const image = gate.instagram_image
  const readiness = gate.instagram_image_status as keyof typeof readinessErrors
  const row = rows[0]
  if (gate.status !== 'uncertain' || gate.reconciliation_required !== true || gate.instagram_reconciliation != null
    || !onlyInstagram(gate.platforms) || !onlyInstagram(gate.release_platforms)
    || !gate.release_id || !gate.approved_by || !version(gate.claimed_at) || !version(gate.approved_version)
    || !version(gate.approved_at) || gate.approved_fingerprint !== socialReleaseFingerprint(item)
    || gate.instagram_destination !== instagramDestination || !numericId(gate.instagram_account_id)
    || !numericId(image?.creation_id) || !version(image.claim_version) || !version(image.publishing_version)
    || !sameEvidence(image, imageBinding({ ...item, updated_at: image.claim_version },
      { ...row, updated_at: image.publishing_version }, image.creation_id))
    || !Object.hasOwn(readinessErrors, readiness) || row.error_message !== readinessErrors[readiness]
    || gate.instagram_image_failure !== failureDigest(gate, row)) return null
  return { image, readiness }
}

// One publish row per (content, platform). Keep it failed through resolution and
// reapproval. Only a separately authorized dispatch can claim it again.
export function confirmedImageFailure(item: Row, rows: Row[]) {
  if (!isolatedImage(item, rows)) return null
  const gate = item.rag_context.platform_submission_gate
  const history = gate.instagram_failures
  const last = Array.isArray(history) && history.at(-1)
  if (!last || gate.instagram_history_digest !== socialReleaseFingerprint({ history })
    || !last.resolved_by || !version(last.resolved_at) || !numericId(last.image?.account_id)
    || !matchesImageFailureKind(last, rows[0])
    || (last.status === 'TERMINAL_NON_DELIVERY' && (history.length !== 1 || item.status !== 'approved'
      || item.scheduled_for != null || !last.proof || !last.original_gate || !version(last.queue_version)
      || !version(last.checked_through) || !version(last.expires_at) || !last.audit_sha256))
    || last.image.destination !== instagramDestination || last.image.content_id !== item.id
    || !last.image.release_id || last.image.publish_row_id !== rows[0].id
    || last.image.approved_fingerprint !== socialReleaseFingerprint(item)
    || !sameEvidence(last.receipt, rows[0]) || gate.reconciliation_required !== false
    || gate.instagram_image != null || gate.instagram_image_status != null || gate.instagram_image_failure != null || gate.instagram_reconciliation != null
    || gate.release_id != null || gate.claimed_at != null || gate.release_platforms != null) return null
  if (gate.status === 'confirmed_failure') {
    return !gate.approved_at && !gate.approved_by && !gate.approved_fingerprint && !gate.approved_version ? last : null
  }
  return gate.status === 'approved' && onlyInstagram(gate.platforms)
    && gate.instagram_failure_release_id === last.image.release_id
    && gate.instagram_account_id === last.image.account_id && gate.instagram_destination === last.image.destination
    && gate.approved_fingerprint === last.image.approved_fingerprint && gate.approved_by
    && version(gate.approved_at) && version(gate.approved_version)
    && gate.approved_version !== last.image.approved_version && gate.approved_at !== last.image.approved_at ? last : null
}
