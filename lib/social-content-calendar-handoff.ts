import { z } from 'zod'
import { assertCalendarBudget } from '../scripts/social-calendar-budget'
import { stagingTarget } from './social-calendar-production'
import { fingerprint, timestamp } from './social-calendar-five-reviews'
import { brainCitation, BRAIN_REQUIRED, currentBrainReceipts } from './social-open-brain'
import { createAgentWorkItem } from '@/lib/agent-work-items'
import { supabaseAdmin } from '@/lib/supabase'
import {
  CALENDAR_CHANNEL_LABELS,
  CALENDAR_SIDE_EFFECTS,
  parseMetadata,
  type SocialContentCalendarItem,
} from '@/lib/social-content-calendar'
import {
  buildPlatformOrchestrationPlan,
  type PlatformOrchestrationPlan,
} from '@/lib/social-platform-orchestration'
import type { ContentFormat, SocialPlatform } from '@/lib/social-content'
import { buildPractitionerContentQualityScaffold } from '@/lib/social-practitioner-content'
import { carouselFields, reviewedCalendarFields, verifiedCarouselPackage } from '@/lib/agentified-instagram-carousel'
import { loadFacebookResearchEvidence, verifyFacebookEvidence } from '@/lib/social-facebook-evidence'

type CalendarActionAuth = {
  user: {
    id: string
  }
}

type HandoffResult = {
  calendarItem: SocialContentCalendarItem
  socialContentId: string | null
  handoffWorkItemId: string | null
  handoffKind:
    | 'linkedin_social_content_draft'
    | 'youtube_social_content_draft'
    | 'instagram_social_content_draft'
    | 'facebook_social_content_draft'
    | 'x_social_content_draft'
    | 'channel_planning_handoff'
  alreadyAuthorized?: boolean
  production?: { status: string; blocker?: string; run_id?: string; content_updated_at?: unknown }
}

function calendarSelect() {
  return `
    *,
    attraction_campaigns (id, name, slug, status, starts_at, ends_at),
    agent_work_items (id, title, status, priority),
    social_content_queue (id, status, post_text, scheduled_for)
  `
}

function cleanText(value: unknown) {
  return typeof value === 'string' ? value.trim() : ''
}

function contentFormatForCalendarItem(item: SocialContentCalendarItem): ContentFormat {
  const metadata = parseMetadata(item.metadata)
  const binding = parseMetadata(metadata.visual_asset_binding)
  if (!Object.prototype.hasOwnProperty.call(binding, 'kind')) return 'single_image'
  if (binding.kind === 'single_image' || binding.kind === 'carousel') return binding.kind
  if (binding.kind === 'text_only' && item.channel === 'x' && binding.primary_asset == null) return 'text_only'
  throw new Error('Calendar visual asset binding has an unsupported format or asset for this channel')
}

function campaignName(item: SocialContentCalendarItem) {
  return item.attraction_campaigns?.name ?? 'Unassigned campaign'
}

function calendarPlatformTargets(item: SocialContentCalendarItem): SocialPlatform[] {
  switch (item.channel) {
    case 'linkedin':
      return ['linkedin']
    case 'youtube':
    case 'youtube_shorts':
      return ['youtube']
    case 'instagram':
    case 'instagram_reels':
      return ['instagram']
    case 'facebook':
      return ['facebook']
    case 'tiktok':
      return ['tiktok']
    case 'x':
      return ['x']
    case 'thumbnail':
      return []
    default:
      return ['linkedin']
  }
}

function platformOrchestrationForCalendarItem(item: SocialContentCalendarItem): PlatformOrchestrationPlan {
  const targetPlatforms = calendarPlatformTargets(item)
  if (targetPlatforms.length === 0) {
    return {
      platforms: [],
      anyAutomaticSubmissionAvailable: false,
      allAutomaticSubmissionComplete: false,
      sideEffectsUntilFinalGate: {
        providerGeneration: false,
        upload: false,
        externalSchedule: false,
        publish: false,
        externalPost: false,
      },
    }
  }

  return buildPlatformOrchestrationPlan({
    targetPlatforms,
    copyApproved: true,
    productionReady: false,
    redactionReady: true,
    draftHandoffReady: Boolean(item.social_content_id),
    finalSubmissionGateReady: false,
  })
}

