/**
 * GET/POST /api/cron/social-content-calendar-due-gates
 *
 * Finds pending authorization gates and authorized draft preparation gaps due
 * within 24h or overdue within 30 days, then creates internal Agent Ops work.
 * If an unreleased calendar approval date has already elapsed, the cron
 * recalibrates the unreleased campaign sequence forward and creates a review
 * item instead of leaving stale dates visible.
 * Auth: Bearer CRON_SECRET or N8N_INGEST_SECRET.
 * This route does not publish, upload, schedule externally, or call providers.
 */

import { NextRequest, NextResponse } from 'next/server'
import { getCampaignReviewBacklog, prepareCampaignReviewBatch } from '@/lib/campaign-review-backlog'
import { preparationAttempt, preparationDeadline, PREPARATION_SCAN_LEAD_DAYS } from '@/lib/social-calendar-preparation-deadline'
import { prepareStandaloneLinkedInImage, standaloneLinkedInImage } from '@/lib/linkedin-standalone-preparation'
import { projectSocialCalendarPreparation } from '@/lib/social-calendar-preparation'
import { getSlackAgentSource } from '@/lib/slack-agent-environment'
import { createAgentWorkItem } from '@/lib/agent-work-items'
import { runAgentSlackNotificationSweep } from '@/lib/agent-slack-notification-sweep'
import { supabaseAdmin } from '@/lib/supabase'
import { excludeEvidenceRepairCanaries, isEvidenceRepairCanaryId } from '@/lib/evidence-repair-canary'
import {
  CALENDAR_CHANNEL_LABELS,
  CALENDAR_SIDE_EFFECTS,
  calendarApprovalGateSummary,
  calendarDueGatePingAlreadySent,
  calendarDueGateScheduleKey,
  calendarMissedReleaseWindow,
  dueGateWindow,
  deriveDueStatus,
  parseMetadata,
  recalibrateCalendarSequence,
  type CalendarRecalibrationRow,
  type SocialContentCalendarItem,
} from '@/lib/social-content-calendar'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const CALENDAR_LOOKBACK_HOURS = 30 * 24
const CALENDAR_SCAN_PAGE_SIZE = 50
const CALENDAR_MAX_SCAN_ROWS = 250
const CALENDAR_MAX_CANDIDATES = 50
const CALENDAR_NOTIFICATION_BATCH_SIZE = 20

type AuthorizationCandidate = {
  item: SocialContentCalendarItem
  window: '24h' | '2h'
}

type CalendarRecalibrationCandidate = {
  item: SocialContentCalendarItem
}

type DueGatePingUpdate = {
  item: SocialContentCalendarItem
  window: '24h' | '2h'
  workItemId: string
  scheduleKey: string
  dueStatus: ReturnType<typeof deriveDueStatus>
}

function isAuthorizedCronRequest(request: NextRequest): boolean {
  const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '')
  const allowedTokens = [process.env.CRON_SECRET, process.env.N8N_INGEST_SECRET].filter(Boolean)
  return Boolean(token && allowedTokens.includes(token))
}

function assertSupabaseWriteSucceeded(result: { error?: { message?: string } | null }, action: string) {
  if (result.error) {
    throw new Error(`${action}: ${result.error.message ?? 'Supabase write failed'}`)
  }
}

async function bodyOrEmpty(request: NextRequest) {
  if (request.method === 'GET') return {}
  return request.json().catch(() => ({})) as Promise<Record<string, unknown>>
}

function isDryRun(request: NextRequest, body: Record<string, unknown>) {
  const { searchParams } = new URL(request.url)
  return searchParams.get('dry_run') === '1'
    || searchParams.get('dry_run') === 'true'
    || body.dry_run === true
}

type BlockerReceipt = { blockedAt: string; evidenceVersion: string }

function notificationIds(rows: Array<{ id: string; state: string; trigger_at: string; channel?: string; content_format?: string; internal_review_only?: boolean }>, now: Date, blockerReceipts: Map<string, BlockerReceipt>) {
  // A newly persisted preparation blocker can supersede an eligible backlog
  // projection, so the write receipt is authoritative for blocked notices.
  const internal = new Set(rows.filter(row => (row.channel === 'instagram' && row.content_format === 'carousel')
    || row.internal_review_only === true).map(row => row.id))
  return [...new Set([...blockerReceipts.keys(), ...rows.filter(row => row.state === 'ready'
    && Date.parse(row.trigger_at) <= now.getTime()).map(row => row.id)])].filter(id => !internal.has(id))
}

function currentBlockerReceipts(receipts: Array<{ calendar_item_id: string; state: string; evidence_version: string }>, now: Date) {
  return new Map(receipts.filter(receipt => receipt.state === 'blocked' && receipt.evidence_version)
    .map(receipt => [receipt.calendar_item_id, { blockedAt: now.toISOString(), evidenceVersion: receipt.evidence_version }] as const))
}

