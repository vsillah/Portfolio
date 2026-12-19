import type { SupabaseClient } from '@supabase/supabase-js'
import { isDeepStrictEqual as same } from 'node:util'
import { z } from 'zod'
import { isEvidenceRepairCanaryId } from './evidence-repair-canary'
import { ANALYTICS_REQUIRED, measuredImageBlocker, ownerDecision } from './linkedin-image-evidence'
import { SOCIAL_BACKLOG_POLICY } from './social-backlog-orchestration'
import { calendarQueueIds, digest, fingerprint, REVIEW_REQUIRED, reviewTime, sha256, timestamp } from './social-calendar-five-reviews'
import { currentImageRefresh, IMAGE_POLICY } from './social-calendar-preparation'
import { preparationAttempt, preparationDeadline } from './social-calendar-preparation-deadline'
import { assessSavedCalendarReview } from './social-calendar-review-gate'
import { CALENDAR_SIDE_EFFECTS, type SocialContentCalendarItem } from './social-content-calendar'
import { validateSocialContentFinalCopyQuality, validateSocialPublicCopyFields } from './social-content-lifecycle'
import { validatePractitionerContentQuality } from './social-practitioner-content'
import { matchesRepositoryApproval, repositoryTimes } from './social-repository-evidence'
import { type SocialTopicSourceProjection, sanitizeApprovedSourceSummary } from './social-topic-source-receipts'
import { reminderTrace, type ReminderTrace } from './linkedin-calendar-reminders'
import { isSocialReleaseLocked } from './social-release-safety'

type Row = Record<string, any>
type Slot = SocialContentCalendarItem
type HeldHistory = { calendar: Row; queue: Row; reminders?: ReminderTrace[] }
const LEGACY_SOURCE = 'approved_social_insight_linkedin_lane'
const uuid = (value: unknown): value is string => z.guid().safeParse(value).success
const text = (v: unknown): v is string => typeof v === 'string' && !!v.trim()
const instant = (v: string) => timestamp.safeParse(v).success ? reviewTime(v) : NaN
const current = (v: string, now: Date) => instant(v) <= +now * 1000
const HANDOFF = 'Verify one authorized standalone LinkedIn image draft and the original calendar handoff, work owner and future time.'
const HISTORY = 'Reconcile duplicate ownership, reused media, prior attempts, cancellations or release locks before preparing this item.'
const MEDIA = 'Save one verified HTTPS image with alt text, its SHA-256 and a review MP4 for this exact creative. Repeat all five reviews after saving.'
const RESEARCH = 'Refresh one approved LinkedIn research packet with dated provenance, usable framework, privacy, rights and explicit expiry beyond the slot.'
const UNAVAILABLE = 'Cannot verify the protected LinkedIn evidence or saved versions. Restore access and recheck before review.'
const LOCKS = ['publishing_authorized', 'provider_actions_enabled', 'is_test_data', 'external_execution_enabled', 'external_execution_authorized', 'external_execution', 'provider_generation_enabled', 'upload_enabled',
  'schedule_enabled', 'publish_enabled', 'outreach_send_enabled', 'notifications_enabled', 'release_authorized']
const PRIOR = ['attempted_at', 'claim_token', 'claimed_at', 'prior_gate', 'release_id', 'release_platforms', 'deterministic_failure', 'platform_submission_review',
  'platform_submission', 'platform_submission_reconciliation', 'schedule_recovery_resolution', 'publication_cancelled_at',
  'cancelled_at', 'canceled_at', 'schedule_cancelled_at', 'superseded_at', 'superseded_by', 'latest_internal_decision',
  'linkedin_draft_handoff', 'mobile_decision_review', 'published_at', 'platform_post_id', 'platform_post_url', 'qa_fixture']

export function standaloneLinkedInImage(c: Slot) {
  const queue = c.social_content_queue
  return c.campaign_id === null && c.channel === 'linkedin' && queue?.content_format === 'single_image'
}

// Exclude joins and bookkeeping. A preparation write changes updated_at, never
// the approved slot, work, research version, queue bytes or five-review binding.
export function linkedInImageScope(c: Slot, queue: Row, work: Row, research: Row, binding: Row, topic: Row | null, held?: HeldHistory) {
  const { publish_preparation: _prior, ...metadata } = c.metadata
  return fingerprint({
    id: c.id, campaign_id: c.campaign_id, channel: c.channel, campaign_phase: c.campaign_phase,
    title: c.title, planned_angle: c.planned_angle, scheduled_for: c.scheduled_for, authorization_status: c.authorization_status,
    social_content_id: c.social_content_id, agent_work_item_id: c.agent_work_item_id, metadata,
    queue, work, research, binding, topic,
    ...(held && { held_history_sha256: fingerprint(held) }),
  })
}

function unsafe(row: Row) {
  return row.campaign_id != null || row.reconciliation_required === true || row.locked === true
    || row.superseded_by_agentified_packet === true || Object.keys(row.confirmed_platforms ?? {}).length > 0
    || ['blocked', 'cancelled', 'hold', 'held', 'locked', 'rejected', 'superseded'].includes(row.content_packet_status)
    || PRIOR.some(k => row[k] != null) || LOCKS.some(k => row[k] != null && row[k] !== false)
    || (row.platform_submission_gate != null && !same(row.platform_submission_gate, { status: 'pending' }))
    || Object.values(row.platform_submission_orchestration?.sideEffectsUntilFinalGate ?? {}).some(v => v !== false)
}