function supportsSocialContentDraft(item: SocialContentCalendarItem) {
  return item.channel === 'linkedin'
    || item.channel === 'youtube'
    || item.channel === 'youtube_shorts'
    || item.channel === 'instagram'
    || item.channel === 'instagram_reels'
    || item.channel === 'facebook'
    || item.channel === 'x'
}

function socialPlatformForCalendarItem(item: SocialContentCalendarItem): SocialPlatform | null {
  if (item.channel === 'linkedin') return 'linkedin'
  if (item.channel === 'youtube' || item.channel === 'youtube_shorts') return 'youtube'
  if (item.channel === 'instagram' || item.channel === 'instagram_reels') return 'instagram'
  if (item.channel === 'facebook') return 'facebook'
  if (item.channel === 'x') return 'x'
  return null
}

function handoffKindFor(item: SocialContentCalendarItem, socialContentId: string | null): HandoffResult['handoffKind'] {
  if (!socialContentId) return 'channel_planning_handoff'
  if (item.channel === 'youtube' || item.channel === 'youtube_shorts') return 'youtube_social_content_draft'
  if (item.channel === 'instagram' || item.channel === 'instagram_reels') return 'instagram_social_content_draft'
  if (item.channel === 'facebook') return 'facebook_social_content_draft'
  if (item.channel === 'x') return 'x_social_content_draft'
  if (item.channel === 'linkedin') return 'linkedin_social_content_draft'
  return 'channel_planning_handoff'
}

function publishGateFor(item: SocialContentCalendarItem) {
  if (item.channel === 'x') return 'platform_review_gated'
  return item.channel === 'linkedin' ? 'draft_only' : 'platform_review_gated'
}

function compactLine(value: unknown) {
  return cleanText(value).replace(/\s+/g, ' ')
}

function truncateText(value: string, maxLength: number) {
  return value.length <= maxLength ? value : `${value.slice(0, Math.max(0, maxLength - 1)).trimEnd()}...`
}

function buildYouTubeTitle(item: SocialContentCalendarItem) {
  const prefix = item.channel === 'youtube_shorts' ? 'Short: ' : ''
  return truncateText(`${prefix}${compactLine(item.title) || 'Untitled YouTube draft'}`, 100)
}

function buildYouTubeDescription(item: SocialContentCalendarItem) {
  const plannedAngle = compactLine(item.planned_angle)
  return [
    compactLine(item.title),
    plannedAngle ? `Planned angle: ${plannedAngle}` : null,
    `Campaign phase: ${item.campaign_phase}`,
    `Source campaign: ${campaignName(item)}`,
    'Prepared from the Portfolio campaign calendar. Final video, thumbnail, privacy, and platform submission approvals remain required before upload.',
  ].filter(Boolean).join('\n\n')
}

function buildDraftSeed(item: SocialContentCalendarItem) {
  const plannedAngle = cleanText(item.planned_angle)
  return [
    `Calendar draft seed: ${item.title}`,
    plannedAngle ? `Planned angle: ${plannedAngle}` : null,
    `Campaign phase: ${item.campaign_phase}`,
    'This is an internal draft seed. Shaka/content agents should turn it into reviewed channel copy before any publish approval.',
  ].filter(Boolean).join('\n\n')
}