async function notifyCalendarPreparation(ids: string[], input: { dryRun: boolean; triggerSource: string; blockerReceipts: Map<string, BlockerReceipt> }) {
  const unique = [...new Set(ids)]
  // Fresh blockers have only this cycle's receipt, so serve them before
  // rotating retryable ready packets through the bounded notification batch.
  const blocked = unique.filter(id => input.blockerReceipts.has(id))
  const ready = unique.filter(id => !input.blockerReceipts.has(id))
  const slot = Math.floor(Date.now() / (15 * 60_000))
  const offset = ready.length ? (slot * CALENDAR_NOTIFICATION_BATCH_SIZE) % ready.length : 0
  const selected = [...blocked.slice(0, CALENDAR_NOTIFICATION_BATCH_SIZE),
    ...[...ready.slice(offset), ...ready.slice(0, offset)].slice(0, Math.max(0, CALENDAR_NOTIFICATION_BATCH_SIZE - blocked.length))]
  const results: Array<{ calendar_item_id: string; requested: boolean; delivered: boolean; incomplete: boolean; deduped: boolean; receipt_key?: string; run_id?: string; reason?: string }> = []
  for (const calendarItemId of selected) {
    const options = {
      mode: 'immediate' as const, kinds: ['social_calendar_preparation' as const],
      goalId: 'social-content-calendar', calendarItemIds: [calendarItemId],
      calendarBlockerReceipt: input.blockerReceipts.get(calendarItemId),
      actorLabel: 'Calendar preparation receipt', triggerSource: input.triggerSource,
    }
    const enabled = process.env.SOCIAL_CALENDAR_PREPARATION_NOTIFICATIONS_ENABLED === 'true'
    let result: Awaited<ReturnType<typeof runAgentSlackNotificationSweep>>['results'][number] | undefined
    try {
      const sweep = await runAgentSlackNotificationSweep({ ...options, dryRun: input.dryRun || !enabled })
      result = sweep.results?.[0]
    } catch (error) {
      results.push({ calendar_item_id: calendarItemId, requested: enabled && !input.dryRun,
        delivered: false, incomplete: !input.dryRun, deduped: false,
        reason: error instanceof Error ? error.message : 'Calendar preparation notification failed.' })
      continue
    }
    if (!result || (result.skipped && result.itemCount === 0)) continue
    const delivered = enabled && !input.dryRun
      && (result.sent || result.deduped)
      && Boolean(result.deliveredCalendarItemIds?.includes(calendarItemId) && result.slackChannel && result.slackMessageTs)
    const requested = !input.dryRun && enabled && !result.deduped
      && (result.itemCount > 0 || Boolean(result.error))
    results.push({
      calendar_item_id: calendarItemId, requested, delivered, incomplete: !input.dryRun && !delivered,
      deduped: result.deduped, receipt_key: result.receiptKey, run_id: result.runId,
      reason: !enabled ? 'Slack notification delivery is disabled.'
        : result.error ?? result.reason ?? (!delivered && (result.sent || result.deduped)
          ? 'Slack delivery receipt lacks the exact calendar item, channel, or message ID.' : undefined),
    })
  }
  return {
    dry_run: input.dryRun,
    candidate_count: unique.length,
    deferred_count: Math.max(0, unique.length - selected.length),
    requested_count: results.filter(result => result.requested).length,
    delivered_count: results.filter(result => result.delivered).length,
    incomplete_count: results.filter(result => result.incomplete).length,
    results,
  }
}

function pingAlreadySent(item: SocialContentCalendarItem, window: '24h' | '2h') {
  return calendarDueGatePingAlreadySent(item, window)
}

function preparationAlreadyRecorded(item: SocialContentCalendarItem, now: Date) {
  const metadata = parseMetadata(item.metadata)
  const preparation = parseMetadata(metadata.publish_preparation)
  const socialContentId = item.social_content_queue?.id ?? item.social_content_id
  return Boolean(socialContentId
    && projectSocialCalendarPreparation(item as unknown as Record<string, unknown>, socialContentId, now)?.state === 'ready'
    && preparation.scheduled_for === item.scheduled_for
    && preparation.trigger_at === preparationDeadline(item)
    && typeof preparation.source_lineage === 'string'
    && preparation.source_lineage.length > 0)
}

function preparationTriggerAt(item: SocialContentCalendarItem) {
  return Date.parse(preparationDeadline(item) || '')
}

function preparationPriority(item: SocialContentCalendarItem) {
  const priority = parseMetadata(item.metadata).review_priority
  if (priority === 'urgent') return 0
  if (priority === 'high') return 1
  if (priority === 'low') return 3
  return 2
}

function isWithinPreparationWindow(item: SocialContentCalendarItem, now: Date) {
  const triggerAt = preparationTriggerAt(item)
  if (!Number.isFinite(triggerAt)) return false
  return triggerAt >= now.getTime() - CALENDAR_LOOKBACK_HOURS * 60 * 60 * 1000
    && triggerAt <= now.getTime()
}

function isInstagramCarousel(item: SocialContentCalendarItem) {
  const queue = item.social_content_queue
  return item.channel === 'instagram' && queue && 'content_format' in queue && queue.content_format === 'carousel'
}

function scopedFacebookCalendar(item: { channel: string; metadata: unknown }) {
  if (item.channel !== 'facebook') return false
  const metadata = parseMetadata(item.metadata)
  return Object.prototype.hasOwnProperty.call(metadata, 'facebook_evidence')
    || Object.prototype.hasOwnProperty.call(metadata, 'facebook_evidence_digest')
}