function consistentLinks(row: Row, calendar: Row, queue: Row, origin: string | null) {
  return typeof row === 'object' && !Array.isArray(row) && !unsafe(row)
    && Object.values(row.side_effects ?? {}).every(flag => flag === false)
    && [row.work_item_id, row.agent_work_item_id, row.linked_agent_work_item_id, row.source_work_item_id]
      .every(ref => ref == null || ref === origin)
    && (row.calendar_item_id == null || row.calendar_item_id === calendar.id)
    && (row.social_content_id == null || row.social_content_id === queue.id)
    && (row.channel == null || row.channel === 'linkedin') && (row.platform == null || row.platform === 'linkedin')
    && (row.target_platforms == null || same(row.target_platforms, ['linkedin']))
}

export function approvedLegacyLane(c: Slot, queue: Row, topic: Row, beforeFirstImage = false) {
  const m = c.metadata, ctx = queue.rag_context, t = topic.metadata
  const lane = t.channel_lanes?.linkedin, packet = lane?.draft_packet, visual = ctx.reviewed_visual_packet
  const asset = m.visual_asset_binding as Row
  return ctx.source === LEGACY_SOURCE && ctx.source_type === 'agent_work_item' && ctx.calendar_item_id === c.id
    && c.agent_work_item_id === topic.id && m.source_work_item_id === topic.id && ctx.source_work_item_id === topic.id
    && m.purpose === 'internal_review' && m.human_gate_required === true
    && t.insight?.sensitivity === 'public_safe' && (t.source_receipts != null || t.insight.source_receipts != null)
    && lane?.status === 'approved' && packet?.approval_status === 'approved' && packet.channel === 'linkedin'
    && text(queue.post_text) && packet.fields?.post_text === queue.post_text
    && packet.editorial_revision_receipt?.status === 'passed' && packet.orchestration_evidence?.editorial_challenger?.status === 'passed'
    && visual?.status === 'human_review_ready' && text(visual.packet_id) && visual.packet_id === m.reviewed_visual_packet_id
    && (lane.selected_for_content_id == null || lane.selected_for_content_id === queue.id)
    && same(packet.asset_review_packet, visual) && (beforeFirstImage ? asset == null : !!asset)
    && [visual.asset_sha256s, visual.media_sha256s].every(hashes => hashes == null || same(hashes, asset?.asset_sha256s))
    && (visual.alt_texts == null || same(visual.alt_texts, asset?.alt_texts))
    && [m, t, ctx, lane, packet, packet.fields, packet.shared_source ?? {}, visual].every(row =>
      consistentLinks(row, c, queue, topic.id) && (row.source_receipts == null || same(row.source_receipts, ctx.source_receipts)))
}