function buildDraftRagContext(item: SocialContentCalendarItem, auth: CalendarActionAuth) {
  const metadata = parseMetadata(item.metadata)
  const targetPlatforms = calendarPlatformTargets(item)
  const isYouTubeDraft = item.channel === 'youtube' || item.channel === 'youtube_shorts'
  const youtubeRelease = isYouTubeDraft
    ? {
        release_type: item.channel === 'youtube_shorts' ? 'short' : 'video',
        source_calendar_channel: item.channel,
        intended_visibility: 'private',
        thumbnail_ready: false,
        final_video_status: 'not_started',
        target_platforms: targetPlatforms,
      }
    : null
  const practitionerQuality = buildPractitionerContentQualityScaffold({
    channel: item.channel,
    title: item.title,
    plannedAngle: item.planned_angle,
  })

  return {
    source: 'social_content_calendar_authorization',
    source_type: 'social_content_calendar_item',
    calendar_item_id: item.id,
    campaign_id: item.campaign_id,
    campaign_name: campaignName(item),
    campaign_phase: item.campaign_phase,
    channel: item.channel,
    planned_angle: item.planned_angle,
    scheduled_for: item.scheduled_for,
    authorization_status: 'authorized',
    authorized_at: new Date().toISOString(),
    authorized_by: auth.user.id,
    publish_gate: publishGateFor(item),
    external_execution_enabled: false,
    approval_boundary: isYouTubeDraft
      ? 'Internal YouTube review draft only. This does not upload, schedule externally, publish, call media providers, or create public content. Final video, thumbnail, privacy, and platform submission approvals remain required.'
      : 'Internal draft handoff only. This does not publish, schedule externally, upload, call media providers, or create public content.',
    platform_submission_orchestration: platformOrchestrationForCalendarItem(item),
    ...(youtubeRelease ? { youtube_release: youtubeRelease } : {}),
    linked_agent_work_item_id: item.agent_work_item_id,
    calendar_metadata: item.channel === 'facebook'
      ? { open_brain_receipt_id: metadata.open_brain_receipt_id,
          facebook_evidence: metadata.facebook_evidence }
      : metadata,
    ...(item.channel === 'facebook' && { facebook_evidence_seed_version: parseMetadata(metadata.facebook_evidence).queue_seed_version }),
    practitioner_content_quality: practitionerQuality.practitioner_content_quality,
    content_calibration: {
      ...parseMetadata(metadata.content_calibration),
      ...practitionerQuality.content_calibration,
    },
  }
}

async function readCalendarItem(id: string): Promise<SocialContentCalendarItem> {
  const { data, error } = await supabaseAdmin
    .from('social_content_calendar_items')
    .select(calendarSelect())
    .eq('id', id)
    .single()

  if (error || !data) {
    throw new Error(error?.message ?? 'Calendar item not found')
  }

  return data as SocialContentCalendarItem
}

async function findExistingSocialContentDraft(calendarItemId: string) {
  const { data, error } = await supabaseAdmin
    .from('social_content_queue')
    .select('id')
    .contains('rag_context', {
      source: 'social_content_calendar_authorization',
      calendar_item_id: calendarItemId,
    })
    .maybeSingle()

  if (error) throw new Error(`Failed to check existing Social Content draft: ${error.message}`)
  return typeof data?.id === 'string' ? data.id : null
}