function needsPublishPreparation(item: SocialContentCalendarItem, now: Date) {
  if (item.authorization_status !== 'authorized' || !isWithinPreparationWindow(item, now)) return false
  const queue = item.social_content_queue
  if (!queue || !['draft', 'approved'].includes(queue.status)) return false
  // A prior calendar receipt alone cannot attest to current queue, source,
  // publication and immutable receipt versions. The backlog dedupes the write.
  if (!isInstagramCarousel(item) && !standaloneLinkedInImage(item) && calendarMissedReleaseWindow(item.scheduled_for, now)
    && preparationAlreadyRecorded(item, now)) return false
  return !['completed', 'cancelled'].includes(item.due_status)
}

function calendarNeedsRecalibration(item: SocialContentCalendarItem, now: Date) {
  if (item.authorization_status === 'authorized') return false
  if (item.due_status === 'completed' || item.due_status === 'cancelled') return false
  return calendarMissedReleaseWindow(item.scheduled_for, now)
}

async function collectDueGateCandidates(input: {
  now: Date
  windowStart: Date
  windowEnd: Date
}) {
  const candidates: AuthorizationCandidate[] = []
  const preparationCandidates: SocialContentCalendarItem[] = []
  const recalibrationCandidates: CalendarRecalibrationCandidate[] = []
  const seenItemIds = new Set<string>()
  let scannedCount = 0

  for (let offset = 0; offset < CALENDAR_MAX_SCAN_ROWS; offset += CALENDAR_SCAN_PAGE_SIZE) {
    const { data, error } = await excludeEvidenceRepairCanaries(supabaseAdmin
      .from('social_content_calendar_items')
      .select(`
        *,
        attraction_campaigns (id, name, slug, status, starts_at, ends_at),
        agent_work_items (id, title, status, priority),
        social_content_queue (
          id, updated_at, status, platform, content_format, image_url, target_platforms, post_text, scheduled_for, rag_context,
          social_content_publishes (id, platform, status)
        )
      `), 'calendar')
      .in('authorization_status', ['pending', 'authorized'])
      .gte('scheduled_for', input.windowStart.toISOString())
      .lte('scheduled_for', input.windowEnd.toISOString())
      .order('scheduled_for', { ascending: true })
      .range(offset, offset + CALENDAR_SCAN_PAGE_SIZE - 1)

    if (error) {
      return { error, candidates, preparationCandidates, recalibrationCandidates, scannedCount }
    }

    const rows = (data ?? []) as SocialContentCalendarItem[]
    scannedCount += rows.length

    for (const item of rows) {
      if (seenItemIds.has(item.id)) continue
      seenItemIds.add(item.id)

      if (item.authorization_status === 'pending') {
        // A single-item intake is internal and bound to one reviewed slot.
        if (scopedFacebookCalendar(item)) continue
        if (parseMetadata(item.metadata).instagram_carousel != null || standaloneLinkedInImage(item)) continue
        const window = dueGateWindow(item.scheduled_for, input.now)
        if (window && !pingAlreadySent(item, window)) {
          candidates.push({ item, window })
        } else if (calendarNeedsRecalibration(item, input.now)) {
          recalibrationCandidates.push({ item })
        }
      } else if (needsPublishPreparation(item, input.now)) {
        preparationCandidates.push(item)
      }

      if (
        candidates.length
          + preparationCandidates.length
          + recalibrationCandidates.length
          >= CALENDAR_MAX_CANDIDATES
      ) break
    }

    if (
      candidates.length
        + preparationCandidates.length
        + recalibrationCandidates.length
        >= CALENDAR_MAX_CANDIDATES
      || rows.length < CALENDAR_SCAN_PAGE_SIZE
    ) break
  }

  preparationCandidates.sort((left, right) => (
    preparationPriority(left) - preparationPriority(right)
      || preparationTriggerAt(left) - preparationTriggerAt(right)
      || left.id.localeCompare(right.id)
  ))
  recalibrationCandidates.sort(
    (left, right) => new Date(left.item.scheduled_for).getTime() - new Date(right.item.scheduled_for).getTime(),
  )
  return { error: null, candidates, preparationCandidates, recalibrationCandidates, scannedCount }
}

function recalibrationScopeKey(item: SocialContentCalendarItem) {
  return item.campaign_id ?? `calendar-item:${item.id}`
}

async function loadRecalibrationRows(item: SocialContentCalendarItem): Promise<CalendarRecalibrationRow[]> {
  if (scopedFacebookCalendar(item)) return []
  if (!item.campaign_id) {
    return [{
      id: item.id,
      scheduled_for: item.scheduled_for,
      authorization_status: item.authorization_status,
      due_status: item.due_status,
      metadata: item.metadata,
    }]
  }

  const { data, error } = await supabaseAdmin
    .from('social_content_calendar_items')
    .select('id, channel, scheduled_for, authorization_status, due_status, metadata')
    .eq('campaign_id', item.campaign_id)
    .gte('scheduled_for', item.scheduled_for)
    .order('scheduled_for', { ascending: true })

  if (error) throw error
  return ((data ?? []) as Array<CalendarRecalibrationRow & { channel: string }>).filter(row =>
    !isEvidenceRepairCanaryId(row.id, 'calendar') && !scopedFacebookCalendar(row))
}