function handoffBlocker(c: Slot, queue: Row, work: Row, topic: Row | null, now: Date) {
  const m: Row = c.metadata, ctx = queue.rag_context, w = work.metadata, h = m.platform_draft_handoff
  if (c.autonomy_eligible !== false || c.attraction_campaigns || !current(c.updated_at, now)
    || !(instant(c.scheduled_for) > +now * 1000) || !['planned', 'due_soon', 'due_now'].includes(c.due_status)
    || !same(calendarQueueIds(c), [queue.id]) || queue.id !== c.social_content_id || queue.id !== c.social_content_queue?.id
    || queue.platform !== 'linkedin' || queue.content_format !== 'single_image' || !same(queue.target_platforms, ['linkedin'])
    || queue.status !== 'draft' || queue.scheduled_for !== null || !current(queue.updated_at, now)
    || h?.kind !== 'linkedin_social_content_draft' || h.status !== 'queued' || !current(h.created_at, now)
    || h.work_item_id !== work.id || h.social_content_id !== queue.id || work.status !== 'queued'
    || work.source_id !== c.id || work.source_type !== 'social_content_calendar_authorization' || !current(work.updated_at, now)
    || !w || !ctx || w.social_content_id !== queue.id || w.approval_boundary !== 'internal_platform_draft_handoff_only'
    || w.draft_handoff_only !== true || m.draft_handoff_only !== true || !uuid(m.authorized_by) || !current(m.authorized_at, now)
    || w.agent_work_item_id !== c.agent_work_item_id || w.calendar_item_id !== c.id || w.source !== work.source_type
    || w.campaign_id !== null || w.channel !== c.channel || w.campaign_phase !== c.campaign_phase || w.scheduled_for !== c.scheduled_for
    || w.authorized_by !== m.authorized_by || !current(w.authorized_at, now)) return HANDOFF
  if (topic) {
    const t = topic.metadata, lane = t?.channel_lanes?.linkedin
    if (unsafe(topic) || topic.id === work.id || topic.id !== m.source_work_item_id || topic.id !== ctx.source_work_item_id
      || topic.source_type !== 'social_topic_trigger' || !current(topic.updated_at, now)
      || !['proposed', 'queued', 'assigned', 'in_progress', 'ready_for_review'].includes(topic.status)
      || (topic.status === 'proposed' && lane?.status !== 'approved')
      || (ctx.source === LEGACY_SOURCE
        ? !approvedLegacyLane(c, queue, topic)
        : ctx.source !== 'social_topic_trigger' && ctx.source_type !== 'social_topic_trigger')
      || [m.work_item_id, c.agent_work_item_id, ctx.linked_agent_work_item_id].some(ref => ref != null && ref !== topic.id)
      || !lane || !['selected', 'draft_ready', 'in_review', 'approved'].includes(lane.status)
      || (lane.selected_for_content_id != null && lane.selected_for_content_id !== queue.id)
      || (lane.draft_packet && (lane.draft_packet.channel !== 'linkedin' || lane.draft_packet.approval_status === 'blocked'))
      || !text(t.insight?.title) || t.rolling_review_claims?.linkedin
      || [t, t.insight, lane, lane.draft_packet ?? {}, lane.draft_packet?.shared_source ?? {}, ctx].some(r =>
        unsafe(r) || (r.calendar_item_id != null && r.calendar_item_id !== c.id)
        || (r.social_content_id != null && r.social_content_id !== queue.id)
        || (r.channel != null && r.channel !== 'linkedin') || (r.scheduled_for != null && r.scheduled_for !== c.scheduled_for))
      || (ctx.authorization_status != null && ctx.authorization_status !== 'authorized')) return HANDOFF
  } else if (m.source_work_item_id != null || ctx.source_work_item_id != null || ctx.source !== work.source_type
    || ctx.authorization_status !== 'authorized' || ctx.publish_gate !== 'draft_only' || ctx.planned_angle !== c.planned_angle
    || ctx.linked_agent_work_item_id !== c.agent_work_item_id || ctx.calendar_item_id !== c.id || ctx.campaign_id !== null
    || ctx.channel !== c.channel || ctx.campaign_phase !== c.campaign_phase || ctx.scheduled_for !== c.scheduled_for
    || ctx.authorized_by !== m.authorized_by || !current(ctx.authorized_at, now)) return HANDOFF
  const lane = w.channel_lanes?.linkedin
  if (isSocialReleaseLocked(ctx) || [c, m, queue, ctx, ctx.calendar_metadata ?? {}, w, h, work].some(unsafe)
    || [m, ctx, w].some(r => r.external_execution_enabled !== false
      && !(r.publishing_authorized === false && r.provider_actions_enabled === false)) || w.rolling_review?.linkedin
    || w.rolling_review_claims?.linkedin || (lane && (lane.status !== 'not_started' || lane.draft_packet))
    || w.side_effects?.social_content_draft_created !== true || Object.keys(CALENDAR_SIDE_EFFECTS).some(k => w.side_effects[k] !== false)
    || Object.entries(w.side_effects).some(([k, v]) => k !== 'social_content_draft_created' && v !== false)) return HISTORY
  return null
}