async function createSocialContentDraftForCalendarItem(item: SocialContentCalendarItem, auth: CalendarActionAuth, research?: Record<string, any>) {
  const platform = socialPlatformForCalendarItem(item)
  if (!platform) return item.social_content_id

  const existingId = item.social_content_id ?? (await findExistingSocialContentDraft(item.id))
  const metadata = parseMetadata(item.metadata)
  const pack = verifiedCarouselPackage(metadata.instagram_carousel)
  if (metadata.instagram_carousel != null && (!pack || existingId || item.channel !== 'instagram'
      || item.authorization_status !== 'pending' || item.due_status !== 'planned'
      || item.campaign_id !== pack.binding.campaign_id || Date.parse(item.scheduled_for) <= Date.now())) {
    throw new Error('Recheck the current approved carousel, calendar and duplicate history before authorizing.')
  }
  if (item.channel === 'facebook' && existingId) {
    throw Error('Reconcile the existing Facebook draft before a new authorization.')
  }
  if (existingId) return existingId

  const contentFormat = contentFormatForCalendarItem(item)
  const ragContext = buildDraftRagContext(item, auth)
  let fields = {}
  if (pack) {
    const { data, error } = await supabaseAdmin.rpc('check_agentified_instagram_carousel', {
      p_package: pack, p_calendar_id: item.id, p_content_id: null,
    })
    if (error || data !== true) throw new Error('Refresh the approved carousel source, owned assets and calendar binding.')
    const pattern = research?.pattern_packet
    if (!pattern?.practitioner_content_quality || !pattern.hormozi_framework || !pattern.content_calibration) {
      throw new Error('Complete practitioner, framework and calibration evidence before authorizing the carousel.')
    }
    fields = {
      ...carouselFields(pack), hashtags: [], hormozi_framework: pattern.hormozi_framework,
      rag_context: { ...ragContext, platform_submission_gate: { status: 'pending' },
        practitioner_content_quality: pattern.practitioner_content_quality, content_calibration: pattern.content_calibration },
    }
  }
  const isYouTubeDraft = platform === 'youtube'
  const { data, error } = await supabaseAdmin
    .from('social_content_queue')
    .insert({
      platform,
      status: 'draft',
      post_text: buildDraftSeed(item),
      cta_text: null,
      cta_url: null,
      hashtags: ['#AIProduct', '#ProductManagement', '#AmaduTownAdvisory'],
      youtube_title: isYouTubeDraft ? buildYouTubeTitle(item) : null,
      youtube_description: isYouTubeDraft ? buildYouTubeDescription(item) : null,
      image_prompt: null,
      framework_visual_type: null,
      topic_extracted: {
        topic: item.title,
        angle: item.planned_angle ?? item.title,
        key_insight: isYouTubeDraft
          ? 'Calendar-authorized YouTube draft requires video, thumbnail, privacy, and platform submission review.'
          : 'Calendar-authorized Shaka insight requires governed copy production.',
        personal_tie_in: 'Queued from a campaign-aware Content Intelligence calendar gate.',
        framework_visual: isYouTubeDraft ? 'timeline' : 'architecture',
      },
      hormozi_framework: {
        framework_type: 'campaign_calendar_handoff',
        hook_type: 'triggering_event',
        proof_pattern: 'Shaka insight plus approved research evidence',
        cta_pattern: 'human-reviewed channel CTA',
      },
      rag_context: ragContext,
      admin_notes: [
        'Created by Content Intelligence calendar authorization.',
        isYouTubeDraft
          ? 'YouTube review draft only. Final video, thumbnail, privacy, platform submission, upload, and publishing remain separately approval-gated.'
          : 'Draft handoff only. Publishing, external scheduling, media generation, uploads, and provider sends remain separately approval-gated.',
        `Calendar item: ${item.id}`,
        `Campaign: ${campaignName(item)}`,
        `Scheduled intent: ${item.scheduled_for}`,
      ].join('\n'),
      target_platforms: [platform],
      video_generation_method: 'none',
      content_format: contentFormat,
      content_pillar: 'technology_as_equalizer',
      companion_post_text: null,
      scheduled_for: null,
      ...fields,
    })
    .select('id')
    .single()

  if (error || !data?.id) {
    throw new Error(error?.message ?? 'Failed to create Social Content draft')
  }

  return String(data.id)
}

async function createDraftHandoffWorkItem(input: {
  item: SocialContentCalendarItem
  socialContentId: string | null
  auth: CalendarActionAuth
  research?: Record<string, any>
  citation?: ReturnType<typeof brainCitation>
}) {
  const { item, socialContentId, auth, research } = input
  const channelLabel = CALENDAR_CHANNEL_LABELS[item.channel]
  const hasSocialContentDraft = supportsSocialContentDraft(item) && Boolean(socialContentId)

  return createAgentWorkItem({
    title: `Prepare ${channelLabel} draft handoff: ${item.title}`,
    objective: [
      `Use the authorized calendar item to prepare the ${channelLabel} draft handoff.`,
      item.planned_angle ? `Planned angle: ${item.planned_angle}` : null,
      'Build an anonymized practitioner evidence packet, pass the specificity and privacy gate, and tag the existing content_calibration record for later engagement comparison.',
      'Create the finished visual through the deterministic AmaduTown HTML/SVG candidate system. Model assistance may provide receipt-backed art direction or critique, but it must not render lettering.',
      hasSocialContentDraft && socialContentId
        ? `Continue in the Social Content draft at /admin/social-content/${socialContentId}.`
        : 'Prepare planning/export-readiness inputs only; this channel does not have an approved publishing integration in V1.',
      'Do not publish, schedule externally, upload, call media providers, or create public content from this gate.',
    ].filter(Boolean).join(' '),
    priority: 'high',
    status: 'queued',
    ownerAgentKey: 'content-repurposing',
    ownerRuntime: 'codex',
    source: {
      type: 'social_content_calendar_authorization',
      id: item.id,
      label: item.title,
    },
    overlapGroup: 'social-content-calendar',
    metadata: {
      source: 'social_content_calendar_authorization',
      ...(research && {
        research_packet_ids: [research.id],
        insight: {
          title: item.title, triggering_event: item.title, content_angle: item.planned_angle || item.title,
          suggested_hook: item.title, source_type: 'social_content_calendar_authorization',
          source_ids: [item.id, item.campaign_id], approved_research_patterns: [{
            packet_id: research.id, platform: research.platform, source_url: research.source_url, pattern_status: research.pattern_status,
            privacy_notes: research.privacy_notes,
            ...(item.channel !== 'facebook' && { pattern_packet: research.pattern_packet }),
            outlier_score: research.outlier_score,
            title: research.title, creator_name: research.creator_name, creator_handle: research.creator_handle, retrieved_at: research.retrieved_at,
          }],
        },
      }),
      ...(input.citation && { source_receipts: [input.citation] }),
      calendar_item_id: item.id,
      campaign_id: item.campaign_id,
      campaign_name: campaignName(item),
      agent_work_item_id: item.agent_work_item_id,
      social_content_id: socialContentId,
      channel: item.channel,
      campaign_phase: item.campaign_phase,
      scheduled_for: item.scheduled_for,
      authorized_by: auth.user.id,
      authorized_at: new Date().toISOString(),
      draft_handoff_only: true,
      external_execution_enabled: false,
      approval_boundary: 'internal_platform_draft_handoff_only',
      platform_submission_orchestration: platformOrchestrationForCalendarItem(item),
      side_effects: {
        ...CALENDAR_SIDE_EFFECTS,
        social_content_draft_created: Boolean(socialContentId),
      },
    },
    idempotencyKey: `social-content-calendar-draft-handoff:${item.id}`,
  })
}