async function createRecalibrationWorkItem(input: {
  item: SocialContentCalendarItem
  updates: ReturnType<typeof recalibrateCalendarSequence>
  now: Date
  triggerSource: string
}) {
  const channelLabel = CALENDAR_CHANNEL_LABELS[input.item.channel]
  return createAgentWorkItem({
    title: `Recalibrate ${channelLabel} calendar sequence: ${input.item.title}`,
    objective: [
      `The planned release time elapsed before ${input.item.title} was released.`,
      'Portfolio recalibrated the unreleased campaign-calendar rows forward so the sequence is not anchored to stale past dates.',
      'Review the updated dates and approval gates in Content Intelligence.',
      'Do not publish, upload, schedule externally, or call providers from this work item.',
    ].join(' '),
    priority: 'urgent',
    status: 'queued',
    ownerAgentKey: 'chief-of-staff',
    ownerRuntime: 'codex',
    source: {
      type: 'social_content_calendar_recalibration',
      id: input.item.id,
      label: input.item.title,
    },
    overlapGroup: 'social-content-calendar',
    metadata: {
      goal_id: 'social-content-calendar',
      requires_approval: true,
      calendar_item_id: input.item.id,
      campaign_id: input.item.campaign_id,
      channel: input.item.channel,
      campaign_phase: input.item.campaign_phase,
      prior_scheduled_for: input.item.scheduled_for,
      affected_calendar_item_ids: input.updates.map((update) => update.id),
      affected_count: input.updates.length,
      recalibration_action: 'move_unreleased_calendar_sequence_forward',
      trigger_source: input.triggerSource,
      recalibrated_at: input.now.toISOString(),
      side_effects: CALENDAR_SIDE_EFFECTS,
      external_execution_enabled: false,
    },
    idempotencyKey: `social-content-calendar-recalibration:${recalibrationScopeKey(input.item)}:${input.item.id}`,
  })
}