function mediaBlocker(c: Slot, q: Row, binding?: Row) {
  const asset: Row = c.metadata.visual_asset_binding as Row
  if (!text(q.image_url) || !q.image_url.startsWith('https://amadutown.com/') || /[%\\]/.test(q.image_url) || !/^https:\/\/[^\s?#@]+\.(png|jpe?g|webp)$/i.test(q.image_url)
    || !URL.canParse(q.image_url) || new URL(q.image_url).href !== q.image_url
    || ['video_url', 'carousel_slides', 'carousel_slide_urls', 'carousel_pdf_url', 'voiceover_url'].some(k => q[k] != null)
    || asset?.kind !== 'single_image' || asset.primary_asset !== q.image_url
    || !same(asset.asset_sha256s, binding?.media_sha256s) || !same(asset.alt_texts, binding?.alt_texts)
    || !digest.safeParse(binding?.review_mp4_sha256).success || !text(binding?.alt_texts?.[0])
    || validateSocialPublicCopyFields([{ field: 'alt_text', text: binding.alt_texts[0] }]).status !== 'passed') return MEDIA
  return null
}

function researchBlocker(c: Slot, queue: Row, work: Row, topic: Row | null, r: Row, now: Date) {
  const m: Row = c.metadata, w = (topic ?? work).metadata, ctx = queue.rag_context
  const f = r.actor_metadata?.source_freshness_receipt
  const linked = w.insight?.approved_research_patterns
  if (unsafe(r) || unsafe(r.actor_metadata ?? {}) || unsafe(r.pattern_packet ?? {})
    || r.score_breakdown?.status === 'Unscored' || r.score_breakdown?.outlier_verdict === 'unscored'
    || r.score_breakdown?.performance_evidence === false || r.actor_metadata?.performance_evidence === 'unscored'
    || isEvidenceRepairCanaryId(r.id, 'packet') || !same(w.research_packet_ids, [r.id]) || [ctx, m, work.metadata, w].some(row =>
      (row.research_packet_ids != null && !same(row.research_packet_ids, [r.id]))
      || (row.source_packet_id != null && row.source_packet_id !== r.id))
    || !Array.isArray(linked) || linked.length !== 1 || linked[0]?.packet_id !== r.id
    || ['source_url', 'platform', 'pattern_status', 'pattern_packet', 'privacy_notes', 'outlier_score', 'retrieved_at']
      .some(k => !same(linked[0][k], r[k]))
    || r.platform !== 'linkedin' || r.status !== 'approved' || r.pattern_status !== 'usable_framework'
    || !text(r.privacy_notes) || !text(r.source_url) || !Object.keys(r.pattern_packet ?? {}).length
    || f?.status !== 'passed' || f.evidence_version !== r.updated_at || f.source_url !== r.source_url
    || f.provenance_status !== 'verified_primary_source' || !digest.safeParse(f.source_sha256).success
    || f.privacy_clearance?.status !== 'cleared' || f.rights_clearance?.status !== 'cleared'
    || !current(r.updated_at, now) || !(instant(f.observed_at) <= instant(r.retrieved_at) && instant(r.retrieved_at) <= instant(r.updated_at)
      && instant(f.expires_at) > instant(c.scheduled_for)
      && instant(f.expires_at) - instant(f.observed_at) <= SOCIAL_BACKLOG_POLICY.research_max_age_days * 86_400_000_000)) return RESEARCH
  if (!currentImageRefresh(m, now) || !(instant(m.jit_refresh_expires_at) > instant(c.scheduled_for)) || !(instant(m.jit_refreshed_at) >= instant(f.observed_at)
    && instant(m.jit_refresh_expires_at) <= instant(f.expires_at))) return 'Refresh and date the approved JIT evidence for this research version.'
  const quality = validatePractitionerContentQuality(queue as Parameters<typeof validatePractitionerContentQuality>[0])
  const application = quality.record?.framework_application
  if (!quality.record || !application || quality.status !== 'passed' || !text(queue.post_text) || validateSocialContentFinalCopyQuality(queue).status !== 'passed'
    || !current(quality.record.evidence_packet.redaction_receipt.reviewed_at ?? '', now) || !current(application.applied_at ?? '', now)
    || ctx.content_calibration?.experiment_tags?.channel !== 'linkedin'
    || m.review_checks?.privacy !== 'pass' || m.review_checks?.originality !== 'pass'
    || !['pass', 'pass_with_jit_refresh'].includes(m.review_checks?.source)
    || Object.values(m.review_checks).some(v => !['pass', 'pass_with_jit_refresh'].includes(String(v)))) {
    return 'Complete the practitioner, framework, voice, privacy, originality and measured research checks for the saved copy.'
  }
  return null
}

async function rows(query: PromiseLike<{ data: Row[] | null; error: unknown }>) {
  const { data, error } = await query
  if (error || !Array.isArray(data)) throw Error(UNAVAILABLE)
  return data
}

async function verifiedTopicSources(admin: SupabaseClient, q: Row, topic: Row, now: Date) {
  const pins = q.rag_context?.source_receipts
  if (!Array.isArray(pins) || !pins.length || pins.length > 50
    || [topic.metadata.source_receipts, topic.metadata.insight?.source_receipts]
      .some(refs => refs != null && !same(refs, pins))) return false
  const ids = pins.map(pin => pin?.receipt_id)
  if (new Set(ids).size !== pins.length || ids.some(id => !/^coverage:[a-f0-9]{32}$/.test(id))) return false
  const records = await rows(admin.from('social_topic_source_receipts')
    .select('*')
    .in('receipt_id', ids).limit(ids.length + 1))
  const repository = records.filter(row => row.source_kind?.startsWith('approved_repository_')
    || row.source_group === 'repository_documents') as SocialTopicSourceProjection[]
  const expected = q.rag_context.repository_approvals_sha256
  if (repository.some(row => !matchesRepositoryApproval(row, now.toISOString()))
    || (expected != null && repositoryTimes(repository) !== expected)) return false
  return records.length === ids.length && pins.every(pin => {
    const r = records.find(item => item.receipt_id === pin.receipt_id)
    return r && r.approval_status === 'approved' && r.privacy_classification === 'public_safe' && r.raw_content_included === false
      && (!r.source_kind?.startsWith('approved_repository_') || pin.approved_at === r.approved_at)
      && !r.is_test_data && !r.metadata?.is_test_data && text(r.source_id) && r.source_id === pin.source_id && r.summary_sha256 === pin.summary_sha256
      && text(r.approved_summary) && r.approved_summary === sanitizeApprovedSourceSummary(r.approved_summary)
      && sha256(r.approved_summary) === r.summary_sha256 && text(r.approved_by) && text(r.provenance)
      && current(r.approved_at, now) && instant(r.observed_at) <= instant(r.approved_at)
      && r.receipt_id === 'coverage:' + sha256([r.source_kind, r.source_id, r.product_identity, r.lifecycle_stage, r.summary_sha256].join('|')).slice(0, 32)
      && ['approval_status', 'privacy_classification', 'raw_content_included', 'approved_by', 'approved_at', 'provenance', 'source_kind']
        .every(k => !(k in pin) || r[k] === pin[k])
      && (pin.product_ids == null || same(pin.product_ids, [r.product_identity]))
  })
}

// A held row is still an owner until a new protected decision covers both
// versions. Read the original rows without joins so the pin is reproducible.
async function heldHistory(admin: SupabaseClient, old: Row, c: Slot, q: Row, topic: Row, binding: Row, now: Date, beforeClosure: boolean): Promise<HeldHistory | null> {
  const m = old.metadata, decision = m?.operator_calendar_decision, id = old.social_content_id
  if (!uuid(old.id) || old.id !== old.id.toLowerCase() || old.id === c.id || isEvidenceRepairCanaryId(old.id, 'calendar')
    || !uuid(id) || id !== id.toLowerCase() || id === q.id || isEvidenceRepairCanaryId(id, 'queue') || old.channel !== 'linkedin'
    || old.agent_work_item_id !== topic.id || old.campaign_id !== null || old.autonomy_eligible !== false
    || old.due_status !== 'cancelled' || old.authorization_status !== 'expired' || !(instant(old.scheduled_for) < +now * 1000)
    || !current(old.updated_at, now) || m?.purpose !== 'internal_review' || m.review_only !== true
    || m.social_content_id !== id || m.publishing_authorized !== false || m.provider_actions_enabled !== false
    || decision?.decision !== 'held' || decision.external_execution_authorized !== false || !text(decision.reason)
    || instant(decision.decided_at) !== instant(old.updated_at) || unsafe(old)
    || m.platform_draft_handoff != null || m.publish_preparation != null) return null

  const [queues, owners, attempts, submissions, work, handoffs] = await Promise.all([
    rows(admin.from('social_content_queue').select('*').or(`id.eq.${id},rag_context->>calendar_item_id.eq.${old.id}`).limit(2)),
    rows(admin.from('social_content_calendar_items').select('id,updated_at').or([
      `social_content_id.eq.${id}`, `metadata->>social_content_id.eq.${id}`, `metadata->platform_draft_handoff->>social_content_id.eq.${id}`,
    ].join(',')).limit(2)),
    rows(admin.from('social_content_publishes').select('id').eq('content_id', id).limit(1)),
    rows(admin.from('social_content_platform_submission_receipts').select('id').or(`social_content_id.eq.${id},calendar_item_id.eq.${old.id}`).limit(1)),
    rows(admin.from('agent_work_items').select('*').or([
      `source_id.eq.${old.id}`, `source_id.eq.${id}`, `metadata->>calendar_item_id.eq.${old.id}`, `metadata->>social_content_id.eq.${id}`,
      `and(source_type.eq.social_content_linkedin_draft_handoff,source_id.eq.${q.id})`,
    ].join(',')).limit(3)),
    rows(admin.from('social_linkedin_handoff_decisions').select('id').in('social_content_id', [id, q.id]).limit(1)),
  ])
  const queue = queues[0], ctx = queue?.rag_context
  if (owners.length !== 1 || owners[0].id !== old.id || owners[0].updated_at !== old.updated_at
    || attempts.length || submissions.length || work.length > 2 || handoffs.length || queues.length !== 1
    || queue.id !== id || queue.platform !== 'linkedin' || !same(queue.target_platforms, ['linkedin'])
    || queue.status !== 'draft' || queue.scheduled_for !== null
    || !text(queue.post_text) || !(instant(queue.updated_at) <= instant(decision.decided_at))
    || ctx?.source !== 'human_qa_approved_jit_campaign_packet' || ctx.workflow_state !== 'human_review_required'
    || ctx.review_only !== true || isSocialReleaseLocked(ctx) || ctx.calendar_item_id != null
    || ctx.platform_draft_handoff != null || ctx.publish_preparation != null
    || ![m, decision, queue, ctx].every(row => consistentLinks(row, old, queue, null))
    || !['stable_campaign_identity', 'content_version', 'product_id'].every(key => text(m[key]) && m[key] === ctx[key])
    || !Array.isArray(ctx.source_lineage) || !ctx.source_lineage.length || !ctx.source_lineage.every(text)) return null

  // Compare only ownership, source, copy and creative fields. Free-form
  // historical notes are bound to the decision but are not identity claims.
  const normalize = (value: string) => value.trim().replace(/\s+/g, ' ').replace(/^(?:work|sha256):/i, '').toLowerCase()
  const currentRefs = new Set([c.id, q.id, topic.id, (c.metadata.platform_draft_handoff as Row).work_item_id,
    c.metadata.reviewed_visual_packet_id, q.image_url, q.post_text, binding.creative_sha256, binding.source_manifest_sha256,
    ...[c.metadata, q.rag_context, topic.metadata].flatMap(row => [row.stable_campaign_identity, row.content_version]),
    binding.review_mp4_sha256, ...binding.media_sha256s, ...topic.metadata.research_packet_ids,
    ...topic.metadata.insight.approved_research_patterns.map((p: Row) => p.source_url),
    ...q.rag_context.source_receipts.flatMap((pin: Row) => [pin.source_id, pin.receipt_id, pin.summary_sha256])].filter(text).map(normalize))
  const priorRefs = [old.id, id, queue.post_text, ...ctx.source_lineage,
    ...[m, queue, ctx, m.visual_asset_binding, ctx.reviewed_visual_packet].filter(Boolean).flatMap(row => [
      row.stable_campaign_identity, row.content_version, row.packet_id, row.reviewed_visual_packet_id, row.source_packet_id,
      row.image_url, row.primary_asset, row.approved_visual_sha256, row.asset_sha256, row.source_manifest_sha256,
      row.review_mp4_sha256, ...(row.asset_sha256s ?? []), ...(row.media_sha256s ?? []),
      ...(row.source_receipts ?? []).flatMap((pin: Row) => [pin.source_id, pin.receipt_id, pin.summary_sha256]),
    ])]
  if (priorRefs.some(ref => text(ref) && currentRefs.has(normalize(ref)))) return null
  const reminders = await reminderTrace(admin, old, work, now, String(c.metadata.authorized_by),
    beforeClosure ? 'before-closure' : 'terminal')
  if (!reminders) return null
  return { calendar: old, queue, ...(reminders.length ? { reminders } : {}) }
}

async function analyticsBlocker(admin: SupabaseClient, c: Slot, q: Row, work: Row, r: Row, binding: Row, topic: Row | null, now: Date, lastReview: string, held?: HeldHistory) {
  // The reviewed calendar pins the snapshot under the immutable review chain. It can
  // never supply its own approval, observations, trusted path or computed score.
  const pin = (c.metadata.visual_asset_binding as Row).linkedin_image_evidence
  if (!uuid(pin?.approval_id) || !digest.safeParse(pin.snapshot_sha256).success
    || pin.work_sha256 !== fingerprint({ work, topic }) || pin.research_sha256 !== fingerprint(r)) return ANALYTICS_REQUIRED
  const decisions = await rows(admin.from('agent_approvals').select('id,run_id,approval_type,status,decided_by_user_id,decided_at,metadata')
    .eq('approval_type', IMAGE_POLICY).eq('metadata->>calendar_item_id', c.id)
    .eq('metadata->>content_updated_at', q.updated_at).limit(2))
  const a = decisions[0]
  const parsed = ownerDecision.safeParse(a?.metadata)
  if (decisions.length !== 1 || !parsed.success || a.id !== pin.approval_id || !uuid(a.run_id)
    || a.approval_type !== IMAGE_POLICY || a.status !== 'approved' || a.decided_by_user_id !== c.metadata.authorized_by
    || !(instant(a.decided_at) > instant(lastReview)) || !current(a.decided_at, now) || [work.updated_at, topic?.updated_at ?? work.updated_at, q.updated_at, r.updated_at].some(t => instant(t) > instant(a.decided_at))) {
    return ANALYTICS_REQUIRED
  }
  const p = parsed.data
  if (p.calendar_item_id !== c.id || p.social_content_id !== q.id || p.content_updated_at !== q.updated_at
    || p.work_item_id !== work.id || p.work_updated_at !== work.updated_at || p.research_packet_id !== r.id
    || p.research_updated_at !== r.updated_at || p.snapshot_sha256 !== pin.snapshot_sha256
    || held?.reminders?.some(trace => instant(trace.disposition!.recorded_at) >= instant(a.decided_at))
    || (held && [held.calendar, held.queue].some(row => instant(row.updated_at) > instant(a.decided_at)))
    || p.scope_sha256 !== linkedInImageScope(c, q, work, r, binding, topic, held)
    || p.expires_at !== r.actor_metadata.source_freshness_receipt.expires_at || !(instant(p.expires_at) > instant(c.scheduled_for))) {
    return held ? 'Unscored. Bind the owner decision to this candidate and the exact held calendar and draft versions.'
      : 'Unscored. Rebind the owner decision to the exact calendar, saved image, work, research and expiry.'
  }
  const artifacts = await rows(admin.from('agent_run_artifacts').select('id,run_id,ref_id,artifact_type,created_at,metadata')
    .eq('run_id', a.run_id).eq('artifact_type', IMAGE_POLICY).eq('ref_id', r.id).limit(2))
  const artifact = artifacts[0]
  if (artifacts.length !== 1 || artifact.id !== p.artifact_id || artifact.run_id !== a.run_id
    || artifact.artifact_type !== IMAGE_POLICY || artifact.ref_id !== r.id || !(instant(artifact.created_at) <= instant(a.decided_at))
    || (c.metadata.proposal_manifest_sha256 != null && instant(artifact.created_at) !== instant(q.updated_at))) return ANALYTICS_REQUIRED
  return measuredImageBlocker(artifact.metadata, {
    ...p, id: a.id, decided_by_user_id: a.decided_by_user_id, decided_at: a.decided_at,
  }, r.source_url, r.outlier_score)
}

// Operator staging can inspect unregistered evidence but cannot produce a ready
// receipt. The cron and GET always use the persisted review register below.
export async function inspectLinkedInEvidence(admin: SupabaseClient, c: Slot, now: Date,
  staging?: { binding: Row; beforeClosure: boolean }) {
  const m: Row = c.metadata, id = c.social_content_id, wid = m.platform_draft_handoff?.work_item_id
  const deadline = preparationDeadline(c)
  const href = uuid(id) ? `/admin/social-content/${id}?step=copy`
    : `/admin/agents/content-intelligence?section=calendar&calendar_item=${c.id}#content-calendar-gate`
  const { publish_preparation: _prior, ...metadata } = m
  const inputs: Row = { version: IMAGE_POLICY, id: c.id, content: id, deadline, slot: c.scheduled_for, metadata }
  const blocked = (...reasons: (string | null)[]) => {
    const blocker = [...new Set(reasons.filter(Boolean))].join(' ')
    return { state: 'blocked' as const, lineage: fingerprint({ inputs, blocker }), blocker, href }
  }
  if (staging && (!standaloneLinkedInImage(c) || !uuid(c.id) || c.authorization_status !== 'authorized'
    || isEvidenceRepairCanaryId(c.id, 'calendar') || (m.publish_preparation != null
    && (m.publish_preparation.status !== 'blocked' || unsafe(m.publish_preparation)
      || m.publish_preparation.invalidated_content_version != null)))) return blocked(HANDOFF)
  const missing = c.social_content_queue?.image_url ? null : MEDIA
  if (!uuid(id) || !uuid(wid) || wid !== wid.toLowerCase() || isEvidenceRepairCanaryId(id, 'queue')) return blocked(HANDOFF, missing, ANALYTICS_REQUIRED)
  // Only the explicit topic key selects topic evidence. Calendar-created drafts
  // can still have an originating work item distinct from their authorization.
  const tid = m.source_work_item_id
  const origins = [c.agent_work_item_id, tid, m.work_item_id].filter(ref => ref != null)
  const origin = origins[0]
  if (origins.some(ref => !uuid(ref) || ref !== ref.toLowerCase() || ref !== origin || ref === wid)
    || !current(c.social_content_queue?.updated_at ?? '', now)) return blocked(HANDOFF, missing, ANALYTICS_REQUIRED)
  // Mirror workCalendarLinks. Independent drafts can share a Human QA deadline.
  const workRefs = ['agent_work_item_id', 'metadata->>source_work_item_id', 'metadata->>work_item_id',
    'metadata->platform_draft_handoff->>work_item_id']
  const [topics, queues, works, links, history, submissions, reviews] = await Promise.all([
    tid ? rows(admin.from('agent_work_items').select('*').eq('id', tid).limit(2)) : [],
    rows(admin.from('social_content_queue').select('*').or([`id.eq.${id}`, `rag_context->>calendar_item_id.eq.${c.id}`,
      ...(origin ? [`and(platform.eq.linkedin,rag_context->>source_work_item_id.eq.${origin})`,
        `and(platform.eq.linkedin,rag_context->>linked_agent_work_item_id.eq.${origin})`] : [])].join(',')).limit(2)),
    rows(admin.from('agent_work_items').select('*').eq('source_type', 'social_content_calendar_authorization')
      .or(`id.eq.${wid},source_id.eq.${c.id},metadata->>social_content_id.eq.${id},metadata->>calendar_item_id.eq.${c.id}`).limit(2)),
    rows(admin.from('social_content_calendar_items').select('*').or([
      `social_content_id.eq.${id}`, `metadata->>social_content_id.eq.${id}`, `metadata->platform_draft_handoff->>social_content_id.eq.${id}`,
      ...workRefs.map(key => `${key}.eq.${wid}`),
      ...(origin ? workRefs.map(key => `and(channel.eq.linkedin,${key}.eq.${origin})`) : []),
    ].join(',')).limit(3)),
    rows(admin.from('social_content_publishes').select('id').eq('content_id', id).limit(1)),
    rows(admin.from('social_content_platform_submission_receipts').select('id').or(`social_content_id.eq.${id},calendar_item_id.eq.${c.id}`).limit(1)),
    rows(admin.from('social_calendar_review_results').select('calendar_item_id,social_content_id,content_updated_at,position,version,binding,review')
      .eq('calendar_item_id', c.id).eq('social_content_id', id).eq('content_updated_at', c.social_content_queue?.updated_at).order('position').limit(6)),
  ])
  const q = queues[0], work = works[0], topic = topics[0] ?? null
  const own = links.filter(row => row.id === c.id), peer = links.find(row => row.id !== c.id)
  if ((tid && topics.length !== 1) || queues.length !== 1 || works.length !== 1 || links.length > 2 || own.length !== 1
    || own[0].updated_at !== c.updated_at || q.updated_at !== c.social_content_queue?.updated_at || history.length || submissions.length
    || (peer && (!topic || q.rag_context?.source !== LEGACY_SOURCE))) {
    return blocked(HISTORY, missing, ANALYTICS_REQUIRED)
  }
  const review = assessSavedCalendarReview(c, q, reviews, now)
  Object.assign(inputs, { queue: fingerprint(q), work: fingerprint({ work, topic }), review: review.version })
  const binding = staging?.binding ?? reviews[0]?.binding
  const media = mediaBlocker(c, q, binding)
  const handoff = handoffBlocker(c, q, work, topic, now)
  const packet = (topic ?? work).metadata?.research_packet_ids?.[0]
  if (!uuid(packet)) return blocked(handoff, media, RESEARCH, ANALYTICS_REQUIRED, review.blocker)
  const research = await rows(admin.from('social_content_research_packets').select('*').eq('id', packet).limit(2))
  const r = research[0]
  if (research.length !== 1 || r.id !== packet) return blocked(handoff, media, RESEARCH, ANALYTICS_REQUIRED, review.blocker)
  inputs.research = fingerprint(r)
  const source = handoff ? null : researchBlocker(c, q, work, topic, r, now)
  if (handoff || media || source || (!staging && (review.blocker || reviews.length !== 5))) {
    return blocked(handoff, media, source, ANALYTICS_REQUIRED, review.blocker ?? (reviews.length !== 5 ? REVIEW_REQUIRED : null))
  }
  if (topic && !await verifiedTopicSources(admin, q, topic, now)) {
    return blocked('Verify each original topic receipt, approved summary hash, public-use clearance and current owner approval.')
  }
  const held = peer ? await heldHistory(admin, peer, c, q, topic, binding, now, staging?.beforeClosure === true) : undefined
  if (held === null) return blocked(HISTORY)
  if (held) inputs.held_history_sha256 = fingerprint(held)
  const [images, reused] = await Promise.all([
    rows(admin.from('social_content_queue').select('id').eq('image_url', q.image_url).neq('id', id).limit(1)),
    rows(admin.from('social_calendar_review_results').select('social_content_id').neq('social_content_id', id)
      .contains('binding', { media_sha256s: binding.media_sha256s }).limit(1)),
  ])
  if (images.length || reused.length) return blocked(HISTORY)
  return { state: 'inspected' as const, inputs, href, q, work, r, binding, topic, held, reviews, wid, id, blocked }
}

export async function inspectLinkedInQualification(admin: SupabaseClient, c: Slot, now: Date) {
  const result = await inspectLinkedInEvidence(admin, c, now)
  if (result.state === 'blocked') return result
  const { inputs, href, q, work, r, binding, topic, held, reviews, wid, id, blocked } = result
  const reason = await analyticsBlocker(admin, c, q, work, r, binding, topic, now, reviews[4].review.completed_at, held)
  if (reason) return blocked(reason)
  return { state: 'ready' as const, lineage: fingerprint(inputs), href, content_version: binding.creative_sha256 as string,
    work_item_id: wid, social_content_id: id, content_updated_at: q.updated_at as string,
    source_expires_at: r.actor_metadata.source_freshness_receipt.expires_at as string }
}

// GET projections must revalidate the stored receipt, including revocation
// and related-row drift, without generating another preparation attempt.
export async function verifiedImageLineage(admin: SupabaseClient, c: Slot, now: Date) {
  try {
    const p = c.metadata.publish_preparation as Row
    if (p?.kind !== IMAGE_POLICY || p.status !== 'ready' || p.notifications_enabled !== false
      || p.external_execution_enabled !== false || unsafe(p) || !standaloneLinkedInImage(c)
      || c.authorization_status !== 'authorized' || !uuid(c.id) || !timestamp.safeParse(c.scheduled_for).success
      || isEvidenceRepairCanaryId(c.id, 'calendar')) return null
    const result = await inspectLinkedInQualification(admin, c, now)
    return result.state === 'ready' && result.lineage === p.evidence_version && result.lineage === p.source_lineage
      && result.work_item_id === p.work_item_id && result.social_content_id === p.social_content_id
      && result.content_updated_at === p.content_updated_at && result.content_version === p.content_version
      && result.source_expires_at === p.source_expires_at && result.href === p.review_path ? result.lineage : null
  } catch {
    return null
  }
}

export async function prepareStandaloneLinkedInImage(admin: SupabaseClient, c: Slot, now: Date) {
  const previous = c.metadata?.publish_preparation as Row | undefined
  const deadline = preparationDeadline(c)
  if (!standaloneLinkedInImage(c) || !uuid(c.id) || c.authorization_status !== 'authorized'
    || !current(c.updated_at, now) || !deadline || !current(deadline, now) || !timestamp.safeParse(c.scheduled_for).success
    || ['cancelled', 'completed'].includes(c.due_status) || isEvidenceRepairCanaryId(c.id, 'calendar')
    || (previous && (unsafe(previous) || (previous.status !== 'blocked'
      && !(previous.status === 'ready' && previous.kind === IMAGE_POLICY))))) return null
  const conflict = { state: 'blocked' as const, blocker: UNAVAILABLE, href: `/admin/agents/content-intelligence?section=calendar&calendar_item=${c.id}#content-calendar-gate` }
  try {
    const result = await inspectLinkedInQualification(admin, c, now)
    const { lineage, state } = result
    if (previous?.kind === IMAGE_POLICY && previous.evidence_version === lineage && previous.status === state) return null
    if (state === 'ready' && previous?.invalidated_content_version === result.content_version) return conflict
    const attempt = preparationAttempt({ previous, evidenceVersion: lineage, ready: false })
    if (!attempt.shouldCheck) return null
    // A second independent read detects changed related rows before promotion.
    // The final conditional write owns just the existing calendar version.
    if (state === 'ready' && !same(result, await inspectLinkedInQualification(admin, c, now))) return conflict
    const preparation = {
      kind: IMAGE_POLICY, status: state, trigger_at: deadline, preparation_deadline: deadline,
      scheduled_for: c.scheduled_for, social_content_id: c.social_content_id, content_updated_at: c.social_content_queue?.updated_at,
      source_lineage: lineage, evidence_version: lineage, retry_count: attempt.retryCount, rechecks_per_evidence_version: 1,
      external_execution_enabled: false, notifications_enabled: false,
      ...(result.state === 'ready' ? {
        prepared_at: now.toISOString(), review_path: result.href, content_version: result.content_version,
        work_item_id: result.work_item_id, source_expires_at: result.source_expires_at, source_freshness_status: 'fresh',
        action: 'review_receipt_backed_social_content_package',
      } : {
        blocked_at: now.toISOString(), blocker: result.blocker, recovery_action: result.href,
        invalidated_content_version: previous?.status === 'ready' ? previous.content_version : previous?.invalidated_content_version ?? null,
        owner: 'research-source-register', next_recheck_condition: 'evidence_version_change',
      }),
    }
    const saved = await rows(admin.from('social_content_calendar_items')
      .update({ metadata: { ...c.metadata, publish_preparation: preparation } })
      .eq('id', c.id).eq('updated_at', c.updated_at).eq('authorization_status', 'authorized').is('campaign_id', null)
      .eq('channel', 'linkedin').eq('social_content_id', c.social_content_id).eq('scheduled_for', c.scheduled_for)
      .eq('due_status', c.due_status).select('id'))
    return saved.length === 1 && saved[0].id === c.id ? result : conflict
  } catch {
    return conflict
  }
}