export async function authorizeCalendarDraftHandoff(
  id: string,
  auth: CalendarActionAuth,
): Promise<HandoffResult> {
  const coordinated = process.env.SOCIAL_CALENDAR_COORDINATION === 'staging'
    && process.env.SOCIAL_CALENDAR_TARGET_ID === id
  const receiptId = process.env.SOCIAL_CALENDAR_RECEIPT_ID || ''
  if (coordinated && (!stagingTarget(id, receiptId) || process.env.SOCIAL_AGENT_SIGNING_KEY_FILE
    || !z.uuid().safeParse(auth.user.id).success)) throw Error('Check the isolated staging host, operator, project and receipt before authorization.')
  const item = await readCalendarItem(id)
  const metadata = parseMetadata(item.metadata)
  const existingPlatformDraftHandoff = parseMetadata(metadata.platform_draft_handoff)
  const existingSocialContentId = item.social_content_id
    ?? (typeof existingPlatformDraftHandoff.social_content_id === 'string'
      ? existingPlatformDraftHandoff.social_content_id
      : null)

  if (item.authorization_status === 'authorized') {
    return {
      calendarItem: item,
      socialContentId: existingSocialContentId,
      handoffWorkItemId: typeof existingPlatformDraftHandoff.work_item_id === 'string'
        ? existingPlatformDraftHandoff.work_item_id
        : null,
      handoffKind: handoffKindFor(item, existingSocialContentId),
      alreadyAuthorized: true,
    }
  }

  // Preserve the one-shot authorization when automatic production cannot run.
  if (coordinated) assertCalendarBudget()

  // A planning record can select a receipt id. Only a fresh protected
  // lookup may supply evidence to the actual authorization work item.
  if (coordinated && (item.id !== id || item.authorization_status !== 'pending'
    || !['planned','due_soon','due_now','past_due'].includes(item.due_status)
    || !timestamp.safeParse(item.updated_at).success || !supportsSocialContentDraft(item)
    || metadata.authorized_at || metadata.authorized_by || metadata.cancelled_at || metadata.superseded_at
    || metadata.superseded_by || metadata.superseded_by_agentified_packet || metadata.platform_draft_handoff
    || (metadata.open_brain_receipt_id != null && metadata.open_brain_receipt_id !== receiptId))) {
    throw Error('Reconcile the pending staging calendar and its selected receipt before authorization.')
  }
  let citation: ReturnType<typeof brainCitation> | undefined
  if (metadata.open_brain_receipt_id != null || coordinated) {
    const current = await currentBrainReceipts(supabaseAdmin, new Date()).catch(() => [])
    const receipt = current.find(row => row.receipt_id === (metadata.open_brain_receipt_id ?? receiptId))
    if (!receipt) throw Error(BRAIN_REQUIRED)
    citation = brainCitation(receipt)
    if (coordinated && metadata.open_brain_receipt_id == null) {
      const origin = item.agent_work_item_id ?? metadata.source_work_item_id
      if (!z.uuid().safeParse(origin).success) throw Error(BRAIN_REQUIRED)
      const { data, error } = await supabaseAdmin.from('agent_work_items').select('*').eq('id', origin).single()
      const refs = data?.metadata?.source_receipts
      if (error || data?.id !== origin || data.source_type !== 'social_topic_trigger' || data.metadata?.coverage_report?.status !== 'ready'
        || !Array.isArray(refs) || !refs.some(row => fingerprint(row) === fingerprint(citation))) throw Error(BRAIN_REQUIRED)
    }
  }
  let research: Record<string, any> | undefined
  let review = {}
  let facebookBinding: Record<string, any> | undefined
  if (item.channel === 'facebook') {
    if (!citation || auth.user.id !== parseMetadata(metadata.facebook_evidence).owner_id
      || existingSocialContentId || item.authorization_status !== 'pending') {
      throw Error('Recheck the Facebook owner, approved source and duplicate draft history before authorizing.')
    }
    const source = await loadFacebookResearchEvidence(supabaseAdmin, item, citation.receipt_id, new Date())
    research = source.packet
    facebookBinding = source.binding
    const { data: orphan, error: orphanError } = await supabaseAdmin.from('agent_work_items')
      .select('id').eq('idempotency_key', `social-content-calendar-draft-handoff:${item.id}`).maybeSingle()
    if (orphanError || orphan) throw Error('Reconcile the existing Facebook work handoff before creating another draft.')
  }
  if (metadata.instagram_carousel != null) {
    const pack = verifiedCarouselPackage(metadata.instagram_carousel)
    if (!pack || item.channel !== 'instagram' || item.due_status !== 'planned' || existingSocialContentId) throw new Error('Verify the pending Instagram intake before handoff.')
    const { data, error } = await supabaseAdmin.from('social_content_research_packets')
      .select('id,updated_at,platform,source_url,status,pattern_status,privacy_notes,pattern_packet,outlier_score,title,creator_name,creator_handle,retrieved_at,actor_metadata->instagram_carousel_review')
      .eq('id', pack.binding.source_packet_id).eq('updated_at', pack.binding.source_version).single()
    const checked = reviewedCalendarFields(data?.instagram_carousel_review, pack)
    if (error || !checked || data?.status !== 'approved' || data?.id !== pack.binding.source_packet_id
      || data.updated_at !== pack.binding.source_version || data.pattern_status !== 'usable_framework') {
      throw new Error('Link the approved version and a verified Instagram refresh within 48 hours of this calendar time.')
    }
    research = data
    review = checked
  }
  const handoffItem = facebookBinding
    ? { ...item, metadata: { ...metadata, facebook_evidence: facebookBinding } }
    : item
  const socialContentId = supportsSocialContentDraft(item)
    ? await createSocialContentDraftForCalendarItem(handoffItem, auth, research)
    : item.social_content_id

  const handoffWorkItem = await createDraftHandoffWorkItem({
    item: handoffItem,
    socialContentId,
    auth,
    research,
    citation,
  })

  const nextMetadata = {
    ...parseMetadata(handoffItem.metadata),
    ...review,
    authorized_at: new Date().toISOString(),
    authorized_by: auth.user.id,
    draft_handoff_only: true,
    external_execution_enabled: false,
    platform_draft_handoff: {
      kind: handoffKindFor(item, socialContentId),
      status: 'queued',
      work_item_id: handoffWorkItem.id,
      social_content_id: socialContentId,
      created_at: new Date().toISOString(),
      ...(item.channel === 'facebook' && { seed_version: item.updated_at }),
    },
    platform_submission_orchestration: platformOrchestrationForCalendarItem({
      ...item,
      social_content_id: socialContentId,
    }),
  }

  if (item.channel === 'facebook') {
    const { data: queue, error: queueError } = await supabaseAdmin.from('social_content_queue')
      .select('*').eq('id', socialContentId).single()
    if (queueError || !queue) throw Error('Recheck the saved Facebook draft before authorization.')
    const evidenceDigest = await verifyFacebookEvidence(supabaseAdmin, {
      calendar: { ...item, social_content_id: socialContentId, metadata: nextMetadata },
      queue, work: handoffWorkItem, receiptId: citation!.receipt_id, now: new Date(),
    })
    Object.assign(nextMetadata, { facebook_evidence_digest: evidenceDigest })
  }

  let authorization = supabaseAdmin
    .from('social_content_calendar_items')
    .update({
      authorization_status: 'authorized',
      social_content_id: socialContentId,
      metadata: nextMetadata,
    })
    .eq('id', id)
  if (coordinated) authorization = authorization.eq('authorization_status', 'pending')
    .eq('updated_at', item.updated_at).eq('due_status', item.due_status)
  if (metadata.instagram_carousel != null) authorization = authorization.eq('authorization_status', 'pending')
    .eq('due_status', 'planned').eq('updated_at', item.updated_at).is('social_content_id', null)
  if (item.channel === 'facebook') authorization = authorization.eq('authorization_status', 'pending')
    .eq('updated_at', item.updated_at).is('social_content_id', null)
  const { data, error } = await authorization.select(calendarSelect()).single()

  if (error || !data) {
    throw new Error(error?.message ?? 'Failed to authorize calendar draft handoff')
  }

  const production = coordinated
    ? await (await import('./social-calendar-coordination')).coordinateAuthorizedDraft({
      calendarId: id, actor: auth.user.id, workId: handoffWorkItem.id, draftId: socialContentId, seed: buildDraftSeed(item),
    }) : null
  return {
    ...(production && { production }),
    calendarItem: data as SocialContentCalendarItem,
    socialContentId,
    handoffWorkItemId: handoffWorkItem.id,
    handoffKind: handoffKindFor(item, socialContentId),
  }
}