async function runDueGateSweep(request: NextRequest) {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const body = await bodyOrEmpty(request)
    // Scheduled preparation stays inside Portfolio. Review links are persisted
    // with the packet; external notification is deferred.
    if (new URL(request.url).searchParams.get('mode') === 'review_backlog' || body.mode === 'review_backlog') {
      const campaignId = new URL(request.url).searchParams.get('campaign_id') || body.campaign_id
      const dryRun = isDryRun(request, body)
      const cycleNow = new Date()
      const options = { now: cycleNow, scheduled: true, dryRun, dueOnly: true, preserveSocialContent: true, syncCalendarPreparation: true }
      if (typeof campaignId === 'string' && campaignId) {
        const result = await prepareCampaignReviewBatch(campaignId, options)
        const blockerReceipts = currentBlockerReceipts(result.calendar_receipts ?? [], cycleNow)
        const preparationNotificationResult = await notifyCalendarPreparation(notificationIds(result.rows ?? [], cycleNow, blockerReceipts), {
          dryRun, triggerSource: 'campaign_review_backlog', blockerReceipts,
        })
        return NextResponse.json({ ...result, slack_notification_result: null, preparation_notification_result: preparationNotificationResult })
      }
      const { data: campaigns, error: campaignError } = await supabaseAdmin.from('attraction_campaigns').select('id').eq('status', 'active').limit(51)
      if (campaignError) throw campaignError
      if ((campaigns?.length ?? 0) > 50) return NextResponse.json({ error: 'Review scan exceeds 50 active campaigns; run campaign-scoped sweeps.' }, { status: 409 })
      const results = []
      for (const campaign of campaigns ?? []) results.push(await prepareCampaignReviewBatch(campaign.id, options))
      const blockerReceipts = currentBlockerReceipts(results.flatMap(result => result.calendar_receipts ?? []), cycleNow)
      const preparationNotificationResult = await notifyCalendarPreparation(notificationIds(results.flatMap(result => result.rows ?? []), cycleNow, blockerReceipts), {
        dryRun, triggerSource: 'campaign_review_backlog', blockerReceipts,
      })
      return NextResponse.json({ results, slack_notification_result: null, preparation_notification_result: preparationNotificationResult })
    }
    getSlackAgentSource()
    const dryRun = isDryRun(request, body)
    const now = new Date()
    const windowStart = new Date(now.getTime() - CALENDAR_LOOKBACK_HOURS * 60 * 60 * 1000)
    // Rows are indexed by scheduled_for, so include the largest allowed lead.
    const windowEnd = new Date(now.getTime() + PREPARATION_SCAN_LEAD_DAYS * 86400000 + 24 * 60 * 60 * 1000)

    const {
      error,
      candidates,
      preparationCandidates,
      recalibrationCandidates,
      scannedCount,
    } = await collectDueGateCandidates({ now, windowStart, windowEnd })

    if (error) {
      if (error.code === '42P01' || error.code === 'PGRST205') {
        return NextResponse.json({
          ok: false,
          error: 'Calendar visibility is unavailable.',
          dry_run: dryRun,
          candidate_count: 0,
          scanned_count: scannedCount,
          scan_limited: scannedCount >= CALENDAR_MAX_SCAN_ROWS,
          pinged_count: 0,
          recalibrated_count: 0,
          candidates: [],
          side_effects: CALENDAR_SIDE_EFFECTS,
        }, { status: 503 })
      }
      throw error
    }

    if (dryRun) {
      const slackDryRun = candidates.length + recalibrationCandidates.length > 0 || preparationCandidates.some(item => !isInstagramCarousel(item) && !standaloneLinkedInImage(item)
        && !scopedFacebookCalendar(item))
        ? await runAgentSlackNotificationSweep({
            mode: 'immediate',
            kinds: ['social_calendar_approval_due'],
            goalId: 'social-content-calendar',
            dryRun: true,
            actorLabel: request.method === 'GET' ? 'Calendar due-gate cron dry run' : 'Manual calendar due-gate dry run',
            triggerSource: 'dry_run_social_content_calendar_due_gates',
          }).catch((notificationError) => ({
            error: notificationError instanceof Error ? notificationError.message : 'Slack dry-run sweep failed',
          }))
        : null
      return NextResponse.json({
        ok: true,
        dry_run: true,
        candidate_count: candidates.length + preparationCandidates.length + recalibrationCandidates.length,
        scanned_count: scannedCount,
        scan_limited: scannedCount >= CALENDAR_MAX_SCAN_ROWS,
        pinged_count: 0,
        preparation_count: 0,
        recalibrated_count: 0,
        candidates: [
          ...candidates.map(({ item, window }) => ({
            ...calendarApprovalGateSummary(item),
            id: item.id,
            title: item.title,
            scheduled_for: item.scheduled_for,
            due_gate_window: window,
            gate_type: 'authorization',
            campaign_id: item.campaign_id,
            channel: item.channel,
            campaign_phase: item.campaign_phase,
          })),
          ...preparationCandidates.map((item) => ({
            ...calendarApprovalGateSummary(item),
            id: item.id,
            title: item.title,
            scheduled_for: item.scheduled_for,
            preparation_deadline: preparationDeadline(item),
            gate_type: 'publish_preparation',
            social_content_id: item.social_content_queue?.id ?? item.social_content_id,
            campaign_id: item.campaign_id,
            channel: item.channel,
            campaign_phase: item.campaign_phase,
          })),
          ...recalibrationCandidates.map(({ item }) => ({
            ...calendarApprovalGateSummary(item),
            id: item.id,
            title: item.title,
            scheduled_for: item.scheduled_for,
            gate_type: 'calendar_recalibration',
            campaign_id: item.campaign_id,
            channel: item.channel,
            campaign_phase: item.campaign_phase,
          })),
        ],
        slack_notification_result: slackDryRun,
        side_effects: CALENDAR_SIDE_EFFECTS,
      })
    }

    const pinged: Array<{ calendar_item_id: string; work_item_id: string; window: '24h' | '2h' }> = []
    const prepared: Array<{ calendar_item_id: string; social_content_id: string | null; work_item_id: string; review_path: string; content_version: string; source_expires_at: string | null }> = []
    const preparationBlocked: Array<{ calendar_item_id: string; blocker: string; recovery_action: string }> = []
    const draftReviewItems: Array<{ calendar_item_id: string; content_version: string }> = []
    const blockerReceipts = new Map<string, BlockerReceipt>()
    const recalibrated: Array<{
      anchor_calendar_item_id: string
      work_item_id: string
      affected_count: number
      updates: Array<{ calendar_item_id: string; prior_scheduled_for: string; scheduled_for: string }>
    }> = []
    const dueGatePingUpdates: DueGatePingUpdate[] = []
    const recalibratedScopes = new Set<string>()
    const triggerSource = request.method === 'GET'
      ? 'vercel_cron_social_content_calendar_due_gates'
      : 'manual_social_content_calendar_due_gates'

    for (const { item, window } of candidates) {
      const scheduleKey = calendarDueGateScheduleKey(item)
      const gate = calendarApprovalGateSummary(item)
      const idempotencyKey = `social-content-calendar-due:${item.id}:${gate.kind}:${item.social_content_queue?.id ?? item.social_content_id ?? 'unlinked'}`
      const workItem = await createAgentWorkItem({
        title: `Authorize content calendar item: ${item.title}`,
        objective: [
          `Review the ${window} ${gate.label.toLowerCase()} gate for ${item.channel.replace(/_/g, ' ')} content.`,
          gate.action,
          `Owner: ${gate.owner}.`,
          gate.detail,
          'Do not publish, upload, schedule externally, or call media providers from this gate.',
        ].join(' '),
        priority: window === '2h' ? 'urgent' : 'high',
        status: 'queued',
        ownerAgentKey: 'chief-of-staff',
        ownerRuntime: 'codex',
        source: {
          type: 'social_content_calendar_due_gate',
          id: item.id,
          label: item.title,
        },
        overlapGroup: 'social-content-calendar',
        metadata: {
          goal_id: 'social-content-calendar',
          requires_approval: true,
          calendar_item_id: item.id,
          campaign_id: item.campaign_id,
          agent_work_item_id: item.agent_work_item_id,
          social_content_id: item.social_content_id,
          channel: item.channel,
          campaign_phase: item.campaign_phase,
          scheduled_for: item.scheduled_for,
          due_gate_window: window,
          blocker_kind: gate.kind,
          blocker_label: gate.label,
          blocker_owner: gate.owner,
          blocker_detail: gate.detail,
          approval_action: gate.action,
          social_content_deep_link: item.social_content_queue?.id || item.social_content_id
            ? `/admin/social-content/${item.social_content_queue?.id ?? item.social_content_id}?step=${gate.deepLinkStep}`
            : `/admin/agents/content-intelligence?section=calendar&calendar_item=${item.id}`,
          rejection_action: 'return_to_shaka_or_research_revision',
          side_effects: {
            ...CALENDAR_SIDE_EFFECTS,
            social_draft_handoff_only: true,
          },
        },
        idempotencyKey,
      })

      const dueStatus = deriveDueStatus(item.scheduled_for, now)
      dueGatePingUpdates.push({
        item,
        window,
        workItemId: workItem.id,
        scheduleKey,
        dueStatus,
      })
      pinged.push({ calendar_item_id: item.id, work_item_id: workItem.id, window })
    }

    for (const item of preparationCandidates) {
      const metadata = parseMetadata(item.metadata)
      const previousPreparation = parseMetadata(metadata.publish_preparation)
      const socialContentId = item.social_content_queue?.id ?? item.social_content_id
      if (standaloneLinkedInImage(item)) {
        const result = await prepareStandaloneLinkedInImage(supabaseAdmin, item, now)
        if (result?.state === 'blocked') {
          preparationBlocked.push({ calendar_item_id: item.id, blocker: result.blocker, recovery_action: result.href })
        } else if (result?.state === 'ready') {
          prepared.push({ calendar_item_id: item.id, social_content_id: result.social_content_id, work_item_id: result.work_item_id,
            review_path: result.href, content_version: result.content_version, source_expires_at: result.source_expires_at })
        }
        continue
      }
      if (!item.campaign_id) {
        const evidenceVersion = `missing-campaign:${item.id}:${item.scheduled_for}`
        const attempt = preparationAttempt({ previous: previousPreparation, evidenceVersion, ready: false })
        if (!attempt.shouldCheck) continue
        const blocker = 'Campaign link observed: none; required: one active campaign. Link this calendar item to an active campaign before automatic preparation.'
        const recoveryAction = `/admin/agents/content-intelligence?section=calendar&calendar_item=${encodeURIComponent(item.id)}#content-calendar-gate`
        const updateResult = await supabaseAdmin
          .from('social_content_calendar_items')
          .update({
            metadata: {
              ...metadata,
              publish_preparation: {
                status: 'blocked',
                blocked_at: now.toISOString(),
                trigger_at: new Date(preparationTriggerAt(item)).toISOString(),
                blocker,
                recovery_action: recoveryAction,
                evidence_version: evidenceVersion,
                retry_count: attempt.retryCount,
                rechecks_per_evidence_version: 1,
                next_recheck_condition: 'evidence_version_change',
                owner: 'chief-of-staff',
                scheduled_for: item.scheduled_for,
                preparation_deadline: preparationDeadline(item),
              },
              external_execution_enabled: false,
            },
          })
          .eq('id', item.id)
        assertSupabaseWriteSucceeded(updateResult, `Record publish preparation blocker for ${item.id}`)
        preparationBlocked.push({ calendar_item_id: item.id, blocker, recovery_action: recoveryAction })
        blockerReceipts.set(item.id, { blockedAt: now.toISOString(), evidenceVersion })
        continue
      }

      if (isInstagramCarousel(item)) {
        // Let the same version-checked write own both scheduled and hourly
        // preparation. Never replay the earlier scan's metadata over a new slot.
        const result = await prepareCampaignReviewBatch(item.campaign_id, {
          now, calendarItemIds: [item.id], dueOnly: true, preserveSocialContent: true, syncCalendarPreparation: true,
        })
        draftReviewItems.push(...result.draft_review_items)
        const receipt = result.calendar_receipts.find(r => r.calendar_item_id === item.id)
        const row = result.rows.find(r => r.id === item.id)
        if (!receipt || !row || receipt.evidence_version !== row.lineage) continue
        if (receipt.state === 'blocked') {
          const blocked = result.blocked_items.find(r => r.calendar_item_id === item.id)
          preparationBlocked.push({ calendar_item_id: row.id, blocker: blocked?.reason || row.reason, recovery_action: blocked?.recovery_action || row.href })
        } else if (row.state === 'ready' && row.work_item_id && row.social_content_id && row.content_version) {
          prepared.push({ calendar_item_id: row.id, social_content_id: row.social_content_id, work_item_id: row.work_item_id,
            review_path: row.href, content_version: row.content_version, source_expires_at: row.source_expires_at })
        }
        continue
      }
      const before = await getCampaignReviewBacklog(item.campaign_id, now)
      const current = before.rows.find(row => row.id === item.id)
      if (current?.state === 'ready' && preparationAlreadyRecorded(item, now)
        && current.lineage === previousPreparation.source_lineage && current.content_version === previousPreparation.content_version) continue
      const evidenceVersion = current?.lineage ?? `missing:${item.id}`
      const attempt = preparationAttempt({ previous: previousPreparation, evidenceVersion, ready: current?.state === 'ready' })
      if (!attempt.shouldCheck && previousPreparation.status === 'blocked' && current?.state !== 'ready') continue
      const result = current?.state === 'ready' || !attempt.shouldCheck
        ? null
        : await prepareCampaignReviewBatch(item.campaign_id, {
            now,
            calendarItemIds: [item.id],
            dueOnly: true,
            preserveSocialContent: true,
          })
      const completed = result?.prepared_items?.find(row => row.calendar_item_id === item.id)
        ?? (current?.state === 'ready' && current.content_version && current.work_item_id
          ? { calendar_item_id: item.id, work_item_id: current.work_item_id, review_path: `/admin/social-content/${encodeURIComponent(socialContentId ?? '')}?step=copy`, content_version: current.content_version, lineage: current.lineage, source_expires_at: current.source_expires_at }
          : undefined)
      const projected = result?.rows.find(row => row.id === item.id) ?? current
      const blocked = result?.blocked_items?.find(row => row.calendar_item_id === item.id)
      if (!completed) {
        const blocker = blocked?.reason
          || projected?.reason
          || 'Automatic preparation returned no eligible packet. Verify the calendar linkage, due trigger, practitioner quality marker, and required receipts in the linked Social Content copy gate.'
        const recoveryAction = blocked?.recovery_action
          || projected?.href
          || (socialContentId
            ? `/admin/social-content/${encodeURIComponent(socialContentId)}?step=copy`
            : `/admin/agents/content-intelligence?section=calendar&calendar_item=${encodeURIComponent(item.id)}#content-calendar-gate`)
        const updateResult = await supabaseAdmin
          .from('social_content_calendar_items')
          .update({
            due_status: deriveDueStatus(item.scheduled_for, now),
            metadata: {
              ...metadata,
              publish_preparation: {
                status: 'blocked',
                blocked_at: now.toISOString(),
                trigger_at: new Date(preparationTriggerAt(item)).toISOString(),
                blocker,
                recovery_action: recoveryAction,
                source_lineage: projected?.lineage ?? null,
                evidence_version: evidenceVersion,
                retry_count: attempt.retryCount,
                rechecks_per_evidence_version: 1,
                next_recheck_condition: 'evidence_version_change',
                owner: 'chief-of-staff',
                scheduled_for: item.scheduled_for,
                preparation_deadline: preparationDeadline(item),
              },
              external_execution_enabled: false,
            },
          })
          .eq('id', item.id)
        assertSupabaseWriteSucceeded(updateResult, `Record publish preparation blocker for ${item.id}`)
        preparationBlocked.push({ calendar_item_id: item.id, blocker, recovery_action: recoveryAction })
        blockerReceipts.set(item.id, { blockedAt: now.toISOString(), evidenceVersion })
        continue
      }

      const updateResult = await supabaseAdmin
        .from('social_content_calendar_items')
        .update({
          due_status: deriveDueStatus(item.scheduled_for, now),
          metadata: {
            ...metadata,
            publish_preparation: {
              status: 'ready',
              prepared_at: now.toISOString(),
              trigger_at: new Date(preparationTriggerAt(item)).toISOString(),
              work_item_id: completed.work_item_id,
              social_content_id: socialContentId,
              action: 'review_receipt_backed_social_content_package',
              review_path: completed.review_path,
              content_version: completed.content_version,
              source_lineage: completed.lineage,
              source_expires_at: completed.source_expires_at,
              source_freshness_status: 'fresh',
              evidence_version: completed.lineage,
              retry_count: attempt.retryCount,
              scheduled_for: item.scheduled_for,
              preparation_deadline: preparationDeadline(item),
              notification_key: `social-calendar-review-ready:${item.id}:${completed.content_version}`,
            },
            external_execution_enabled: false,
          },
        })
        .eq('id', item.id)
      assertSupabaseWriteSucceeded(updateResult, `Record publish preparation for ${item.id}`)

      prepared.push({
        calendar_item_id: item.id,
        social_content_id: socialContentId,
        work_item_id: completed.work_item_id,
        review_path: completed.review_path,
        content_version: completed.content_version,
        source_expires_at: completed.source_expires_at ?? null,
      })
    }

    for (const { item } of recalibrationCandidates) {
      const scopeKey = recalibrationScopeKey(item)
      if (recalibratedScopes.has(scopeKey)) continue
      recalibratedScopes.add(scopeKey)

      const rows = await loadRecalibrationRows(item)
      const updates = recalibrateCalendarSequence({
        rows,
        anchorItemId: item.id,
        now,
        actor: triggerSource,
      })
      if (!updates.length) continue

      const workItem = await createRecalibrationWorkItem({
        item,
        updates,
        now,
        triggerSource,
      })

      for (const update of updates) {
        const updateResult = await supabaseAdmin
          .from('social_content_calendar_items')
          .update({
            scheduled_for: update.scheduled_for,
            authorization_due_at: update.authorization_due_at,
            due_status: update.due_status,
            metadata: {
              ...update.metadata,
              calendar_recalibration: {
                ...parseMetadata(update.metadata.calendar_recalibration),
                work_item_id: workItem.id,
              },
            },
          })
          .eq('id', update.id)
        assertSupabaseWriteSucceeded(updateResult, `Recalibrate calendar item ${update.id}`)
      }

      recalibrated.push({
        anchor_calendar_item_id: item.id,
        work_item_id: workItem.id,
        affected_count: updates.length,
        updates: updates.map((update) => ({
          calendar_item_id: update.id,
          prior_scheduled_for: update.prior_scheduled_for,
          scheduled_for: update.scheduled_for,
        })),
      })
    }

    const preparationNotificationResult = await notifyCalendarPreparation(preparationCandidates
      .filter(item => !isInstagramCarousel(item) && !standaloneLinkedInImage(item)
        && !scopedFacebookCalendar(item)
        && (parseMetadata(parseMetadata(item.metadata).publish_preparation).status !== 'blocked'
        || blockerReceipts.has(item.id))).map(item => item.id), {
      dryRun: false, triggerSource: `${triggerSource}_preparation`, blockerReceipts,
    })

    // Slack selects eligible rows from the calendar table. Persisting due_gate_pings
    // before this sweep makes the same row look already notified and suppresses
    // the alert that the work item was created for.
    const slackSweeps = []
    if (pinged.length + recalibrated.length > 0) {
      slackSweeps.push(await runAgentSlackNotificationSweep({
          mode: 'immediate',
          kinds: ['social_calendar_approval_due'],
          goalId: 'social-content-calendar',
          calendarItemIds: [...new Set([...pinged.map((row) => row.calendar_item_id), ...recalibrated.flatMap((row) => row.updates.map((update) => update.calendar_item_id))])],
          actorLabel: request.method === 'GET' ? 'Calendar due-gate cron' : 'Manual calendar due-gate sweep',
          triggerSource,
        }).catch((notificationError) => ({
          error: notificationError instanceof Error ? notificationError.message : 'Slack sweep failed',
        })))
    }
    const slackResult = slackSweeps.length ? {
      results: slackSweeps.flatMap(sweep => 'results' in sweep ? sweep.results : []),
      errors: slackSweeps.flatMap(sweep => 'error' in sweep ? [sweep.error] : []),
    } : null

    const receipts = slackResult && 'results' in slackResult ? slackResult.results.filter((result) =>
      (result.sent || result.deduped) && result.slackChannel && result.slackMessageTs,
    ) : []
    const deliveredIds = new Set(receipts.flatMap((result) => result.deliveredCalendarItemIds ?? []))
    for (const update of dueGatePingUpdates.filter((update) => deliveredIds.has(update.item.id))) {
      const receipt = receipts.find((result) => result.deliveredCalendarItemIds?.includes(update.item.id))!

      const metadata = parseMetadata(update.item.metadata)
      const dueGatePings = parseMetadata(metadata.due_gate_pings)
      const updateResult = await supabaseAdmin
        .from('social_content_calendar_items')
        .update({
          due_status: update.dueStatus,
          last_pinged_at: now.toISOString(),
          metadata: {
            ...metadata,
            due_gate_pings: {
              ...dueGatePings,
              [update.window]: {
                pinged_at: now.toISOString(),
                slack_channel: receipt.slackChannel,
                slack_message_ts: receipt.slackMessageTs,
                work_item_id: update.workItemId,
                schedule_key: update.scheduleKey,
                scheduled_for: update.item.scheduled_for,
                authorization_due_at: update.item.authorization_due_at ?? null,
                due_status: update.dueStatus,
              },
            },
            external_execution_enabled: false,
          },
        })
        .eq('id', update.item.id)
      assertSupabaseWriteSucceeded(updateResult, `Record due-gate ping for ${update.item.id}`)
    }

    return NextResponse.json({
      ok: true,
      dry_run: false,
      candidate_count: candidates.length + preparationCandidates.length + recalibrationCandidates.length,
      scanned_count: scannedCount,
      scan_limited: scannedCount >= CALENDAR_MAX_SCAN_ROWS,
      pinged_count: pinged.filter((row) => deliveredIds.has(row.calendar_item_id)).length,
      work_item_count: pinged.length,
      notification_incomplete: pinged.some((row) => !deliveredIds.has(row.calendar_item_id))
        || preparationNotificationResult.incomplete_count > 0,
      preparation_count: prepared.length,
      draft_review_items: draftReviewItems,
      preparation_blocked_count: preparationBlocked.length,
      recalibrated_count: recalibrated.length,
      pinged: pinged.filter((row) => deliveredIds.has(row.calendar_item_id)),
      prepared,
      preparation_blocked: preparationBlocked,
      recalibrated,
      slack_notification_result: slackResult,
      preparation_notification_result: preparationNotificationResult,
      side_effects: {
        ...CALENDAR_SIDE_EFFECTS,
        internal_work_items_created: pinged.length + recalibrated.length,
        internal_calendar_recalibration: recalibrated.reduce((sum, item) => sum + item.affected_count, 0),
        slack_notification_requested: pinged.length + recalibrated.length > 0
          || preparationNotificationResult.requested_count > 0,
      },
    })
  } catch (error) {
    console.error('[social-content-calendar-due-gates] failed:', error)
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Calendar due-gate sweep failed' },
      { status: 500 },
    )
  }
}

export async function GET(request: NextRequest) {
  return runDueGateSweep(request)
}

export async function POST(request: NextRequest) {
  return runDueGateSweep(request)
}