export async function rejectCalendarDraftHandoff(input: {
  id: string
  decisionNote: string
  auth: CalendarActionAuth
}) {
  const item = await readCalendarItem(input.id)
  const metadata = parseMetadata(item.metadata)
  if (item.authorization_status === 'authorized') {
    throw new Error('Calendar item is already authorized. Open Portfolio to revise or recover the downstream handoff instead of rejecting from Slack.')
  }

  if (item.authorization_status === 'rejected') {
    const revisionWorkItemId = typeof metadata.revision_work_item_id === 'string'
      ? metadata.revision_work_item_id
      : null
    return {
      calendarItem: item,
      revisionWorkItemId,
      alreadyRejected: true,
    }
  }

  const rejectedAt = new Date().toISOString()
  // No consumer exists for calendar-revision work items. Persist the decision
  // on its canonical object and direct the operator to the existing editor.
  const revisionRecovery = {
    state: 'blocked',
    blocker: 'manual_revision_required',
    worker: 'not_configured',
    feedback: input.decisionNote.trim() || null,
    received_at: rejectedAt,
    review_path: item.social_content_id
      ? `/admin/social-content/${encodeURIComponent(item.social_content_id)}?step=copy#social-copy-gate`
      : `/admin/agents/content-intelligence?section=calendar&calendar_item=${encodeURIComponent(item.id)}`,
  }

  const { data, error } = await supabaseAdmin
    .from('social_content_calendar_items')
    .update({
      authorization_status: 'rejected',
      metadata: {
        ...metadata,
        authorization_decision_note: input.decisionNote,
        rejected_at: rejectedAt,
        rejected_by: input.auth.user.id,
        returned_to_shaka: false,
        revision_work_item_id: null,
        revision_recovery: revisionRecovery,
        external_execution_enabled: false,
      },
    })
    .eq('id', input.id)
    .eq('authorization_status', item.authorization_status)
    .eq('updated_at', item.updated_at)
    .select(calendarSelect())
    .single()

  if (error || !data) {
    throw new Error(error?.message ?? 'Failed to reject calendar draft handoff')
  }

  return {
    calendarItem: data as SocialContentCalendarItem,
    revisionWorkItemId: null,
    alreadyRejected: false,
  }
}
